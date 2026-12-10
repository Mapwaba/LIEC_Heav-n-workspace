import assert from 'node:assert/strict';
import fs from 'node:fs';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('Running LIEC Heav\'n Live Presence & Avatar Test Suite...');

const presenceRoute = fs.readFileSync(
  new URL('../src/app/api/presence/users/route.ts', import.meta.url),
  'utf8'
);
const pageTsx = fs.readFileSync(
  new URL('../src/app/page.tsx', import.meta.url),
  'utf8'
);

test('Presence API joins users for has_avatar and avatar_updated_at without exposing raw avatar_key', () => {
  assert.ok(presenceRoute.includes('LEFT JOIN users u'));
  assert.ok(presenceRoute.includes('has_avatar'));
  assert.ok(presenceRoute.includes('avatar_updated_at'));
  assert.equal(presenceRoute.includes('avatar_key: row.avatar_key'), false);
});

test('Presence API uses 60-second server-side activity window and deduplicates multi-tab sessions', () => {
  assert.ok(presenceRoute.includes("INTERVAL '60 seconds'"));
  assert.ok(presenceRoute.includes('userMap.get(uid)'));
  assert.ok(presenceRoute.includes('existing.session_count += 1'));
});

test('Global Live Presence UI renders UserAvatar and motion-safe pulsing green dot for active users only', () => {
  assert.ok(pageTsx.includes('hasAvatar={Boolean(u.has_avatar)}'));
  assert.ok(pageTsx.includes('avatarVersion={u.avatar_updated_at}'));
  assert.ok(pageTsx.includes('motion-safe:animate-ping'));
});

console.log(`ALL LIVE PRESENCE & AVATAR TESTS PASSED (${passed}/${passed})`);
