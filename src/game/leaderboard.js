// Online leaderboard client. The API is served by the hosted backend
// (/api/leaderboard). Set VITE_LEADERBOARD_BASE at build time when the game and
// the API live on different hosts; empty means "same origin".
import { cleanName, MAX_NAME } from '../../api/leaderboard.js';

const NICK_KEY = 'crazy-cricket-street:nickname';
export const NICKNAME_MAX = MAX_NAME;

export function leaderboardBase() {
  const env = import.meta.env;
  const base = env && env.VITE_LEADERBOARD_BASE ? String(env.VITE_LEADERBOARD_BASE) : '';
  return base.replace(/\/+$/, '');
}

export function leaderboardUrl(base = leaderboardBase()) {
  return `${String(base).replace(/\/+$/, '')}/api/leaderboard`;
}

// Nickname rules shared with the server: 2..14 visible characters.
export function cleanNickname(raw) {
  return cleanName(raw);
}

export function loadNickname() {
  try {
    return localStorage.getItem(NICK_KEY) || '';
  } catch {
    return '';
  }
}

export function saveNickname(raw) {
  const name = cleanName(raw);
  if (!name) return '';
  try {
    localStorage.setItem(NICK_KEY, name);
  } catch {
    // Storage can be blocked (private mode). The game still works.
  }
  return name;
}

async function request(url, options, fetchImpl, timeoutMs) {
  const f = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
  if (!f) throw new Error('fetch_unavailable');
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await f(url, { ...options, signal: ctrl ? ctrl.signal : undefined });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok || !data) throw new Error((data && data.error) || `http_${res.status}`);
    return data;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Top players. Returns { entries: [{ rank, name, score, fours, sixes, balls, games }], total }.
export async function fetchLeaderboard({ base, fetchImpl, limit } = {}) {
  const data = await request(
    leaderboardUrl(base),
    { method: 'GET', headers: { Accept: 'application/json' } },
    fetchImpl,
    7000
  );
  const entries = Array.isArray(data.entries) ? data.entries : [];
  const total = Number.isFinite(data.total) ? data.total : entries.length;
  return { entries: Number.isFinite(limit) ? entries.slice(0, limit) : entries, total };
}

// Sends one innings. The server keeps only the best score for each nickname.
// Returns { ok, improved, rank, total, best }.
export async function submitScore(innings, { base, fetchImpl } = {}) {
  const name = cleanName(innings && innings.name);
  if (!name) throw new Error('bad_name');
  const int = (v) => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
  const body = {
    name,
    score: int(innings.score),
    fours: int(innings.fours),
    sixes: int(innings.sixes),
    balls: int(innings.balls),
  };
  return request(
    leaderboardUrl(base),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    },
    fetchImpl,
    8000
  );
}
