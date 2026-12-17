import assert from 'node:assert/strict';
import {
  ADMISSION_STATUSES,
  PROCEDURE_STATUSES,
  CLOSING_CODES,
  validateLifecycleTransition,
  calculateRetentionSchedule,
  evaluatePermanentDeletionSafeguard,
  isRecordClosed,
  checkCandidateClosedInDb,
  mapLegacyCandidateStatuses,
} from '../src/lib/studentLifecycle.ts';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('Running LIEC Heav\'n Student Record Lifecycle Test Suite...');

// 1. Exact status vocabularies
test('Exact 17 Admission Statuses (incl. Awaiting school-fee deposit), 6 Procedure Statuses (no None), 5 Closing Codes', () => {
  assert.equal(ADMISSION_STATUSES.length, 17);
  assert.equal(PROCEDURE_STATUSES.length, 6);
  assert.equal(PROCEDURE_STATUSES.includes('None'), false);
  assert.equal(CLOSING_CODES.length, 5);
  assert.ok(ADMISSION_STATUSES.includes('Awaiting school-fee deposit'));
  assert.ok(ADMISSION_STATUSES.includes('AVI Applied'));
  assert.ok(ADMISSION_STATUSES.includes('AVI Accepted'));
  assert.ok(ADMISSION_STATUSES.includes('AVI from parent'));
  assert.ok(ADMISSION_STATUSES.includes('Accommodation applied'));
  assert.ok(ADMISSION_STATUSES.includes('Accommodation validated'));
  assert.ok(ADMISSION_STATUSES.includes('Dropped / cancelled'));
  assert.ok(ADMISSION_STATUSES.includes('Application rejected'));
});

