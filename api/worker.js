// Cloudflare Worker for Crazy Cricket Street.
// - Serves the built game from the ASSETS binding (static files).
// - Provides the shared leaderboard API on /api/leaderboard, stored in D1 (env.DB).
// No login: anyone can read the top scores and submit an innings score.
// The entry module exports only the fetch handler (Workers treats other named
// exports as extra entrypoints); pure rules live in ./leaderboard.js.
import { TOP_LIMIT, parseSubmission } from './leaderboard.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

async function ensureSchema(db) {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS leaderboard (
        name_key TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        score INTEGER NOT NULL,
        fours INTEGER NOT NULL DEFAULT 0,
        sixes INTEGER NOT NULL DEFAULT 0,
        balls INTEGER NOT NULL DEFAULT 0,
        games INTEGER NOT NULL DEFAULT 1,
        updated_at INTEGER NOT NULL
      )`
    )
    .run();
}

async function totalPlayers(db) {
  const row = await db.prepare('SELECT COUNT(*) AS n FROM leaderboard').first();
  return row ? row.n : 0;
}

async function playerStatus(db, nameKey) {
  const row = await db
    .prepare('SELECT name, score, fours, sixes, balls, games FROM leaderboard WHERE name_key = ?1')
    .bind(nameKey)
    .first();
  const total = await totalPlayers(db);
  if (!row) return { rank: null, total, best: 0 };
  const ahead = await db.prepare('SELECT COUNT(*) AS n FROM leaderboard WHERE score > ?1').bind(row.score).first();
  return { rank: (ahead ? ahead.n : 0) + 1, total, best: row.score };
}

async function handleApi(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (!env.DB) return json({ error: 'leaderboard_unavailable' }, 503);
  const db = env.DB;
  await ensureSchema(db);

  if (request.method === 'GET') {
    const { results } = await db
      .prepare(
        `SELECT name, score, fours, sixes, balls, games
         FROM leaderboard
         ORDER BY score DESC, updated_at ASC
         LIMIT ?1`
      )
      .bind(TOP_LIMIT)
      .all();
    const entries = (results || []).map((r, i) => ({ rank: i + 1, ...r }));
    return json({ entries, total: await totalPlayers(db) });
  }

  if (request.method === 'POST') {
    const text = await request.text();
    if (text.length > 2048) return json({ error: 'too_large' }, 413);
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: 'bad_json' }, 400);
    }
    const parsed = parseSubmission(body);
    if (!parsed.ok) return json({ error: parsed.error }, 400);
    const e = parsed.entry;
    const existing = await db.prepare('SELECT score FROM leaderboard WHERE name_key = ?1').bind(e.nameKey).first();
    const improved = !existing || e.score > existing.score;
    // One row per nickname: only a better score replaces the stored innings.
    await db
      .prepare(
        `INSERT INTO leaderboard (name_key, name, score, fours, sixes, balls, games, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1, ?7)
         ON CONFLICT(name_key) DO UPDATE SET
           name = CASE WHEN excluded.score > leaderboard.score THEN excluded.name ELSE leaderboard.name END,
           fours = CASE WHEN excluded.score > leaderboard.score THEN excluded.fours ELSE leaderboard.fours END,
           sixes = CASE WHEN excluded.score > leaderboard.score THEN excluded.sixes ELSE leaderboard.sixes END,
           balls = CASE WHEN excluded.score > leaderboard.score THEN excluded.balls ELSE leaderboard.balls END,
           score = MAX(leaderboard.score, excluded.score),
           games = leaderboard.games + 1,
           updated_at = CASE WHEN excluded.score > leaderboard.score THEN excluded.updated_at ELSE leaderboard.updated_at END`
      )
      .bind(e.nameKey, e.name, e.score, e.fours, e.sixes, e.balls, Date.now())
      .run();
    const status = await playerStatus(db, e.nameKey);
    return json({ ok: true, improved, rank: status.rank, total: status.total, best: status.best });
  }

  return json({ error: 'method_not_allowed' }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/leaderboard' || url.pathname === '/api/leaderboard/') {
      try {
        return await handleApi(request, env);
      } catch (err) {
        return json({ error: 'server_error' }, 500);
      }
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'not_found' }, 404);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    return env.ASSETS.fetch(request);
  },
};
