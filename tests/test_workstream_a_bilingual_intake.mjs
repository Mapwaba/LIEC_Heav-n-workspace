import assert from 'node:assert/strict';

// Lightweight runner verifying status mapping & translator logic via tsx/next build compatibility
import { getApplicationStatusLabel, isArchivedStatus } from '../src/lib/statusLabels.ts';
import {
  detectSubmissionLanguage,
  normalizeIntakeToEnglish,
} from '../src/lib/intakeTranslator.ts';

async function run() {
  // 1. Status label mapping (internal DB values untouched)
  assert.equal(getApplicationStatusLabel('Nouveau', 'en'), 'New');
  assert.equal(getApplicationStatusLabel('Nouveau', 'fr'), 'Nouveau');
  assert.equal(getApplicationStatusLabel('Archived', 'en'), 'Archived');
  assert.equal(getApplicationStatusLabel('Archived', 'fr'), 'Archivé');
  assert.equal(getApplicationStatusLabel('En cours (Jalon 1)', 'en'), 'In Progress (Milestone 1)');
  assert.equal(getApplicationStatusLabel('En cours (Jalon 1)', 'fr'), 'En cours (Jalon 1)');
  assert.equal(getApplicationStatusLabel('QUALIFIED', 'en'), 'Qualified');
  assert.equal(getApplicationStatusLabel('QUALIFIED', 'fr'), 'Qualifié');
  assert.equal(getApplicationStatusLabel('Convertie', 'en'), 'Converted');
  assert.equal(getApplicationStatusLabel('Convertie', 'fr'), 'Convertie');

  // 2. Archived exclusion helper
  assert.equal(isArchivedStatus('Archived', false), true);
  assert.equal(isArchivedStatus('Archivé', false), true);
  assert.equal(isArchivedStatus('Nouveau', true), true);
  assert.equal(isArchivedStatus('Nouveau', false), false);

  // 3. French structured intake -> completed at $0 cost, school name & Bac+3 protected
  const frRes = await normalizeIntakeToEnglish({
    current_activity: 'Étudiant Bac+2',
    budget_range: 'Non renseigné',
    program: '7. ESMES Business School Lyon (Management, RSE & tech) - Bachelor Management & RSE (Bac+3)',
  });
  assert.equal(frRes.original_language, 'fr');
  assert.equal(frRes.translation_status, 'completed');
  assert.equal(frRes.english_translations?.current_activity, 'Bac+2 Student');
  assert.equal(frRes.english_translations?.budget_range, 'Not provided');
  assert.ok(frRes.english_translations?.program?.includes('ESMES Business School Lyon'));
  assert.ok(frRes.english_translations?.program?.includes('Bac+3'));

  // 4. Already-English intake -> not_needed
  const enRes = await normalizeIntakeToEnglish({
    current_activity: 'Undergraduate student',
    budget_range: '8 000 EUR - 12 000 EUR',
    program: 'MyDigitalSchool - Bachelor Web & Digital (Bac+3)',
  });
  assert.equal(enRes.original_language, 'en');
  assert.equal(enRes.translation_status, 'not_needed');

  // 5. Unresolved French free-text without self-hosted Argos host -> pending (NEVER falsely completed)
  delete process.env.SELF_HOSTED_LIBRETRANSLATE_URL;
  const pendingRes = await normalizeIntakeToEnglish({
    current_activity: 'Je souhaite reprendre mes études en informatique à Lyon dès septembre',
    budget_range: 'Non renseigné',
    program: 'MyDigitalSchool - Bachelor',
  });
  assert.equal(pendingRes.original_language, 'fr');
  assert.equal(pendingRes.translation_status, 'pending');
  assert.equal(pendingRes.english_translations?.budget_range, 'Not provided');
  assert.equal(pendingRes.english_translations?.current_activity, undefined);

  // 6. Short / ambiguous text -> und
  assert.equal(detectSubmissionLanguage({ current_activity: '123' }), 'und');

  console.log('ALL WORKSTREAM A BILINGUAL INTAKE TESTS PASSED (6/6)');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