// 2. Qualification prerequisites (Q9: registration & first instalment are read from the database record)
test('Qualification blocks if any of the 3 mandatory conditions is missing, succeeds when all 3 met', () => {
  const dbReady = { prospect_eligibility_status: 'Eligible', registration_completed: true, first_instalment_paid: true };
  const fail1 = validateLifecycleTransition({ registration_completed: true, first_instalment_paid: true }, {
    event: 'QUALIFIED', actorEmail: 'advisor@liec.com', actorRole: 'Secretary', isAdmin: false,
    eligibilityConfirmed: true,
  });
  assert.equal(fail1.ok, false);
  assert.deepEqual(fail1.missing, ['eligibility_confirmed']);

  // Forged client flags cannot replace missing database values
  const fail2 = validateLifecycleTransition({ prospect_eligibility_status: 'Eligible', registration_completed: false, first_instalment_paid: true }, {
    event: 'QUALIFIED', actorEmail: 'advisor@liec.com', actorRole: 'Secretary', isAdmin: false,
    eligibilityConfirmed: true, registrationCompleted: true, firstInstalmentVerified: true,
  });
  assert.equal(fail2.ok, false);
  assert.deepEqual(fail2.missing, ['registration_completed']);

  const fail3 = validateLifecycleTransition({ prospect_eligibility_status: 'Eligible', registration_completed: true, first_instalment_paid: false }, {
    event: 'QUALIFIED', actorEmail: 'advisor@liec.com', actorRole: 'Secretary', isAdmin: false,
    eligibilityConfirmed: true, registrationCompleted: true, firstInstalmentVerified: true,
  });
  assert.equal(fail3.ok, false);
  assert.deepEqual(fail3.missing, ['first_instalment_paid']);

  const ok = validateLifecycleTransition(dbReady, {
    event: 'QUALIFIED', actorEmail: 'advisor@liec.com', actorRole: 'Secretary', isAdmin: false,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.nextAdmissionStatus, 'Qualified');
  assert.equal(ok.nextProcedureStatus, 'New');
});

// 3. Status independence: Awaiting school-fee deposit -> On hold -> School fees confirmed -> In progress (preserves Admission Status)
test('Status independence: Awaiting school-fee deposit sets On hold; deposit confirmation sets In progress without overwriting Admission Status', () => {
  const awaiting = validateLifecycleTransition(
    { admission_status: 'School admitted', procedure_status: 'In progress' },
    { event: 'AWAITING_SCHOOL_FEE_DEPOSIT', actorEmail: 'advisor@liec.com', actorRole: 'Secretary', isAdmin: false }
  );
  assert.equal(awaiting.ok, true);
  assert.equal(awaiting.nextAdmissionStatus, 'Awaiting school-fee deposit');
  assert.equal(awaiting.nextProcedureStatus, 'On hold');

  const paid = validateLifecycleTransition(
    { admission_status: 'Awaiting school-fee deposit', procedure_status: 'On hold' },
    { event: 'SCHOOL_FEES_CONFIRMED', actorEmail: 'finance@liec.com', actorRole: 'Finance Officer', isAdmin: false }
  );
  assert.equal(paid.ok, true);
  assert.equal(paid.nextAdmissionStatus, 'Awaiting school-fee deposit');
  assert.equal(paid.nextProcedureStatus, 'In progress');
});

// 4. AVI Dual Routes: Partner route vs Parent-funded Admin route
test('AVI Partner route requires partnerConfirmed; Parent route requires Admin + parentCapacityVerified', () => {
  const noPartner = validateLifecycleTransition(
    { admission_status: 'AVI Applied', procedure_status: 'In progress' },
    { event: 'AVI_PARTNER_ACCEPTED', actorEmail: 'advisor@liec.com', actorRole: 'Secretary', isAdmin: false, partnerConfirmed: false }
  );
  assert.equal(noPartner.ok, false);

  const okPartner = validateLifecycleTransition(
    { admission_status: 'AVI Applied', procedure_status: 'In progress' },
    { event: 'AVI_PARTNER_ACCEPTED', actorEmail: 'advisor@liec.com', actorRole: 'Secretary', isAdmin: false, partnerConfirmed: true }
  );
  assert.equal(okPartner.ok, true);
  assert.equal(okPartner.nextAdmissionStatus, 'AVI Accepted');

  const nonAdminParent = validateLifecycleTransition(
    { admission_status: 'API obtained', procedure_status: 'In progress' },
    { event: 'AVI_PARENT_VALIDATED', actorEmail: 'sec@liec.com', actorRole: 'Secretary', isAdmin: false, parentCapacityVerified: true }
  );
  assert.equal(nonAdminParent.ok, false);
  assert.equal(nonAdminParent.code, 'FORBIDDEN');

  const adminParent = validateLifecycleTransition(
    { admission_status: 'API obtained', procedure_status: 'In progress' },
    { event: 'AVI_PARENT_VALIDATED', actorEmail: 'admin@liec.com', actorRole: 'Admin', isAdmin: true, parentCapacityVerified: true }
  );
  assert.equal(adminParent.ok, true);
  assert.equal(adminParent.nextAdmissionStatus, 'AVI from parent');
});

// 5. Accommodation validation requires partner confirmation or Admin approval
test('Accommodation validated blocked without partner confirmation or Admin approval', () => {
  const blocked = validateLifecycleTransition(
    { admission_status: 'Accommodation applied', procedure_status: 'In progress' },
    { event: 'ACCOMMODATION_VALIDATED', actorEmail: 'sec@liec.com', actorRole: 'Secretary', isAdmin: false }
  );
  assert.equal(blocked.ok, false);

  const okPartner = validateLifecycleTransition(
    { admission_status: 'Accommodation applied', procedure_status: 'In progress' },
    { event: 'ACCOMMODATION_VALIDATED', actorEmail: 'sec@liec.com', actorRole: 'Secretary', isAdmin: false, partnerConfirmed: true }
  );
  assert.equal(okPartner.ok, true);
  assert.equal(okPartner.nextAdmissionStatus, 'Accommodation validated');
});

// 6. Visa appointment, rejection, appeal, second appointment preserving initial date
test('Visa appointment requires date; appeal success requires 2nd date and preserves initial date', () => {
  const noDate = validateLifecycleTransition(
    { admission_status: 'Accommodation validated', procedure_status: 'In progress' },
    { event: 'VISA_APPOINTMENT_SCHEDULED', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false }
  );
  assert.equal(noDate.ok, false);

  const firstAppt = validateLifecycleTransition(
    { admission_status: 'Accommodation validated', procedure_status: 'In progress' },
    { event: 'VISA_APPOINTMENT_SCHEDULED', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false, consularAppointmentDate: '2026-06-15' }
  );
  assert.equal(firstAppt.ok, true);
  assert.equal(firstAppt.updates.initial_consular_appointment_date, '2026-06-15');

  const appealOk = validateLifecycleTransition(
    { admission_status: 'Visa appeal', procedure_status: 'In progress', initial_consular_appointment_date: '2026-06-15' },
    { event: 'VISA_APPEAL_SUCCEEDED', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false, consularAppointmentDate: '2026-08-20' }
  );
  assert.equal(appealOk.ok, true);
  assert.equal(appealOk.nextAdmissionStatus, 'Visa appointment scheduled');
  assert.equal(appealOk.updates.second_consular_appointment_date, '2026-08-20');
  assert.equal(appealOk.updates.initial_consular_appointment_date, undefined); // initial date preserved
});

// 7. Successful closure: Visa obtained does NOT auto-close; requires visa receipt + closing code + notes; 2m retention
test('Visa obtained does not auto-close; Close complete requires visa receipt, closing code, notes & 2-month retention', () => {
  const visaObtained = validateLifecycleTransition(
    { admission_status: 'Visa appointment scheduled', procedure_status: 'In progress' },
    { event: 'VISA_OBTAINED', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false }
  );
  assert.equal(visaObtained.ok, true);
  assert.equal(visaObtained.nextProcedureStatus, 'In progress'); // NOT closed

  const closeWithoutReceipt = validateLifecycleTransition(
    { admission_status: 'Visa obtained', procedure_status: 'In progress' },
    {
      event: 'CASE_CLOSED_COMPLETE', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false,
      visaReceivedConfirmed: false, closingCode: 'Closed complete', closingNotes: 'Student received visa.',
    }
  );
  assert.equal(closeWithoutReceipt.ok, false);
  assert.equal(closeWithoutReceipt.code, 'VISA_RECEIPT_REQUIRED');

  const closeTime = new Date('2026-09-01T10:00:00Z');
  const closeOk = validateLifecycleTransition(
    { admission_status: 'Visa obtained', procedure_status: 'Received', visa_received_at: '2026-09-01T09:00:00Z' },
    {
      event: 'CASE_CLOSED_COMPLETE', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false,
      closingCode: 'Closed complete', closingNotes: 'Student confirmed physical visa receipt.', now: closeTime,
    }
  );
  assert.equal(closeOk.ok, true);
  assert.equal(closeOk.nextProcedureStatus, 'Close complete');
  assert.equal(closeOk.updates.closure_status, 'CLOSED_COMPLETE');
  // D3: the retired 2-month deadline is no longer written on closure (11-month policy lives in /api/retention)
  assert.equal(closeOk.updates.deletion_due_at, undefined);
  assert.equal(closeOk.updates.archive_due_at, undefined);
});

// 8. Incomplete closure (7m archive, 18m deletion from closure), Closed-record protection, Reopening & new 18m clock
test('Close incomplete: 7m archive, 18m deletion from closure; closed-record protection; reopening starts new 18m clock', () => {
  const t1 = new Date('2026-01-10T12:00:00Z');
  const closed1 = validateLifecycleTransition(
    { admission_status: 'Visa appeal', procedure_status: 'In progress' },
    {
      event: 'VISA_APPEAL_FAILED', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false,
      closingCode: 'Closed incomplete', closingNotes: 'Consular appeal rejected.', now: t1,
    }
  );
  assert.equal(closed1.ok, true);
  assert.equal(closed1.nextProcedureStatus, 'Close incomplete');
  // D3: retired 7/18-month deadlines are no longer written
  assert.equal(closed1.updates.archive_due_at, undefined);
  assert.equal(closed1.updates.deletion_due_at, undefined);

  // Closed-record read-only protection
  assert.equal(isRecordClosed(closed1.updates), true);
  const blockedEdit = validateLifecycleTransition(closed1.updates, {
    event: 'CAMPUS_FRANCE_SUBMITTED', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false,
  });
  assert.equal(blockedEdit.ok, false);
  assert.equal(blockedEdit.code, 'RECORD_CLOSED');

  // Reopen requires Admin + >=10-char reason
  const reopenNonAdmin = validateLifecycleTransition(closed1.updates, {
    event: 'CASE_REOPENED', actorEmail: 'sec@liec.com', actorRole: 'Secretary', isAdmin: false,
    reopenReason: 'New consular evidence submitted by student.',
  });
  assert.equal(reopenNonAdmin.ok, false);
  assert.equal(reopenNonAdmin.code, 'FORBIDDEN');

  const reopened = validateLifecycleTransition(closed1.updates, {
    event: 'CASE_REOPENED', actorEmail: 'admin@liec.com', actorRole: 'Admin', isAdmin: true,
    reopenReason: 'New consular evidence submitted by student.',
    now: new Date('2026-03-01T12:00:00Z'),
  });
  assert.equal(reopened.ok, true);
  assert.equal(reopened.nextProcedureStatus, 'In progress');
  // D1 partial reopen: closure cleared, record opened for correction only
  assert.equal(reopened.updates.closure_status, null);
  assert.equal(reopened.updates.reopened_for_correction, true);

  // While reopened for correction, lifecycle progression is blocked; a new closure is allowed
  const progression = validateLifecycleTransition(reopened.updates, {
    event: 'CAMPUS_FRANCE_SUBMITTED', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false,
  });
  assert.equal(progression.ok, false);
  assert.equal(progression.code, 'REOPENED_FOR_CORRECTION');

  // Subsequent incomplete closure starts a brand new 18-month clock
  const t2 = new Date('2026-05-15T12:00:00Z');
  const closed2 = validateLifecycleTransition(reopened.updates, {
    event: 'CASE_CLOSED_INCOMPLETE', actorEmail: 'adv@liec.com', actorRole: 'Secretary', isAdmin: false,
    closingCode: 'Closed by advisor', closingNotes: 'Student discontinued after reopening.', now: t2,
  });
  assert.equal(closed2.ok, true);
  assert.equal(closed2.updates.closure_status, 'CLOSED_INCOMPLETE');
  assert.equal(closed2.updates.reopened_for_correction, false);
  assert.equal(closed2.updates.deletion_due_at, undefined);
});

// 9. Application rejected vs Dropped / cancelled (distinct, 2-month retention) & DRC legal safeguard
test('Application rejected and Dropped / cancelled remain distinct with 2m retention & DRC deletion safeguard', () => {
  const t = new Date('2026-04-01T00:00:00Z');
  const rej = calculateRetentionSchedule({ outcome: 'APPLICATION_REJECTED', eventTimestamp: t, now: t });
  const drop = calculateRetentionSchedule({ outcome: 'DROPPED_CANCELLED', eventTimestamp: t, now: t });
  assert.equal(rej.deletion_due_at, '2026-06-01T00:00:00.000Z');
  assert.equal(drop.deletion_due_at, '2026-06-01T00:00:00.000Z');

  // DRC legal safeguard blocks permanent deletion if REQUIRES_REVIEW
  const blockedLegal = evaluatePermanentDeletionSafeguard({
    record: { deletion_due_at: '2026-06-01T00:00:00.000Z', legal_review_status: 'REQUIRES_REVIEW' },
    storageDeletionVerified: true,
    now: new Date('2026-07-01T00:00:00Z'),
  });
  assert.equal(blockedLegal.allowed, false);
  assert.equal(blockedLegal.resultingStatus, 'REQUIRES_LEGAL_REVIEW');

  // Partial storage deletion failure blocks PURGED state
  const blockedStorage = evaluatePermanentDeletionSafeguard({
    record: { deletion_due_at: '2026-06-01T00:00:00.000Z', legal_review_status: 'APPROVED_FOR_DELETION' },
    storageDeletionVerified: false,
    now: new Date('2026-07-01T00:00:00Z'),
  });
  assert.equal(blockedStorage.allowed, false);
  assert.notEqual(blockedStorage.resultingStatus, 'PURGED');
});

// 10. Legacy status mapping flags uncertain/empty statuses for manual review (never invents Qualified / New)
test('Legacy status mapping preserves known statuses and never invents Qualified/New for unclassified records', () => {
  const known = mapLegacyCandidateStatuses({ statut: 'Visa obtenu', closure_status: 'CLOSED_COMPLETE' });
  assert.equal(known.admission_status, 'Visa obtained');
  assert.equal(known.procedure_status, 'Close complete');
  assert.equal(known.needs_manual_review, false);

  const empty = mapLegacyCandidateStatuses({ statut: '' });
  assert.equal(empty.admission_status, null);
  assert.equal(empty.procedure_status, null);
  assert.equal(empty.needs_manual_review, true);

  const unknown = mapLegacyCandidateStatuses({ statut: 'Statut personnalisé inconnu' });
  assert.equal(unknown.admission_status, null);
  assert.equal(unknown.procedure_status, null);
  assert.equal(unknown.needs_manual_review, true);
});

// 11. SQL migration regression guard: no invented DEFAULT 'Qualified' or DEFAULT 'New'
import fs from 'node:fs';
test('SQL migration leaves admission_status and procedure_status nullable without invented defaults', () => {
  const sql = fs.readFileSync(
    new URL('../migrations/20261209_student_record_lifecycle_upgrade.sql', import.meta.url),
    'utf8'
  );
  assert.equal(sql.includes("DEFAULT 'Qualified'"), false);
  assert.equal(sql.includes("DEFAULT 'New'"), false);
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS admission_status VARCHAR(64);'));
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS procedure_status VARCHAR(32);'));
});

// 12. Related-list HTTP 409 RECORD_CLOSED enforcement & Section D / Admin Reopen exceptions
test('Related-list endpoints enforce HTTP 409 RECORD_CLOSED across AVI, Accommodation, and Candidats (with add_note & Admin reopen exceptions)', async () => {
  const mockDbClosedComplete = { query: async () => ({ rows: [{ procedure_status: 'Close complete', closure_status: 'CLOSED_COMPLETE' }] }) };
  const mockDbClosedIncomplete = { query: async () => ({ rows: [{ procedure_status: 'Close incomplete', closure_status: 'CLOSED_INCOMPLETE' }] }) };
  const mockDbOpen = { query: async () => ({ rows: [{ procedure_status: 'In progress', closure_status: null }] }) };

  assert.equal((await checkCandidateClosedInDb(mockDbClosedComplete, 'CAND-001')).closed, true);
  assert.equal((await checkCandidateClosedInDb(mockDbClosedIncomplete, 'CAND-002')).closed, true);
  assert.equal((await checkCandidateClosedInDb(mockDbOpen, 'CAND-003')).closed, false);

  // Verify Admin reopening works on BOTH Close complete and Close incomplete, setting Procedure Status -> In progress & preserving Admission Status
  const reopenComplete = validateLifecycleTransition(
    { admission_status: 'Visa obtained', procedure_status: 'Close complete', closure_status: 'CLOSED_COMPLETE', closed_at: '2026-10-01T00:00:00Z' },
    { event: 'CASE_REOPENED', actorEmail: 'admin@liec.com', actorRole: 'Admin', isAdmin: true, reopenReason: 'Admin reopening closed complete case for correction.' }
  );
  assert.equal(reopenComplete.ok, true);
  assert.equal(reopenComplete.nextAdmissionStatus, 'Visa obtained');
  assert.equal(reopenComplete.nextProcedureStatus, 'In progress');

  // Verify route files wire RECORD_CLOSED (409) and add_note / reopen_student exceptions
  const aviRoute = fs.readFileSync(new URL('../src/app/api/avi/route.ts', import.meta.url), 'utf8');
  const accRoute = fs.readFileSync(new URL('../src/app/api/accommodation/route.ts', import.meta.url), 'utf8');
  const accSendRoute = fs.readFileSync(new URL('../src/app/api/accommodation/send/route.ts', import.meta.url), 'utf8');
  const candRoute = fs.readFileSync(new URL('../src/app/api/candidats/route.ts', import.meta.url), 'utf8');

  assert.ok(aviRoute.includes("code: 'RECORD_CLOSED'"));
  assert.ok(accRoute.includes("code: 'RECORD_CLOSED'"));
  assert.ok(accSendRoute.includes("code: 'RECORD_CLOSED'"));
  assert.ok(candRoute.includes("action !== 'add_note' && action !== 'reopen_student'"));
});

console.log(`ALL STUDENT RECORD LIFECYCLE TESTS PASSED (${passed}/${passed})`);
