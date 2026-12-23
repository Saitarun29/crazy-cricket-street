import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_NAME, MAX_RUNS, cleanName, parseSubmission } from './leaderboard.js';

test('cleanName: trims, collapses spaces, strips markup, 2 to 14 characters', () => {
  assert.equal(cleanName('  Bunty  '), 'Bunty');
  assert.equal(cleanName('Ravi   k'), 'Ravi k');
  assert.equal(cleanName('<script>'), 'script');
  assert.equal(cleanName('a\u0000b\nc'), 'abc');
  assert.equal(cleanName('x'.repeat(40)), 'x'.repeat(MAX_NAME));
  assert.equal(cleanName('a'), '', 'one character is too short');
  assert.equal(cleanName('   '), '');
  assert.equal(cleanName('<>'), '');
  assert.equal(cleanName(123), '');
  assert.equal(cleanName(null), '');
});

test('parseSubmission accepts a normal innings', () => {
  const r = parseSubmission({ name: ' Asha ', score: 64, fours: 7, sixes: 6, balls: 30 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.entry, { name: 'Asha', nameKey: 'asha', score: 64, fours: 7, sixes: 6, balls: 30 });
});

test('parseSubmission accepts the extremes of a real match', () => {
  assert.equal(parseSubmission({ name: 'Duck', score: 0, fours: 0, sixes: 0, balls: 1 }).ok, true);
  assert.equal(parseSubmission({ name: 'Max', score: MAX_RUNS, fours: 0, sixes: 30, balls: 30 }).ok, true);
  // All out for 0 off 3 balls.
  assert.equal(parseSubmission({ name: 'Zero', score: 0, fours: 0, sixes: 0, balls: 3 }).ok, true);
  // 12 fours + 6 sixes + 12 singles = 96.
  assert.equal(parseSubmission({ name: 'Mix', score: 96, fours: 12, sixes: 6, balls: 30 }).ok, true);
});

test('parseSubmission rejects bad names, bad scores and impossible stats', () => {
  assert.equal(parseSubmission(null).error, 'bad_body');
  assert.equal(parseSubmission({ name: 'a', score: 5 }).error, 'bad_name');
  assert.equal(parseSubmission({ name: 'Asha', score: -1 }).error, 'bad_score');
  assert.equal(parseSubmission({ name: 'Asha', score: 181 }).error, 'bad_score');
  assert.equal(parseSubmission({ name: 'Asha', score: 12.5 }).error, 'bad_score');
  assert.equal(parseSubmission({ name: 'Asha', score: '50' }).error, 'bad_score');
  assert.equal(parseSubmission({ name: 'Asha', score: 50, fours: 31, sixes: 0, balls: 30 }).error, 'bad_stats');
  assert.equal(parseSubmission({ name: 'Asha', score: 50, fours: 20, sixes: 20, balls: 30 }).error, 'bad_stats', 'more boundaries than balls');
  assert.equal(parseSubmission({ name: 'Asha', score: 50, fours: 1, sixes: 0, balls: 3 }).error, 'bad_stats', 'more runs than the boundary count allows');
  assert.equal(parseSubmission({ name: 'Asha', score: 50, fours: 1, sixes: 0, balls: 30 }).ok, true, '50 off 30 balls with one four is possible');
  assert.equal(parseSubmission({ name: 'Asha', score: 10, fours: 2, sixes: 1, balls: 10 }).error, 'bad_stats', 'fewer runs than the boundaries give');
  assert.equal(parseSubmission({ name: 'Asha', score: 10, fours: 2, sixes: 0, balls: 10 }).ok, true, '8 from two fours and 2 singles is possible');
  assert.equal(parseSubmission({ name: 'Asha', score: 100, fours: 1, sixes: 0, balls: 1 }).error, 'bad_stats', '100 from one ball is impossible');
});
