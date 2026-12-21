import { NextRequest, NextResponse } from 'next/server';
import { getDb, withTransaction } from '../../../lib/db';
import { authenticateServerRequest, evaluateModuleAccess, applyFieldLevelAcl } from '../../../lib/rbac';
import { allocateCandidatRef } from '../../../lib/referenceAllocator';
import { emitStudentRecordUpdatedEvent } from '../../../lib/collaborationSchema';
import { isRecordClosed } from '../../../lib/studentLifecycle';
import { isExcludedFromActiveCandidates } from '../../../lib/prospectPromotionGuard';
import { executeLifecycleTransaction } from '../../../lib/lifecycleTransaction';
import { LIFECYCLE_DEPS, isLifecycleAdmin, isUniqueViolation } from '../../../lib/lifecycleDeps';

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-email, x-user-lang',
  };
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(),
  });
}

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const access = evaluateModuleAccess(auth.user, 'candidats');
    if (!access.allowed) {
      return NextResponse.json({ error: access.reason || 'Forbidden' }, { status: 403, headers: corsHeaders() });
    }

    const { searchParams } = new URL(req.url);
    const ref = searchParams.get('ref');

    // Scoped access for Finance Officer (relevant_avi_only)
    if (access.scope === 'relevant_avi_only' && ref) {
      const linkCheck = await db.query(
        `SELECT 1 FROM avi_requests WHERE student_ref = $1
         UNION
         SELECT 1 FROM prepa_payments WHERE candidate_ref = $1`,
        [ref]
      );
      if (linkCheck.rows.length === 0) {
        return NextResponse.json(
          { error: 'Access denied: Finance Officer access is limited to students with active AVI or financing dossiers.' },
          { status: 403, headers: corsHeaders() }
        );
      }
    }

    let query = 'SELECT * FROM candidats';
    const params: any[] = [];
    if (ref) {
      query += ' WHERE ref = $1';
      params.push(ref);
    } else if (access.scope === 'relevant_avi_only') {
      query += ` WHERE ref IN (SELECT student_ref FROM avi_requests WHERE student_ref IS NOT NULL)
                 OR ref IN (SELECT candidate_ref FROM prepa_payments WHERE candidate_ref IS NOT NULL)
                 ORDER BY id DESC`;
    } else {
      query += ' ORDER BY id DESC';
    }

    const res = await db.query(query, params);
    const includeInvalid = searchParams.get('include_invalid') === '1';
    const inactiveProspectRes = await db
      .query(
        `SELECT converted_candidate_ref, email, lifecycle_status, deactivation_reason, qualification_completed
         FROM prospects
         WHERE UPPER(COALESCE(lifecycle_status, 'ACTIVE')) = 'INACTIVE'
            OR deactivation_reason IN ('Dropped Programme', 'Not Pursuing')`
      )
      .catch(() => ({ rows: [] }));
    const inactiveByRef = new Map<string, any>();
    const inactiveByEmail = new Map<string, any>();
    for (const p of inactiveProspectRes.rows || []) {
      if (p.converted_candidate_ref) inactiveByRef.set(String(p.converted_candidate_ref).toLowerCase(), p);
      if (p.email) inactiveByEmail.set(String(p.email).toLowerCase(), p);
    }
    const filteredRows = includeInvalid
      ? res.rows
      : res.rows.filter((row: any) => {
          const linked =
            inactiveByRef.get(String(row.ref || '').toLowerCase()) ||
            inactiveByEmail.get(String(row.email || '').toLowerCase()) ||
            null;
          return !isExcludedFromActiveCandidates(row, linked);
        });
    const parsed = filteredRows.map((row: any) => {
      const base = {
        ...row,
        jalons: JSON.parse(row.jalons_json || '[]'),
        voeux: JSON.parse(row.voeux_json || '[]'),
        notes: JSON.parse(row.notes_json || '[]'),
        pieces: JSON.parse(row.pieces_json || '[]'),
        history: JSON.parse(row.history_json || '[]'),
      };

      const masked = applyFieldLevelAcl(auth.user, 'candidats', base);

      if (access.scope === 'relevant_avi_only') {
        masked.notes = masked.notes.filter((n: any) =>
          n.text?.toLowerCase().includes('avi') ||
          n.text?.toLowerCase().includes('finance') ||
          n.text?.toLowerCase().includes('garant') ||
          n.text?.toLowerCase().includes('paiement')
        );
        masked.notes_json = JSON.stringify(masked.notes);
        masked.pieces = masked.pieces.filter((p: any) =>
          p.name?.toLowerCase().includes('passeport') ||
          p.name?.toLowerCase().includes('garant') ||
          p.name?.toLowerCase().includes('attestation') ||
          p.name?.toLowerCase().includes('virement') ||
          p.name?.toLowerCase().includes('avi')
        );
        masked.pieces_json = JSON.stringify(masked.pieces);
      }

      return masked;
    });

    if (ref) {
      if (parsed.length === 0) {
        return NextResponse.json({ error: `Candidate ${ref} not found` }, { status: 404, headers: corsHeaders() });
      }
      return NextResponse.json({ ok: true, candidat: parsed[0] }, { headers: corsHeaders() });
    }

    return NextResponse.json({ ok: true, candidats: parsed }, { headers: corsHeaders() });
  } catch (error: any) {
    console.error('Error fetching candidates:', error);
    return NextResponse.json({ error: error?.message }, { status: 500, headers: corsHeaders() });
  }
}

