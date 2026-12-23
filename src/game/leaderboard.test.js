import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanNickname,
  fetchLeaderboard,
  leaderboardBase,
  leaderboardUrl,
  loadNickname,
  saveNickname,
  submitScore,
} from './leaderboard.js';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

function fakeFetch(payload, { ok = true, status = 200, json = true } = {}) {
  const calls = [];
  const fn = async (url, options) => {
    calls.push({ url, options });
    return { ok, status, json: async () => (json ? payload : JSON.parse('not json')) };
  };
  fn.calls = calls;
  return fn;
}

test('leaderboard URL: same origin by default, custom base supported', () => {
  assert.equal(leaderboardUrl(''), '/api/leaderboard');
  assert.equal(leaderboardUrl('https://ccs.example.workers.dev'), 'https://ccs.example.workers.dev/api/leaderboard');
  assert.equal(leaderboardUrl('https://ccs.example.workers.dev/'), 'https://ccs.example.workers.dev/api/leaderboard');
  assert.equal(typeof leaderboardBase(), 'string');
});

test('nickname rules match the server and are saved in LocalStorage', () => {
  assert.equal(cleanNickname('  Asha  '), 'Asha');
  assert.equal(cleanNickname('a'), '');
  assert.equal(cleanNickname('<b>'), '');
  store.clear();
  assert.equal(loadNickname(), '');
  assert.equal(saveNickname('  Ravi k '), 'Ravi k');
  assert.equal(loadNickname(), 'Ravi k');
  assert.equal(saveNickname('x'), '', 'an invalid nickname is not saved');
  assert.equal(loadNickname(), 'Ravi k');
});

test('fetchLeaderboard returns the entries and applies a display limit', async () => {
  const payload = {
    entries: [
      { rank: 1, name: 'Max', score: 180, fours: 0, sixes: 30, balls: 30, games: 1 },
      { rank: 2, name: 'Ravi k', score: 120, fours: 9, sixes: 14, balls: 30, games: 2 },
      { rank: 3, name: 'Asha', score: 88, fours: 10, sixes: 8, balls: 30, games: 3 },
    ],
    total: 3,
  };
  const f = fakeFetch(payload);
  const all = await fetchLeaderboard({ fetchImpl: f, base: 'https://api.test' });
  assert.equal(all.total, 3);
  assert.equal(all.entries.length, 3);
  assert.equal(f.calls[0].url, 'https://api.test/api/leaderboard');
  assert.equal(f.calls[0].options.method, 'GET');

  const top = await fetchLeaderboard({ fetchImpl: f, base: 'https://api.test', limit: 2 });
  assert.equal(top.entries.length, 2);
  assert.equal(top.total, 3);
});

test('fetchLeaderboard fails cleanly when the server is down or returns bad data', async () => {
  await assert.rejects(() => fetchLeaderboard({ fetchImpl: fakeFetch({ error: 'server_error' }, { ok: false, status: 500 }) }), /server_error/);
  await assert.rejects(async () => fetchLeaderboard({ fetchImpl: async () => { throw new Error('network'); } }), /network/);
  const weird = await fetchLeaderboard({ fetchImpl: fakeFetch({}) });
  assert.deepEqual(weird, { entries: [], total: 0 });
});

test('submitScore posts a clean innings and returns the rank', async () => {
  const f = fakeFetch({ ok: true, improved: true, rank: 2, total: 5, best: 118 });
  const res = await submitScore({ name: '  Bunty ', score: 118.9, fours: 14, sixes: 8, balls: 30 }, { fetchImpl: f, base: 'https://api.test/' });
  assert.deepEqual(res, { ok: true, improved: true, rank: 2, total: 5, best: 118 });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, 'https://api.test/api/leaderboard');
  assert.equal(f.calls[0].options.method, 'POST');
  assert.deepEqual(JSON.parse(f.calls[0].options.body), { name: 'Bunty', score: 118, fours: 14, sixes: 8, balls: 30 });

  // Missing / invalid nickname never reaches the network.
  const g = fakeFetch({});
  await assert.rejects(() => submitScore({ name: 'x', score: 10 }, { fetchImpl: g }), /bad_name/);
  assert.equal(g.calls.length, 0);
  // A server rejection is reported as an error.
  await assert.rejects(
    () => submitScore({ name: 'Bunty', score: 999 }, { fetchImpl: fakeFetch({ error: 'bad_score' }, { ok: false, status: 400 }) }),
    /bad_score/
  );
});
