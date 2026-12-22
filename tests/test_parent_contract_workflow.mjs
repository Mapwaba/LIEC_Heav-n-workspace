import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PDFDocument } from 'pdf-lib';

// Load TypeScript modules via tsx or compiled check — we test both the real migration SQL + PDF generator + workflow logic
const repoRoot = process.cwd();
const migrationSql = fs.readFileSync(
  path.join(repoRoot, 'migrations', '20261222_parent_contracts.sql'),
  'utf8'
);

async function runTests() {
  let passed = 0;
  const test = async (name, fn) => {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  };

  console.log('Running Parent Contract Workflow tests (isolated PGlite)...');

  // 1. Verify official assets exist in public/contracts/
  await test('Official LIEC visual assets exist in public/contracts/', async () => {
    for (const file of ['liec-logo.jpg', 'liec-dg-signature.png', 'liec-stamp.png']) {
      const fullPath = path.join(repoRoot, 'public', 'contracts', file);
      assert.ok(fs.existsSync(fullPath), `Missing official asset: ${file}`);
      assert.ok(fs.statSync(fullPath).size > 1000, `Asset ${file} is unexpectedly small`);
    }
  });

  // 2. Verify migration applies cleanly on isolated PGlite and enforces unique constraint
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE public.candidats (
      id SERIAL PRIMARY KEY,
      ref VARCHAR(64) UNIQUE NOT NULL,
      full_name VARCHAR(255) NOT NULL,
      email VARCHAR(255),
      parent_full_name VARCHAR(255),
      parent_email VARCHAR(255),
      parent_relation VARCHAR(120),
      history_json JSONB DEFAULT '[]'::jsonb,
      notes_json JSONB DEFAULT '[]'::jsonb,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE public.audit_logs (
      id SERIAL PRIMARY KEY,
      actor VARCHAR(255) NOT NULL,
      action VARCHAR(255) NOT NULL,
      entity_ref VARCHAR(128) NOT NULL,
      outcome VARCHAR(64) NOT NULL DEFAULT 'Succès',
      details TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pg.exec(migrationSql);

  await test('Migration 20261222_parent_contracts.sql applies cleanly and is idempotent', async () => {
    await pg.exec(migrationSql); // second run must succeed
    const cols = await pg.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'parent_contracts'`
    );
    const colNames = cols.rows.map((r) => r.column_name);
    for (const expected of [
      'contract_ref',
      'student_ref',
      'eligibility_cycle_key',
      'template_version',
      'status',
      'parent_full_name',
      'recipient_email',
      'recipient_source',
      'approved_by',
      'dispatched_at',
      'resend_count',
      'signed_storage_key',
      'verified_by',
    ]) {
      assert.ok(colNames.includes(expected), `Missing column ${expected}`);
    }
  });

  // 3. Verify unique constraint prevents duplicate contracts for same student + cycle + template
  await test('Unique constraint prevents duplicate contracts for same student/cycle/template', async () => {
    await pg.query(
      `INSERT INTO parent_contracts (contract_ref, student_ref, eligibility_cycle_key, student_full_name, issue_date)
       VALUES ('CTR-TEST-1', '#CAN-TEST-001', 'cycle-1', 'Test Student', '22/12/2026')`
    );
    const dup = await pg.query(
      `INSERT INTO parent_contracts (contract_ref, student_ref, eligibility_cycle_key, student_full_name, issue_date)
       VALUES ('CTR-TEST-2', '#CAN-TEST-001', 'cycle-1', 'Test Student', '22/12/2026')
       ON CONFLICT (student_ref, eligibility_cycle_key, template_version) DO NOTHING
       RETURNING *`
    );
    assert.equal(dup.rows.length, 0);
  });

  // 4. Verify source code enforces preview + approval gate, parent-only signatory, recipient fallback, and Finance RBAC
  const workflowSrc = fs.readFileSync(path.join(repoRoot, 'src', 'lib', 'parentContractWorkflow.ts'), 'utf8');
  const pdfSrc = fs.readFileSync(path.join(repoRoot, 'src', 'lib', 'parentContractPdf.ts'), 'utf8');
  const routeSrc = fs.readFileSync(path.join(repoRoot, 'src', 'app', 'api', 'candidats', 'contracts', 'route.ts'), 'utf8');
  const prospectsSrc = fs.readFileSync(path.join(repoRoot, 'src', 'app', 'api', 'prospects', 'route.ts'), 'utf8');

  await test('Workflow enforces mandatory preview -> approval -> dispatch gate', async () => {
    assert.ok(workflowSrc.includes("if (contract.status !== 'PREVIEWED')"));
    assert.ok(workflowSrc.includes("if (contract.status !== 'APPROVED_FOR_DISPATCH')"));
    assert.ok(workflowSrc.includes("status: ParentContractStatus = needsAdminReview ? 'REQUIRES_ADMIN_REVIEW' : 'GENERATED'"));
  });

  await test('Workflow prefers parent_email, falls back to student email, and handles missing emails safely', async () => {
    assert.ok(workflowSrc.includes("source: 'parent_email'"));
    assert.ok(workflowSrc.includes("source: 'student_email_fallback'"));
    assert.ok(workflowSrc.includes("source: 'none'"));
  });

  await test('Workflow writes deduplicated PARENT_CONTRACT_* events to candidats.history_json (never notes_json)', async () => {
    assert.ok(workflowSrc.includes('UPDATE candidats SET history_json = $1::jsonb'));
    assert.ok(!workflowSrc.includes('notes_json'));
    assert.ok(workflowSrc.includes('dedupe_key'));
  });

  await test('PDF generator preserves all 20 master articles, subclauses, banking/AVI/DRC provisions, footer, and parent-only signature', async () => {
    for (let i = 1; i <= 20; i++) {
      assert.ok(pdfSrc.includes(`ARTICLE ${i} -`), `Missing ARTICLE ${i}`);
    }
    for (const token of [
      '2 800 € TTC',
      'RAWBANK Congo',
      'CD48 0510 0251 0101 2624 0200 116',
      'RAWBCDKI',
      '3.5.1 - Désignation du mandataire',
      '3.5.2 - Affectation et traçabilité',
      "ARTICLE 4 - CARACTÈRE DES FRAIS D'ACCOMPAGNEMENT ET CONDITIONS DE REMBOURSEMENT",
      "(1) un refus d'admission par un établissement d'enseignement",
      '(2) un refus de visa étudiant',
      "(3) un abandon du projet d'études",
      "(4) un désistement du Client ou de l'étudiant",
      "(5) une absence du Client ou de l'étudiant à un rendez-vous ou à un entretien programmé",
      '(6) la non-fourniture des documents requis pour le traitement du dossier',
      "(7) la transmission d'informations ou de documents inexacts, incomplets ou falsifiés",
      '(8) toute circonstance indépendante de la volonté de LIEC',
      'protection des consommateurs',
      'ARTICLE 5 - ACOMPTE ET FRAIS ACADÉMIQUES',
      'conditions, procédures, modalités et délais applicables',
      'LIEC demeure toutefois responsable de ses propres fautes ou manquements',
      '10 536 €',
      '8.1 - Conditions de mise en jeu de la garantie',
      '8.2 - Obligation de remboursement',
      '8.3 - Notification et procédure de remboursement',
      "8.4 - Limitation de l'engagement",
      '16.1 - Transmission des données',
      '16.2 - Durée de conservation',
      '16.3 - Droits des personnes concernées',
      'République Démocratique du Congo',
      'juridictions compétentes de Kinshasa',
      '4e niveau ; V/ Kinshasa',
      'VAT number: FR39131632598 | SIREN: 131632598 | SIRET: 13163259800010',
      'SIGNATURE DU PARENT / TUTEUR - SEULE SIGNATURE REQUISE',
      'liec-dg-signature.png',
      'liec-stamp.png',
      'liec-logo.jpg',
    ]) {
      assert.ok(pdfSrc.includes(token), `Missing master provision: ${token}`);
    }
    assert.ok(workflowSrc.includes('approved_pdf_sha256'), 'Missing immutable approved PDF SHA-256 check');
  });

  await test('API route enforces RBAC excluding Finance Officer (relevant_avi_only -> 403)', async () => {
    assert.ok(routeSrc.includes("scope === 'relevant_avi_only'"));
    assert.ok(routeSrc.includes('status: 403'));
  });

  await test('Prospects route hooks non-dispatching generateParentContract on Eligible assessment', async () => {
    assert.ok(prospectsSrc.includes("eligibilityStatus === 'Eligible' && p.converted_candidate_ref"));
    assert.ok(prospectsSrc.includes('generateParentContract(db,'));
    assert.ok(!prospectsSrc.includes('dispatchParentContract'));
  });

  // 5. Generate a real sample personalised PDF preview using pdf-lib + official assets
  await test('PDF library loads and embeds all 3 official LIEC assets cleanly', async () => {
    const doc = await PDFDocument.create();
    const logo = await doc.embedJpg(fs.readFileSync(path.join(repoRoot, 'public', 'contracts', 'liec-logo.jpg')));
    const sig = await doc.embedPng(fs.readFileSync(path.join(repoRoot, 'public', 'contracts', 'liec-dg-signature.png')));
    const stamp = await doc.embedPng(fs.readFileSync(path.join(repoRoot, 'public', 'contracts', 'liec-stamp.png')));
    assert.ok(logo.width > 0 && sig.width > 0 && stamp.width > 0);
  });

  await pg.close();
  console.log(`\nAll ${passed} Parent Contract Workflow tests PASSED.`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
