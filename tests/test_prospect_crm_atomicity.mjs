import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { withTransaction } from '../src/lib/db.ts';

const pg = new PGlite();

// Real Production schema for prospects, demandes, prospect_notes, and audit_logs
await pg.exec(`
  CREATE TABLE public.prospects (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(160) NOT NULL,
    stage VARCHAR(64) DEFAULT 'nouveau',
    first_contact_date TIMESTAMPTZ,
    first_contact_method VARCHAR(64),
    first_contact_outcome VARCHAR(120),
    first_contact_notes TEXT,
    eligibility_status VARCHAR(50) DEFAULT 'Pending Review',
    eligibility_date TIMESTAMPTZ,
    eligibility_assessed_by VARCHAR(160),
    eligibility_notes TEXT,
    badge_text VARCHAR(64),
    badge_tone VARCHAR(32),
    meta_right VARCHAR(64),
    meta_right_tone VARCHAR(32),
    qualification_completed BOOLEAN DEFAULT FALSE,
    qualification_date TIMESTAMPTZ
  );

  CREATE TABLE public.demandes (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(160) NOT NULL,
    eligibility_status VARCHAR(50) DEFAULT 'Pending Review',
    eligibility_notes TEXT,
    eligibility_assessed_by VARCHAR(160),
    eligibility_date TIMESTAMPTZ
  );

  CREATE TABLE public.prospect_notes (
    id SERIAL PRIMARY KEY,
    prospect_id INTEGER NOT NULL REFERENCES public.prospects(id) ON DELETE CASCADE,
    author_name VARCHAR(120) NOT NULL,
    author_email VARCHAR(160),
    author_role VARCHAR(64) DEFAULT 'Staff',
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE public.audit_logs (
    id SERIAL PRIMARY KEY,
    actor VARCHAR(160) NOT NULL,
    action VARCHAR(160) NOT NULL,
    entity_ref VARCHAR(160) NOT NULL,
    outcome VARCHAR(64) NOT NULL DEFAULT 'Succès',
    details TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );
`);

const db = {
  engine: 'pglite',
  async query(sql, params) {
    const r = await pg.query(sql, params);
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  },
  async exec(sql) {
    await pg.exec(sql);
  },
};

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log("Running LIEC Heav'n Prospect CRM Atomicity & Author Column Test Suite...");

await test('A. First-contact success: updates prospect, inserts 1 note (author_name/email/role), and 1 audit log', async () => {
  const ins = await db.query(`INSERT INTO public.prospects (full_name, stage) VALUES ('Synthetic Prospect A', 'nouveau') RETURNING id`);
  const pId = ins.rows[0].id;

  const updated = await withTransaction(db, async (tx) => {
    const u = await tx.query(
      `UPDATE prospects SET stage = 'premier_contact', first_contact_date = $1, first_contact_method = $2,
         first_contact_outcome = $3, first_contact_notes = $4, badge_text = 'Contact Établi', badge_tone = 'amber',
         meta_right = 'Éligibilité à évaluer', meta_right_tone = 'amber'
       WHERE id = $5 RETURNING *`,
      ['2026-12-18T00:00:00Z', 'telephone', 'Reachable / Interested', 'Spoke with student', pId]
    );
    await tx.query(
      `INSERT INTO prospect_notes (prospect_id, author_name, author_email, author_role, content) VALUES ($1, $2, $3, $4, $5)`,
      [pId, 'UAT Advisor', 'advisor@liec.test', 'Secretary', '[PREMIER CONTACT] Méthode: telephone.']
    );
    await tx.query(
      `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details) VALUES ($1, 'Enregistrement Premier Contact', $2, 'Succès', $3)`,
      ['UAT Advisor', `PROSPECT-${pId}`, 'Contact via telephone - Reachable / Interested']
    );
    return u.rows[0];
  });

  assert.equal(updated.stage, 'premier_contact');
  const notes = (await db.query(`SELECT * FROM prospect_notes WHERE prospect_id = $1`, [pId])).rows;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].author_name, 'UAT Advisor');
  assert.equal(notes[0].author_email, 'advisor@liec.test');
  assert.equal(notes[0].author_role, 'Secretary');
  const audits = (await db.query(`SELECT * FROM audit_logs WHERE entity_ref = $1`, [`PROSPECT-${pId}`])).rows;
  assert.equal(audits.length, 1);
});

