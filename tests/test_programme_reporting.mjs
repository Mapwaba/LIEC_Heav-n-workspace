import assert from 'node:assert/strict';
import {
  evaluateMilestoneAtCutoff,
  evaluateClosureAtCutoff,
  computeClosureCounts,
} from '../src/lib/programmeReportHelpers.ts';

function run() {
  const cutoff = new Date('2026-06-30T23:59:59Z');

  // 1 & 2 & 3. Closure status mapped from source records, non-zero counts, exact cohort reconciliation
  const sourceRows = [
    { closure_status: null, closed_at: null },
    { closure_status: 'CLOSED_COMPLETE', closed_at: '2026-06-15T10:00:00Z' },
    { closure_status: 'CLOSED_INCOMPLETE', closed_at: '2026-06-20T12:00:00Z' },
    // Closed AFTER cutoff -> must be counted as Active as of cutoff (no double counting)
    { closure_status: 'CLOSED_COMPLETE', closed_at: '2026-07-10T09:00:00Z' },
  ];
  const counts = computeClosureCounts(sourceRows, 'finalised', cutoff);
  assert.equal(counts.active_students_count, 2);
  assert.equal(counts.closed_complete_count, 1);
  assert.equal(counts.closed_incomplete_count, 1);
  assert.equal(
    counts.active_students_count + counts.closed_complete_count + counts.closed_incomplete_count,
    sourceRows.length
  );

  // 4. Post-cutoff milestone completion excluded from finalised report
  const postCutoffM4 = evaluateMilestoneAtCutoff(
    { num: 4, title: 'Visa & Installation', status: 'VALIDÉ', tone: 'done', completed_at: '2026-07-05T14:00:00Z' },
    'finalised',
    cutoff
  );
  assert.equal(postCutoffM4.status, 'EN COURS');
  assert.equal(postCutoffM4.tone, 'active');
  assert.equal(postCutoffM4.completed_at, null);
  assert.equal(postCutoffM4.completion_date_recorded, false);

  // 5. Pre-cutoff milestone completion retained
  const preCutoffM4 = evaluateMilestoneAtCutoff(
    { num: 4, title: 'Visa & Installation', status: 'VALIDÉ', tone: 'done', completed_at: '2026-06-25T14:00:00Z' },
    'finalised',
    cutoff
  );
  assert.equal(preCutoffM4.status, 'VALIDÉ');
  assert.equal(preCutoffM4.tone, 'done');
  assert.equal(preCutoffM4.completed_at, '2026-06-25T14:00:00Z');
  assert.equal(preCutoffM4.completion_date_recorded, true);

  // 6. Legacy completed milestone without timestamp -> completed_at: null, completion_date_recorded: false (never invented)
  const legacyM1 = evaluateMilestoneAtCutoff(
    { num: 1, title: 'Orientation', status: 'VALIDÉ', tone: 'done' },
    'finalised',
    cutoff
  );
  assert.equal(legacyM1.status, 'VALIDÉ');
  assert.equal(legacyM1.completed_at, null);
  assert.equal(legacyM1.completion_date_recorded, false);

  // 7. Live mode (no cutoff) reflects current closure status
  assert.equal(evaluateClosureAtCutoff('CLOSED_COMPLETE', '2026-07-10T09:00:00Z', 'live', null), 'CLOSED_COMPLETE');

  console.log('ALL PROGRAMME REPORTING CUTOFF & CLOSURE TESTS PASSED (7/7)');
}

run();