export async function POST(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const access = evaluateModuleAccess(auth.user, 'candidats');
    if (!access.allowed || access.scope === 'relevant_avi_only') {
      return NextResponse.json(
        { error: 'Forbidden: You do not have permission to create student dossiers.' },
        { status: 403, headers: corsHeaders() }
      );
    }
    const currentUser = auth.user;

    const body = await req.json();

    // 1. Candidate Info Validation (Strict, no synthetic defaults)
    const fullName = (body.full_name || body.nom_complet || body.fullName || '').trim();
    const email = (body.email || body.adresse_email || '').trim();
    const phone = (body.phone || body.telephone || '').trim();
    const program = (body.program || body.filiere_cible || body.formation_choisie || '').trim();

    const errors: { field: string; message: string }[] = [];
    if (!fullName || fullName.length < 2 || fullName.length > 100 || fullName.toLowerCase().includes('nouveau candidat')) {
      errors.push({ field: 'full_name', message: 'A valid student full name is required (between 2 and 100 characters).' });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email) || email === 'candidat@liec.edu' || email === 'contact@exemple.com') {
      errors.push({ field: 'email', message: 'A valid student email address is required.' });
    }
    const phoneDigits = phone.replace(/\D/g, '');
    if (!phone || phoneDigits.length < 8 || phoneDigits.length > 14 || phoneDigits === '243810000000') {
      errors.push({ field: 'phone', message: 'Phone / WhatsApp number must contain between 8 and 14 digits.' });
    }
    if (!program || program.length < 3 || program.length > 150) {
      errors.push({ field: 'program', message: 'A valid partner school program selection is required.' });
    }

    if (errors.length > 0) {
      return NextResponse.json(
        { error: 'Validation failed', code: 'VALIDATION_ERROR', errors },
        { status: 400, headers: corsHeaders() }
      );
    }

    const country = (
      body.country ||
      body.pays_recrutement ||
      body.pays ||
      'RDC (Kinshasa)'
    ).trim();
    const nationality = (
      body.nationality ||
      (country.includes('RDC') ? 'Congolaise (RDC)' : country.includes('Congo') ? 'Congolaise (Brazzaville)' : 'Internationale')
    ).trim();

    const villeOrigine = (body.ville_origine || body.city || 'Kinshasa').trim();
    const rawSexe = (body.sexe || body.gender || 'Male').trim();
    const sexe = (rawSexe === 'Féminin' || rawSexe === 'Female') ? 'Female' : 'Male';
    const cities = (body.cities || 'Lyon (Campus Part-Dieu)').trim();
    const adviser = (body.adviser || currentUser.name).trim();

    // 2. Parent / Tutor Information
    const parentFullName = (
      body.parent_full_name ||
      body.parent_name ||
      body.nom_parent ||
      ''
    ).trim();
    const parentPhone = (body.parent_phone || body.telephone_parent || '').trim();
    const parentEmail = (body.parent_email || '').trim();
    const parentRelation = (body.parent_relation || 'Parent / Tuteur').trim();

    if (parentPhone) {
      const parentPhoneDigits = parentPhone.replace(/\D/g, '');
      if (parentPhoneDigits.length > 14) {
        return NextResponse.json(
          { error: 'Parent Phone Number must be limited to a maximum of 14 digits.' },
          { status: 400, headers: corsHeaders() }
        );
      }
    }

    // 3. Academic & Procedure Status
    const admissionStatus = (body.admission_status || 'Under Review — Pending Qualification').trim();
    const procedureStatus = (body.procedure_status || 'In Progress (Milestone 1)').trim();
    const description = (body.description || '').trim();
    const comments = (body.comments || body.message || '').trim();

    const graduationYear = String(body.graduation_year || body.annee_diplome || '2024').trim();
    const currentActivity = (body.current_activity || body.activite_actuelle || '').trim();
    const finalYearUniversity = (body.final_year_university || body.derniere_annee_univ || '').trim();

    const parts = fullName.split(/\s+/);
    const initials =
      parts.length >= 2
        ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
        : fullName.slice(0, 2).toUpperCase();

    const schoolName = program.split('—')[0]?.trim() || 'MyDigitalSchool Lyon';
    const schoolCode = schoolName.includes('ISCOM')
      ? 'ISCO'
      : schoolName.includes('Tunon')
      ? 'TUNO'
      : schoolName.includes('IHECF')
      ? 'IHEC'
      : schoolName.includes('Ipac')
      ? 'IPAC'
      : schoolName.includes('MBway')
      ? 'MBW'
      : schoolName.includes('ESMES')
      ? 'ESMES'
      : 'MDS';

    const jalons = [
      {
        num: 1,
        label: 'JALON 1',
        title: 'Orientation & Ciblage',
        status: 'EN COURS',
        tone: 'active',
        description: `Sélection de l'école partenaire à Lyon (${schoolName}) en cours avec ${adviser}.`,
        footer: 'École partenaire Lyon',
      },
      {
        num: 2,
        label: 'JALON 2',
        title: 'Pièces Académiques',
        status: 'À VENIR',
        tone: 'upcoming',
        description: 'Collecte et certification des relevés de notes et test de langue TCF.',
        footer: '2 / 10 documents validés',
      },
      {
        num: 3,
        label: 'JALON 3',
        title: 'Dépôt Officiel',
        status: 'ATTENTE',
        tone: 'pending',
        description: `Soumission Campus France (${country}) & portail d'admission ${schoolName}.`,
        footer: 'Échéance : 15 Décembre',
      },
      {
        num: 4,
        label: 'JALON 4',
        title: 'Visa & Installation',
        status: 'ATTENTE',
        tone: 'pending',
        description: 'Attestation bancaire YimmiLine AVI et réservation de logement à Lyon.',
        footer: 'Dès avis favorable',
      },
    ];

    const voeux = [
      {
        code: schoolCode,
        codeBg: 'navy',
        university: schoolName,
        rankBadge: 'Vœu n°1',
        rankTone: 'mint',
        program: program.includes('—') ? program.split('—')[1].trim() : program,
        location: 'Campus Lyon',
        meta: 'École Partenaire LIEC Lyon',
        statusBadge: 'Dossier Préparé',
        statusTone: 'green',
        statusSub: 'En attente commission',
      },
    ];

    const notes = comments
      ? [
          {
            author: adviser,
            date: "Aujourd'hui, à l'instant",
            text: comments,
          },
        ]
      : [];

    const pieces = [
      { name: 'Passeport biométrique', meta: 'En attente', status: 'pending' },
      { name: 'Relevés de notes L1/L2 certifiés', meta: 'À vérifier', status: 'pending' },
      { name: 'Attestation TCF B2', meta: 'Non requis', status: 'pending' },
    ];

    const createdRef = await withTransaction(db, async (txDb) => {
      const ref = await allocateCandidatRef(txDb, 2025);
      const timestamp = new Date().toISOString().replace('T', ' ').substring(0, 19);
      const initialHistory = [
        {
          timestamp,
          author: `${currentUser.name} (${currentUser.business_profile})`,
          activity_type: 'RECORD_CREATED',
          details: `Student Record initiated for ${fullName} (${ref}).`,
        },
      ];

      // Resolve verified server-side qualification state from linked prospect (never trust client flags)
      let verifiedProspect: any = null;
      const requestedProspectId = body.prospect_id ? Number(body.prospect_id) : null;
      if (requestedProspectId && Number.isFinite(requestedProspectId)) {
        const pRes = await txDb.query(
          `SELECT id, eligibility_status, registration_completed, first_instalment_paid, qualification_date
           FROM public.prospects WHERE id = $1`,
          [requestedProspectId]
        );
        if (pRes.rows.length === 1) verifiedProspect = pRes.rows[0];
      } else if (fullName) {
        const pRes = await txDb.query(
          `SELECT id, eligibility_status, registration_completed, first_instalment_paid, qualification_date
           FROM public.prospects
           WHERE LOWER(full_name) = LOWER($1)
             AND stage = 'qualifie'
             AND eligibility_status = 'Eligible'
             AND registration_completed = TRUE
             AND first_instalment_paid = TRUE`,
          [fullName]
        );
        if (pRes.rows.length === 1) verifiedProspect = pRes.rows[0];
      }

      const isVerifiedQualified = Boolean(
        verifiedProspect &&
        verifiedProspect.eligibility_status === 'Eligible' &&
        verifiedProspect.registration_completed === true &&
        verifiedProspect.first_instalment_paid === true
      );
      const linkedProspectId = verifiedProspect ? verifiedProspect.id : null;
      const qualStatus = isVerifiedQualified ? 'QUALIFIED' : 'PENDING_QUALIFICATION';
      const qualAt = isVerifiedQualified ? (verifiedProspect.qualification_date || new Date().toISOString()) : null;
      const regCompleted = isVerifiedQualified;
      const firstInstPaid = isVerifiedQualified;

      await txDb.query(
        `INSERT INTO candidats (
          ref, initials, full_name, avatar_url, program, cities, adviser,
          stage_badge, stage_badge_tone, progress_pct, status_left, status_right,
          email, phone, parent_full_name, parent_phone, parent_email, parent_relation,
          graduation_year, current_activity, final_year_university,
          country, nationality, current_diploma, tcf_score, garant_info, interview_date,
          admission_status, procedure_status, description, comments,
          jalons_json, voeux_json, notes_json, pieces_json, history_json, sexe,
          prospect_id, qualification_status, qualified_at, registration_completed, first_instalment_paid
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12,
          $13, $14, $15, $16, $17, $18,
          $19, $20, $21,
          $22, $23, $24, $25, $26, $27,
          $28, $29, $30, $31,
          $32, $33, $34, $35, $36, $37,
          $38, $39, $40, $41, $42
        )`,
        [
          ref,
          initials,
          fullName,
          'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=160&auto=format&fit=crop&q=80',
          program,
          cities,
          adviser,
          procedureStatus,
          'teal',
          25,
          'Dossier à 25%',
          'J-30 CF',
          email,
          phone,
          parentFullName || null,
          parentPhone || null,
          parentEmail || null,
          parentRelation || 'Parent',
          graduationYear || null,
          currentActivity || null,
          finalYearUniversity || null,
          country,
          nationality,
          'Licence / Bac+3 (En cours)',
          'Inscription TCF en cours',
          'Dossier AVI YIMMILINE à initier',
          '15 Novembre 2025',
          admissionStatus,
          procedureStatus,
          description,
          comments,
          JSON.stringify(jalons),
          JSON.stringify(voeux),
          JSON.stringify(notes),
          JSON.stringify(pieces),
          JSON.stringify(initialHistory),
          sexe,
          linkedProspectId,
          qualStatus,
          qualAt,
          regCompleted,
          firstInstPaid,
        ]
      );

      if (linkedProspectId) {
        await txDb.query(
          `UPDATE public.prospects
           SET converted_candidate_ref = COALESCE(converted_candidate_ref, $1)
           WHERE id = $2`,
          [ref, linkedProspectId]
        );
      }

      if (parentFullName && fullName) {
        await txDb.query(
          `INSERT INTO parent_student_links (parent_name, parent_phone, student_name, student_email, student_program, source)
           VALUES ($1, $2, $3, $4, $5, 'candidate')
           ON CONFLICT (parent_name, student_name) DO UPDATE SET
             parent_phone = COALESCE(EXCLUDED.parent_phone, parent_student_links.parent_phone),
             student_program = COALESCE(EXCLUDED.student_program, parent_student_links.student_program)`,
          [parentFullName, parentPhone, fullName, email, program]
        );
      }

      await txDb.query(
        `INSERT INTO audit_logs (actor, action, entity_ref, outcome)
         VALUES ($1, $2, $3, 'Succès')`,
        [`${currentUser.name} (${currentUser.business_profile})`, `Création nouveau candidat Lyon (${fullName})`, ref]
      );

      return ref;
    });

    return NextResponse.json(
      { ok: true, success: true, ref: createdRef, candidatRef: createdRef, message: 'Student Record successfully created.' },
      { headers: corsHeaders() }
    );
  } catch (error: any) {
    console.error('Error in candidate POST:', error);
    return NextResponse.json({ error: error?.message }, { status: 500, headers: corsHeaders() });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const { user } = auth;
    const access = evaluateModuleAccess(user, 'candidats');
    if (!access.allowed || access.scope === 'relevant_avi_only') {
      return NextResponse.json(
        { error: 'Forbidden: You do not have permission to modify student dossiers.' },
        { status: 403, headers: corsHeaders() }
      );
    }

    const body = await req.json();
    const ref = (body.ref || '').trim();
    if (!ref) {
      return NextResponse.json({ error: 'Candidate reference (ref) is required.' }, { status: 400, headers: corsHeaders() });
    }

    const cleanRef = ref.startsWith('#') ? ref : `#${ref}`;
    const existingRes = await db.query(
      'SELECT * FROM candidats WHERE ref = $1 OR ref = $2 OR LOWER(ref) = LOWER($1)',
      [ref, cleanRef]
    );
    if (!existingRes.rows || existingRes.rows.length === 0) {
      return NextResponse.json({ error: `Candidate ${ref} not found.` }, { status: 404, headers: corsHeaders() });
    }
    const cand = existingRes.rows[0];

    // Closed-record read-only protection (server-side enforcement)
    if (isRecordClosed(cand)) {
      return NextResponse.json(
        {
          error: 'This student record is closed and read-only. Only Section D (Comments & Communications) is editable unless an authorised reopening is performed.',
          code: 'RECORD_CLOSED',
        },
        { status: 409, headers: corsHeaders() }
      );
    }

    // Optimistic Concurrency Control: Check version conflict
    const expectedVersion = body.version !== undefined ? Number(body.version) : undefined;
    if (expectedVersion !== undefined && cand.version !== undefined && cand.version !== expectedVersion) {
      await db.query(
        `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details)
         VALUES ($1, 'Concurrent Conflict Detected', $2, 'Rejected', $3)`,
        [
          `${user.name} (${user.business_profile})`,
          ref,
          `Conflict: incoming version ${expectedVersion} != database version ${cand.version}`,
        ]
      );
      return NextResponse.json(
        {
          error: 'CONCURRENT_MODIFICATION',
          code: 'CONCURRENCY_CONFLICT',
          message: 'This record was modified by another user while you were editing it. Please reload to review the latest differences.',
          current_version: cand.version,
          latest_record: cand,
        },
        { status: 409, headers: corsHeaders() }
      );
    }

    // Decision D2: admission_status / procedure_status may only change through controlled lifecycle events
    const normStatus = (v: any) => (v === undefined || v === null ? '' : String(v).trim());
    const admissionChange =
      body.admission_status !== undefined && normStatus(body.admission_status) !== normStatus(cand.admission_status);
    const procedureChange =
      body.procedure_status !== undefined && normStatus(body.procedure_status) !== normStatus(cand.procedure_status);
    if (admissionChange || procedureChange) {
      return NextResponse.json(
        {
          ok: false,
          code: 'LIFECYCLE_EVENT_REQUIRED',
          error:
            'Admission and procedure statuses cannot be edited directly. Use the controlled lifecycle action for this change.',
          fields: [admissionChange ? 'admission_status' : null, procedureChange ? 'procedure_status' : null].filter(Boolean),
        },
        { status: 422, headers: corsHeaders() }
      );
    }

    // Validate phone numbers if provided (max 14 digits)
    const phone = body.phone !== undefined ? body.phone.trim() : cand.phone;
    if (phone) {
      const pDigits = phone.replace(/\D/g, '');
      if (pDigits.length > 14) {
        return NextResponse.json(
          { error: 'Student phone number must be limited to a maximum of 14 digits.' },
          { status: 400, headers: corsHeaders() }
        );
      }
    }

    const parentPhone = body.parent_phone !== undefined ? body.parent_phone.trim() : cand.parent_phone;
    if (parentPhone) {
      const ppDigits = parentPhone.replace(/\D/g, '');
      if (ppDigits.length > 14) {
        return NextResponse.json(
          { error: 'Parent phone number must be limited to a maximum of 14 digits.' },
          { status: 400, headers: corsHeaders() }
        );
      }
    }

    const fullName = body.full_name !== undefined ? body.full_name.trim() : cand.full_name;
    const email = body.email !== undefined ? body.email.trim() : cand.email;
    const country = body.country !== undefined ? body.country.trim() : cand.country;
    const nationality = body.nationality !== undefined ? body.nationality.trim() : cand.nationality;
    const parentFullName = body.parent_full_name !== undefined ? body.parent_full_name.trim() : cand.parent_full_name;
    const parentEmail = body.parent_email !== undefined ? body.parent_email.trim() : cand.parent_email;
    const parentRelation = body.parent_relation !== undefined ? body.parent_relation.trim() : cand.parent_relation;
    const rawSexe = body.sexe !== undefined ? body.sexe.trim() : (cand.sexe || 'Male');
    const sexe = (rawSexe === 'Féminin' || rawSexe === 'Female') ? 'Female' : 'Male';
    const admissionStatus = cand.admission_status;
    const procedureStatus = cand.procedure_status;
    const program = body.program !== undefined ? body.program.trim() : (cand.program || '');
    const description = body.description !== undefined ? body.description : cand.description;
    const newComment = (body.new_comment || body.comments || '').trim();

    // Student Retention & Academic Intake Programme Reporting fields
    const applicationYear = body.application_year !== undefined ? body.application_year.trim() : cand.application_year;
    const visaStatus = body.visa_status !== undefined ? body.visa_status.trim() : cand.visa_status;
    const visaSubmissionDate = body.visa_submission_date !== undefined ? body.visa_submission_date : cand.visa_submission_date;
    const visaDecisionDate = body.visa_decision_date !== undefined ? body.visa_decision_date : cand.visa_decision_date;
    const visaOutcomeNotes = body.visa_outcome_notes !== undefined ? body.visa_outcome_notes : cand.visa_outcome_notes;
    // Canonical Safeguard: qualified_at is immutable once set and cannot be altered by profile updates
    const qualifiedAt = cand.qualified_at || (body.qualified_at !== undefined ? body.qualified_at : null);
    const qualificationStatus = cand.qualified_at
      ? 'QUALIFIED'
      : (body.qualification_status !== undefined ? body.qualification_status : (cand.qualification_status || 'REQUIRES_REVIEW'));

    const timestamp = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const history = JSON.parse(cand.history_json || '[]');
    const changeDetails: string[] = [];

    if (body.full_name && body.full_name !== cand.full_name) changeDetails.push('Updated name');
    if (body.sexe && body.sexe !== cand.sexe) changeDetails.push(`Gender/Sexe: '${body.sexe}'`);
    if (body.admission_status && body.admission_status !== cand.admission_status) {
      changeDetails.push(`Admission status: '${body.admission_status}'`);
    }
    if (body.procedure_status && body.procedure_status !== cand.procedure_status) {
      changeDetails.push(`Procedure status: '${body.procedure_status}'`);
    }
    if (body.visa_status && body.visa_status !== cand.visa_status) {
      changeDetails.push(`Visa status: '${body.visa_status}'`);
    }
    if (body.application_year && body.application_year !== cand.application_year) {
      changeDetails.push(`Application intake year: '${body.application_year}'`);
    }
    if (body.qualification_status && body.qualification_status !== cand.qualification_status) {
      changeDetails.push(`Qualification status: '${body.qualification_status}'`);
    }
    if (newComment) {
      changeDetails.push(`New communication/comment added`);
    }

    if (changeDetails.length === 0) {
      changeDetails.push('Record information updated');
    }

    history.unshift({
      timestamp,
      author: `${user.name} (${user.business_profile})`,
      activity_type: body.visa_status && body.visa_status !== cand.visa_status ? 'VISA_STATUS_CHANGED' : 'RECORD_UPDATED',
      details: changeDetails.join('; '),
    });

    let notes = JSON.parse(cand.notes_json || '[]');
    if (newComment) {
      notes.unshift({
        author: `${user.name} (${user.business_profile})`,
        date: "Today, just now",
        text: newComment,
      });
    }

    await db.query(
      `UPDATE candidats SET
        full_name = $1,
        email = $2,
        phone = $3,
        country = $4,
        nationality = $5,
        parent_full_name = $6,
        parent_phone = $7,
        parent_email = $8,
        parent_relation = $9,
        admission_status = $10,
        procedure_status = $11,
        stage_badge = $11,
        description = $12,
        notes_json = $13,
        history_json = $14,
        sexe = $15,
        program = $16,
        application_year = $17,
        visa_status = $18,
        visa_submission_date = $19,
        visa_decision_date = $20,
        visa_outcome_notes = $21,
        qualification_status = $22,
        qualified_at = $23,
        version = version + 1,
        updated_at = NOW()
       WHERE ref = $24`,
      [
        fullName,
        email,
        phone,
        country,
        nationality,
        parentFullName,
        parentPhone,
        parentEmail,
        parentRelation,
        admissionStatus,
        procedureStatus,
        description,
        JSON.stringify(notes),
        JSON.stringify(history),
        sexe,
        program,
        applicationYear || '2027–2028',
        visaStatus || 'Not Applied',
        visaSubmissionDate || null,
        visaDecisionDate || null,
        visaOutcomeNotes || null,
        qualificationStatus || 'REQUIRES_REVIEW',
        qualifiedAt || null,
        ref,
      ]
    );

    if (parentFullName && fullName) {
      await db.query(
        `INSERT INTO parent_student_links (parent_name, parent_phone, student_name, student_email, student_program, source)
         VALUES ($1, $2, $3, $4, $5, 'update')
         ON CONFLICT (parent_name, student_name) DO UPDATE SET
           parent_phone = COALESCE(EXCLUDED.parent_phone, parent_student_links.parent_phone)`,
        [parentFullName, parentPhone, fullName, email, cand.program]
      );
    }

    await db.query(
      `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details)
       VALUES ($1, 'Update Student Record', $2, 'Success', $3)`,
      [
        `${user.name} (${user.business_profile})`,
        ref,
        changeDetails.join('; '),
      ]
    );

    const updatedRes = await db.query('SELECT * FROM candidats WHERE ref = $1', [ref]);
    const updated = updatedRes.rows[0];

    await emitStudentRecordUpdatedEvent(db, {
      recordRef: ref,
      version: Number(updated?.version || 1),
      updatedByUserId: String(user.id || user.email),
      changedFields: changeDetails,
    });

    return NextResponse.json({
      success: true,
      ok: true,
      candidat: {
        ...updated,
        jalons: JSON.parse(updated.jalons_json || '[]'),
        voeux: JSON.parse(updated.voeux_json || '[]'),
        notes: JSON.parse(updated.notes_json || '[]'),
        pieces: JSON.parse(updated.pieces_json || '[]'),
        history: JSON.parse(updated.history_json || '[]'),
      },
    }, { headers: corsHeaders() });
  } catch (error: any) {
    console.error('Error updating candidate record:', error);
    return NextResponse.json({ error: error?.message }, { status: 500, headers: corsHeaders() });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const { user } = auth;
    const profile = user.business_profile;
    const userRole = (user as any).role;
    const roles = user.technical_roles || [];
    const isAdmin =
      profile === 'Admin' ||
      userRole === 'admin' ||
      roles.includes('admin') ||
      roles.includes('lh_security_admin');

    if (!isAdmin) {
      return NextResponse.json(
        { error: 'Forbidden: Only Administrators are authorized to delete student records.' },
        { status: 403, headers: corsHeaders() }
      );
    }

    const { searchParams } = new URL(req.url);
    const ref = searchParams.get('ref');
    const forceCascade = searchParams.get('force') === 'true';

    if (!ref) {
      return NextResponse.json({ error: 'Candidate reference (ref) is required.' }, { status: 400, headers: corsHeaders() });
    }

    const cleanRef = ref.startsWith('#') ? ref : `#${ref}`;
    const candRes = await db.query(
      'SELECT * FROM candidats WHERE ref = $1 OR ref = $2 OR LOWER(ref) = LOWER($1)',
      [ref, cleanRef]
    );
    if (!candRes.rows || candRes.rows.length === 0) {
      return NextResponse.json({ error: `Candidate ${ref} not found.` }, { status: 404, headers: corsHeaders() });
    }
    const cand = candRes.rows[0];

    // Safeguard check for linked secondary requests
    const [aviCheck, accCheck] = await Promise.all([
      db.query(
        'SELECT ref, status FROM avi_requests WHERE student_ref = $1 OR student_name ILIKE $2',
        [cand.ref, `%${cand.full_name}%`]
      ),
      db.query(
        'SELECT ref, status FROM accommodation_requests WHERE student_ref = $1',
        [cand.ref]
      ),
    ]);

    const linkedAviCount = aviCheck.rows?.length ?? 0;
    const linkedAccCount = accCheck.rows?.length ?? 0;

    if ((linkedAviCount > 0 || linkedAccCount > 0) && !forceCascade) {
      const linkedRefs = [
        ...aviCheck.rows.map((r: any) => `AVI: ${r.ref} (${r.status})`),
        ...accCheck.rows.map((r: any) => `Accommodation: ${r.ref} (${r.status})`),
      ];

      return NextResponse.json(
        {
          error: `Safeguard Protected: Cannot delete Student Record ${ref} because it has active linked secondary requests.`,
          hasLinkedRecords: true,
          linkedCount: linkedAviCount + linkedAccCount,
          linkedRecords: linkedRefs,
          message: `This student has ${linkedAviCount} AVI request(s) and ${linkedAccCount} Accommodation request(s). Please archive or remove linked requests first, or provide explicit cascade confirmation.`,
        },
        { status: 409, headers: corsHeaders() }
      );
    }

    if (forceCascade) {
      await Promise.all([
        db.query('DELETE FROM accommodation_requests WHERE student_ref = $1', [ref]),
        db.query('DELETE FROM avi_requests WHERE student_ref = $1', [ref]),
      ]);
    }

    await db.query('DELETE FROM candidats WHERE ref = $1', [ref]);

    await db.query(
      `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details)
       VALUES ($1, 'Delete Student Record', $2, 'Success', $3)`,
      [
        `${user.name} (${user.business_profile})`,
        ref,
        `Student Record ${ref} (${cand.full_name}) deleted by Admin.${forceCascade ? ' (Cascade forced)' : ''}`,
      ]
    );

    return NextResponse.json({
      success: true,
      ok: true,
      message: `Student Record ${ref} successfully removed.`,
    }, { headers: corsHeaders() });
  } catch (error: any) {
    console.error('Error deleting student record:', error);
    return NextResponse.json({ error: error?.message }, { status: 500, headers: corsHeaders() });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const db = await getDb();
    const auth = await authenticateServerRequest(req, db);
    if (!auth.success) return auth.response;

    const access = evaluateModuleAccess(auth.user, 'candidats');
    if (!access.allowed || access.scope === 'relevant_avi_only') {
      return NextResponse.json(
        { error: 'Forbidden: You do not have permission to modify student dossiers.' },
        { status: 403, headers: corsHeaders() }
      );
    }

    const currentUser = auth.user;
    const authorSignature = `${currentUser.name} (${currentUser.business_profile})`;

    const body = await req.json();
    const { ref, action } = body;

    const cleanRef = ref && ref.startsWith('#') ? ref : `#${ref}`;
    const res = await db.query(
      'SELECT * FROM candidats WHERE ref = $1 OR ref = $2 OR LOWER(ref) = LOWER($1)',
      [ref, cleanRef]
    );
    const cand = res.rows[0];
    if (!cand) {
      return NextResponse.json({ error: 'Candidat introuvable' }, { status: 404, headers: corsHeaders() });
    }

    // Closed-record server-side guard: only Section D (add_note) and Admin reopening (reopen_student) are permitted on closed records
    if (isRecordClosed(cand) && action !== 'add_note' && action !== 'reopen_student') {
      return NextResponse.json(
        {
          error: 'This student record is closed and read-only. Only Section D (Comments & Communications) is editable unless an authorised Admin reopens the record.',
          code: 'RECORD_CLOSED',
        },
        { status: 409, headers: corsHeaders() }
      );
    }

    if (action === 'add_note') {
      const notes = JSON.parse(cand.notes_json || '[]');
      const newNote = {
        author: authorSignature,
        date: "Aujourd'hui, à l'instant",
        text: (body.text || '').trim(),
      };
      notes.unshift(newNote);

      const history = JSON.parse(cand.history_json || '[]');
      history.unshift({
        timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
        author: newNote.author,
        activity_type: 'NOTE_ADDED',
        details: `Note added: "${newNote.text.slice(0, 60)}${newNote.text.length > 60 ? '...' : ''}"`,
      });

      await db.query('UPDATE candidats SET notes_json = $1, history_json = $2, version = version + 1, updated_at = NOW() WHERE ref = $3', [
        JSON.stringify(notes),
        JSON.stringify(history),
        ref,
      ]);
      await db.query(
        `INSERT INTO audit_logs (actor, action, entity_ref, outcome)
         VALUES ($1, 'Ajout note pédagogique dossier candidat', $2, 'Succès')`,
        [newNote.author, ref]
      );
      return NextResponse.json({ ok: true, notes, history }, { headers: corsHeaders() });
    }

    if (action === 'add_voeu') {
      if (isRecordClosed(cand)) {
        return NextResponse.json(
          {
            error: 'This student record is closed and read-only. Only Section D (Comments & Communications) is editable.',
            code: 'RECORD_CLOSED',
          },
          { status: 409, headers: corsHeaders() }
        );
      }
      const voeux = JSON.parse(cand.voeux_json || '[]');
      const newVoeu = {
        code: (body.code || 'MDS').slice(0, 4).toUpperCase(),
        codeBg: voeux.length % 2 === 0 ? 'navy' : 'teal',
        university: body.university || 'MyDigitalSchool Lyon',
        rankBadge: `Vœu n°${voeux.length + 1}`,
        rankTone: voeux.length === 0 ? 'mint' : 'neutral',
        program: body.program || cand.program,
        location: body.location || 'Campus Lyon',
        meta: body.meta || 'École Partenaire LIEC Lyon',
        statusBadge: 'Cible Ajoutée',
        statusTone: 'green',
        statusSub: 'Validé par comité LIEC Lyon',
      };
      voeux.push(newVoeu);

      const history = JSON.parse(cand.history_json || '[]');
      history.unshift({
        timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
        author: body.author || authorSignature,
        activity_type: 'SCHOOL_APPLICATION_ADDED',
        details: `Partner school application added: ${newVoeu.university} (${newVoeu.program}).`,
      });

      await db.query('UPDATE candidats SET voeux_json = $1, history_json = $2, version = version + 1, updated_at = NOW() WHERE ref = $3', [
        JSON.stringify(voeux),
        JSON.stringify(history),
        ref,
      ]);
      return NextResponse.json({ ok: true, voeux, history }, { headers: corsHeaders() });
    }

    if (action === 'advance_jalon') {
      if (cand.closure_status === 'CLOSED_COMPLETE' || cand.closure_status === 'CLOSED_INCOMPLETE') {
        return NextResponse.json(
          { error: 'Student record is closed. Authorised Admin reopening is required before making edits.' },
          { status: 409, headers: corsHeaders() }
        );
      }
      const jalonNum = Number(body.jalonNum);
      const jalons = JSON.parse(cand.jalons_json || '[]').map((j: any) => {
        if (j.num < jalonNum) {
          return { ...j, status: 'VALIDÉ', tone: 'done' };
        }
        if (j.num === jalonNum) {
          return { ...j, status: 'EN COURS', tone: 'active' };
        }
        return { ...j, status: 'À VENIR', tone: 'upcoming' };
      });
      const pctMap: Record<number, number> = { 1: 30, 2: 62, 3: 85, 4: 96 };
      const nextPct = pctMap[jalonNum] || cand.progress_pct;

      const history = JSON.parse(cand.history_json || '[]');
      history.unshift({
        timestamp: new Date().toISOString().replace('T', ' ').substring(0, 19),
        author: body.author || authorSignature,
        activity_type: 'MILESTONE_ADVANCED',
        details: `Milestone advanced to Jalon ${jalonNum} (Progress: ${nextPct}%).`,
      });

      await db.query(
        'UPDATE candidats SET jalons_json = $1, progress_pct = $2, stage_badge = $3, history_json = $4, version = version + 1, updated_at = NOW() WHERE ref = $5',
        [JSON.stringify(jalons), nextPct, `En cours (Jalon ${jalonNum})`, JSON.stringify(history), ref]
      );
      await emitStudentRecordUpdatedEvent(db, {
        recordRef: ref,
        version: Number(cand.version || 1) + 1,
        updatedByUserId: String(auth.user.id || auth.user.email),
        changedFields: ['jalons'],
      });
      return NextResponse.json({ ok: true, jalons, progress_pct: nextPct, history }, { headers: corsHeaders() });
    }

    // Phase 2A: Complete any milestone (including Milestone 4 -> 100%) with mandatory non-empty work note
    if (action === 'complete_jalon') {
      if (cand.closure_status === 'CLOSED_COMPLETE' || cand.closure_status === 'CLOSED_INCOMPLETE') {
        return NextResponse.json(
          { error: 'Student record is closed. Authorised Admin reopening is required before making edits.' },
          { status: 409, headers: corsHeaders() }
        );
      }
      const jalonNum = Number(body.jalonNum);
      const workNote = String(body.note || body.workNote || '').trim();
      if (!Number.isInteger(jalonNum) || jalonNum < 1 || jalonNum > 4) {
        return NextResponse.json({ error: 'Valid milestone number (1-4) is required.' }, { status: 400, headers: corsHeaders() });
      }
      if (workNote.length < 10) {
        return NextResponse.json(
          { error: 'A mandatory work note (minimum 10 characters) is required before marking a milestone completed.' },
          { status: 400, headers: corsHeaders() }
        );
      }

      const rawJalons = JSON.parse(cand.jalons_json || '[]');
      const targetBefore = rawJalons.find((j: any) => j.num === jalonNum);
      const previousStatus = targetBefore?.status || 'EN COURS';
      const milestoneTitle = targetBefore?.title || `Jalon ${jalonNum}`;
      const completedAtIso = new Date().toISOString();

      const jalons = rawJalons.map((j: any) => {
        if (j.num < jalonNum) {
          return { ...j, status: 'VALIDÉ', tone: 'done' };
        }
        if (j.num === jalonNum) {
          return {
            ...j,
            status: 'VALIDÉ',
            tone: 'done',
            completed_at: completedAtIso,
            completed_by: body.author || authorSignature,
            completion_note: workNote,
          };
        }
        if (j.num === jalonNum + 1) {
          return { ...j, status: 'EN COURS', tone: 'active' };
        }
        return j;
      });

      const completedPctMap: Record<number, number> = { 1: 40, 2: 70, 3: 90, 4: 100 };
      const nextPct = completedPctMap[jalonNum] || 100;
      const nextStageBadge = jalonNum === 4 ? 'Validé (Jalon 4 terminé)' : `En cours (Jalon ${jalonNum + 1})`;

      const history = JSON.parse(cand.history_json || '[]');
      history.unshift({
        timestamp: completedAtIso.replace('T', ' ').substring(0, 19),
        author: body.author || authorSignature,
        activity_type: 'MILESTONE_COMPLETED',
        milestone_num: jalonNum,
        milestone_title: milestoneTitle,
        previous_status: previousStatus,
        new_status: 'VALIDÉ',
        note: workNote,
        details: `Milestone ${jalonNum} (${milestoneTitle}) transitioned from "${previousStatus}" to "VALIDÉ" (${nextPct}%). Work note: ${workNote}`,
      });

      const notes = JSON.parse(cand.notes_json || '[]');
      notes.unshift({
        id: `mnote-${Date.now()}`,
        author: body.author || authorSignature,
        time: completedAtIso.replace('T', ' ').substring(0, 19),
        text: `[Milestone ${jalonNum} — ${milestoneTitle} Completed] ${workNote}`,
      });

      await db.query(
        'UPDATE candidats SET jalons_json = $1, progress_pct = $2, stage_badge = $3, history_json = $4, notes_json = $5, version = version + 1, updated_at = NOW() WHERE ref = $6',
        [JSON.stringify(jalons), nextPct, nextStageBadge, JSON.stringify(history), JSON.stringify(notes), ref]
      );
      await emitStudentRecordUpdatedEvent(db, {
        recordRef: ref,
        version: Number(cand.version || 1) + 1,
        updatedByUserId: String(auth.user.id || auth.user.email),
        changedFields: ['jalons', 'notes'],
      });
      return NextResponse.json(
        { ok: true, jalons, progress_pct: nextPct, stage_badge: nextStageBadge, history, notes },
        { headers: corsHeaders() }
      );
    }

    // Decision D1/D2: closure goes through the single lifecycle engine (transactional, episode history,
    // lifecycle event + audit). This action is a thin adapter kept for the existing UI buttons.
    if (action === 'close_student') {
      const closureStatus = String(body.closureStatus || '').trim().toUpperCase();
      const closureNote = String(body.note || body.closureNote || '').trim();
      if (closureStatus !== 'CLOSED_COMPLETE' && closureStatus !== 'CLOSED_INCOMPLETE') {
        return NextResponse.json(
          { error: 'closureStatus must be CLOSED_COMPLETE or CLOSED_INCOMPLETE.' },
          { status: 400, headers: corsHeaders() }
        );
      }
      if (closureNote.length < 10) {
        return NextResponse.json(
          { error: 'A mandatory closure work note (minimum 10 characters) is required.' },
          { status: 400, headers: corsHeaders() }
        );
      }
      // CASE_CLOSED_COMPLETE keeps its visa-completion prerequisites (not weakened).
      const lifecycleEvent = closureStatus === 'CLOSED_COMPLETE' ? 'CASE_CLOSED_COMPLETE' : 'CASE_CLOSED_INCOMPLETE';
      const closingCode = closureStatus === 'CLOSED_COMPLETE' ? 'Closed complete' : 'Closed incomplete';
      try {
        const result = await withTransaction(db, (tx) =>
          executeLifecycleTransaction(
            tx,
            {
              ref: cand.ref,
              event: lifecycleEvent,
              actorEmail: currentUser.email,
              actorRole: currentUser.business_profile,
              isAdmin: isLifecycleAdmin(currentUser),
              body: { closingCode, closingNotes: closureNote },
              idempotencyKey: req.headers.get('idempotency-key'),
            },
            LIFECYCLE_DEPS
          )
        );
        return NextResponse.json(result.body, { status: result.status, headers: corsHeaders() });
      } catch (err: any) {
        if (isUniqueViolation(err)) {
          return NextResponse.json(
            { ok: false, code: 'IDEMPOTENCY_KEY_CONFLICT', error: 'A concurrent request with the same Idempotency-Key was already processed.' },
            { status: 409, headers: corsHeaders() }
          );
        }
        throw err;
      }
    }

    // Decision D1 partial reopening via the single lifecycle engine (Admin only, record must be closed).
    if (action === 'reopen_student') {
      if (auth.user.business_profile !== 'Admin') {
        return NextResponse.json(
          { error: 'Forbidden: Only authorised Admin users may reopen a closed student record.' },
          { status: 403, headers: corsHeaders() }
        );
      }
      const reason = String(body.reason || '').trim();
      if (reason.length < 10) {
        return NextResponse.json(
          { error: 'A mandatory reopening reason (minimum 10 characters) is required.' },
          { status: 400, headers: corsHeaders() }
        );
      }
      try {
        const result = await withTransaction(db, (tx) =>
          executeLifecycleTransaction(
            tx,
            {
              ref: cand.ref,
              event: 'CASE_REOPENED',
              actorEmail: currentUser.email,
              actorRole: currentUser.business_profile,
              isAdmin: true,
              body: { reopenReason: reason },
              idempotencyKey: req.headers.get('idempotency-key'),
            },
            LIFECYCLE_DEPS
          )
        );
        return NextResponse.json(result.body, { status: result.status, headers: corsHeaders() });
      } catch (err: any) {
        if (isUniqueViolation(err)) {
          return NextResponse.json(
            { ok: false, code: 'IDEMPOTENCY_KEY_CONFLICT', error: 'A concurrent request with the same Idempotency-Key was already processed.' },
            { status: 409, headers: corsHeaders() }
          );
        }
        throw err;
      }
    }

    if (action === 'toggle_piece') {
      const index = Number(body.index);
      const pieces = JSON.parse(cand.pieces_json || '[]');
      if (pieces[index]) {
        pieces[index].status = pieces[index].status === 'valid' ? 'pending' : 'valid';
        pieces[index].meta = pieces[index].status === 'valid' ? 'Certifié' : 'En révision';
      }
      await db.query('UPDATE candidats SET pieces_json = $1, version = version + 1, updated_at = NOW() WHERE ref = $2', [
        JSON.stringify(pieces),
        ref,
      ]);
      await emitStudentRecordUpdatedEvent(db, {
        recordRef: ref,
        version: Number(cand.version || 1) + 1,
        updatedByUserId: String(auth.user.id || auth.user.email),
        changedFields: ['pieces'],
      });
      await db.query(
        `INSERT INTO audit_logs (actor, action, entity_ref, outcome)
         VALUES ($1, 'Mise à jour statut pièce dossier candidat', $2, 'Succès')`,
        [authorSignature, ref]
      );
      return NextResponse.json({ ok: true, pieces }, { headers: corsHeaders() });
    }

    return NextResponse.json({ error: 'Action non supportée' }, { status: 400, headers: corsHeaders() });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message }, { status: 500, headers: corsHeaders() });
  }
}
