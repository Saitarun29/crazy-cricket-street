// Shared rules for the leaderboard API (no runtime APIs, so Node tests can import it).

export const MAX_NAME = 14;
export const MAX_BALLS = 30;
export const MAX_RUNS = MAX_BALLS * 6;
export const TOP_LIMIT = 20;

// Nickname rules: 2..14 visible characters, no control characters or angle brackets.
export function cleanName(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME)
    .trim();
  return s.length >= 2 ? s : '';
}

const isInt = (v) => typeof v === 'number' && Number.isInteger(v);

// Validates a submitted innings. Returns { ok: true, entry } or { ok: false, error }.
export function parseSubmission(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad_body' };
  const name = cleanName(body.name);
  if (!name) return { ok: false, error: 'bad_name' };
  const { score, fours = 0, sixes = 0, balls = 0 } = body;
  if (!isInt(score) || score < 0 || score > MAX_RUNS) return { ok: false, error: 'bad_score' };
  if (!isInt(fours) || fours < 0 || fours > MAX_BALLS) return { ok: false, error: 'bad_stats' };
  if (!isInt(sixes) || sixes < 0 || sixes > MAX_BALLS) return { ok: false, error: 'bad_stats' };
  if (!isInt(balls) || balls < 0 || balls > MAX_BALLS) return { ok: false, error: 'bad_stats' };
  if (fours + sixes > balls) return { ok: false, error: 'bad_stats' };
  if (4 * fours + 6 * sixes > score) return { ok: false, error: 'bad_stats' };
  // A ball without a boundary is worth at most 3 runs.
  if (score > 4 * fours + 6 * sixes + 3 * (balls - fours - sixes)) return { ok: false, error: 'bad_stats' };
  return { ok: true, entry: { name, nameKey: name.toLowerCase(), score, fours, sixes, balls } };
}