await test('B. Eligibility assessment success: updates prospect, syncs demandes, inserts 1 note and 1 audit log', async () => {
  const ins = await db.query(`INSERT INTO public.prospects (full_name, stage) VALUES ('Synthetic Prospect B', 'premier_contact') RETURNING id`);
  const pId = ins.rows[0].id;
  await db.query(`INSERT INTO public.demandes (full_name, eligibility_status) VALUES ('Synthetic Prospect B', 'Pending Review')`);

  const updated = await withTransaction(db, async (tx) => {
    const u = await tx.query(
      `UPDATE prospects SET stage = 'diagnostic', eligibility_status = $1, eligibility_date = CURRENT_TIMESTAMP,
         eligibility_assessed_by = $2, eligibility_notes = $3, badge_text = 'Éligible LIEC', badge_tone = 'mint',
         meta_right = 'Prêt Inscription', meta_right_tone = 'teal'
       WHERE id = $4 RETURNING *`,
      ['Eligible', 'UAT Admin', 'Strong academic record', pId]
    );
    await tx.query(
      `UPDATE demandes SET eligibility_status = $1, eligibility_notes = $2, eligibility_assessed_by = $3, eligibility_date = CURRENT_TIMESTAMP
       WHERE LOWER(full_name) = LOWER($4)`,
      ['Eligible', 'Strong academic record', 'UAT Admin', u.rows[0].full_name]
    );
    await tx.query(
      `INSERT INTO prospect_notes (prospect_id, author_name, author_email, author_role, content) VALUES ($1, $2, $3, $4, $5)`,
      [pId, 'UAT Admin', 'admin@liec.test', 'Admin', '[BILAN ÉLIGIBILITÉ] Statut: Eligible.']
    );
    await tx.query(
      `INSERT INTO audit_logs (actor, action, entity_ref, outcome, details) VALUES ($1, 'Évaluation Éligibilité Prospect', $2, 'Succès', $3)`,
      ['UAT Admin', `PROSPECT-${pId}`, 'Statut: Eligible']
    );
    return u.rows[0];
  });

  assert.equal(updated.eligibility_status, 'Eligible');
  const dem = (await db.query(`SELECT eligibility_status FROM demandes WHERE full_name = 'Synthetic Prospect B'`)).rows[0];
  assert.equal(dem.eligibility_status, 'Eligible');
  const notes = (await db.query(`SELECT * FROM prospect_notes WHERE prospect_id = $1`, [pId])).rows;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].author_name, 'UAT Admin');
  assert.equal(notes[0].author_email, 'admin@liec.test');
  assert.equal(notes[0].author_role, 'Admin');
  const audits = (await db.query(`SELECT * FROM audit_logs WHERE entity_ref = $1`, [`PROSPECT-${pId}`])).rows;
  assert.equal(audits.length, 1);
});

await test('C. First-contact rollback: forced note insert failure rolls back prospect update (zero partial writes)', async () => {
  const ins = await db.query(`INSERT INTO public.prospects (full_name, stage) VALUES ('Synthetic Prospect C', 'nouveau') RETURNING id`);
  const pId = ins.rows[0].id;

  await assert.rejects(
    () =>
      withTransaction(db, async (tx) => {
        await tx.query(`UPDATE prospects SET stage = 'premier_contact' WHERE id = $1`, [pId]);
        // Force failure (NULL violates NOT NULL on author_name)
        await tx.query(
          `INSERT INTO prospect_notes (prospect_id, author_name, content) VALUES ($1, NULL, $2)`,
          [pId, 'Should fail']
        );
      }),
    /null value in column "author_name"/i
  );

  const p = (await db.query(`SELECT stage FROM prospects WHERE id = $1`, [pId])).rows[0];
  assert.equal(p.stage, 'nouveau', 'Prospect update must be rolled back');
  assert.equal((await db.query(`SELECT * FROM prospect_notes WHERE prospect_id = $1`, [pId])).rows.length, 0);
  assert.equal((await db.query(`SELECT * FROM audit_logs WHERE entity_ref = $1`, [`PROSPECT-${pId}`])).rows.length, 0);
});

await test('D. Eligibility rollback: forced note/audit failure rolls back both prospect and demandes updates', async () => {
  const ins = await db.query(`INSERT INTO public.prospects (full_name, stage, eligibility_status) VALUES ('Synthetic Prospect D', 'premier_contact', 'Pending Review') RETURNING id`);
  const pId = ins.rows[0].id;
  await db.query(`INSERT INTO public.demandes (full_name, eligibility_status) VALUES ('Synthetic Prospect D', 'Pending Review')`);

  await assert.rejects(
    () =>
      withTransaction(db, async (tx) => {
        await tx.query(`UPDATE prospects SET stage = 'diagnostic', eligibility_status = 'Eligible' WHERE id = $1`, [pId]);
        await tx.query(`UPDATE demandes SET eligibility_status = 'Eligible' WHERE LOWER(full_name) = LOWER('Synthetic Prospect D')`);
        // Force failure on audit_logs (NULL actor violates NOT NULL)
        await tx.query(`INSERT INTO audit_logs (actor, action, entity_ref) VALUES (NULL, 'Évaluation Éligibilité Prospect', $1)`, [`PROSPECT-${pId}`]);
      }),
    /null value in column "actor"/i
  );

  const p = (await db.query(`SELECT stage, eligibility_status FROM prospects WHERE id = $1`, [pId])).rows[0];
  assert.equal(p.stage, 'premier_contact');
  assert.equal(p.eligibility_status, 'Pending Review');
  const d = (await db.query(`SELECT eligibility_status FROM demandes WHERE full_name = 'Synthetic Prospect D'`)).rows[0];
  assert.equal(d.eligibility_status, 'Pending Review');
  assert.equal((await db.query(`SELECT * FROM prospect_notes WHERE prospect_id = $1`, [pId])).rows.length, 0);
  assert.equal((await db.query(`SELECT * FROM audit_logs WHERE entity_ref = $1`, [`PROSPECT-${pId}`])).rows.length, 0);
});

await test('E. Regression & source verification: zero prospect_notes.author references, withTransaction used in both actions', async () => {
  const route = fs.readFileSync(new URL('../src/app/api/prospects/route.ts', import.meta.url), 'utf8');
  assert.ok(!route.includes('prospect_notes (prospect_id, author,'), 'Invalid author column reference must be removed');
  assert.ok(route.includes("import { getDb, withTransaction } from '../../../lib/db';"), 'withTransaction must be imported');
  const fcBlock = route.split("if (action === 'record_first_contact')")[1].split("if (action === 'record_eligibility')")[0];
  assert.ok(fcBlock.includes('withTransaction(db, async (tx)'), 'record_first_contact must use withTransaction');
  assert.ok(fcBlock.includes('INSERT INTO prospect_notes (prospect_id, author_name, author_email, author_role, content)'), 'record_first_contact must use author_name');
  const elBlock = route.split("if (action === 'record_eligibility')")[1].split("if (action === 'complete_registration')")[0];
  assert.ok(elBlock.includes('withTransaction(db, async (tx)'), 'record_eligibility must use withTransaction');
  assert.ok(!elBlock.includes("db.query('BEGIN')"), 'record_eligibility must not call pool BEGIN');
  assert.ok(elBlock.includes('INSERT INTO prospect_notes (prospect_id, author_name, author_email, author_role, content)'), 'record_eligibility must use author_name');
  const comments = fs.readFileSync(new URL('../src/app/api/prospects/comments/route.ts', import.meta.url), 'utf8');
  assert.ok(comments.includes('INSERT INTO prospect_notes (prospect_id, author_name, author_email, author_role, content)'), 'Prospect comments route unchanged');
});

await test('F. Qualification stage UPDATE avoids PostgreSQL 42P08 (inconsistent types deduced for parameter $1)', async () => {
  const ins = await db.query(`INSERT INTO public.prospects (full_name, stage) VALUES ('Synthetic Prospect F', 'diagnostic') RETURNING id`);
  const pId = ins.rows[0].id;
  const stage = 'qualifie';
  const isQualifiedStage = stage === 'qualifie';
  await db.query(
    `UPDATE prospects SET
      stage = $1,
      badge_text = $2,
      badge_tone = $3,
      qualification_completed = CASE WHEN $5::boolean THEN TRUE ELSE qualification_completed END,
      qualification_date = CASE WHEN $5::boolean AND qualification_date IS NULL THEN CURRENT_TIMESTAMP ELSE qualification_date END
     WHERE id = $4`,
    [stage, 'Qualifié CRM', 'gold', pId, isQualifiedStage]
  );
  const p = (await db.query(`SELECT stage, badge_text, qualification_completed, qualification_date FROM prospects WHERE id = $1`, [pId])).rows[0];
  assert.equal(p.stage, 'qualifie');
  assert.equal(p.badge_text, 'Qualifié CRM');
  assert.equal(p.qualification_completed, true);
  assert.ok(p.qualification_date);
});

await test('G. POST /api/candidats syncs verified qualification state from prospect so WEBINAIRE_STARTED succeeds', async () => {
  const route = fs.readFileSync(new URL('../src/app/api/candidats/route.ts', import.meta.url), 'utf8');
  assert.ok(route.includes('prospect_id, qualification_status, qualified_at, registration_completed, first_instalment_paid'));
  assert.ok(route.includes("verifiedProspect.eligibility_status === 'Eligible'"));
  assert.ok(route.includes('verifiedProspect.registration_completed === true'));
  assert.ok(route.includes('verifiedProspect.first_instalment_paid === true'));
});

console.log(`ALL PROSPECT CRM ATOMICITY TESTS PASSED (${passed}/${passed})`);
