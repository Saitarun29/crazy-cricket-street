// Pure game rules for Crazy Cricket Street. No DOM, no React.
import { MATCH, DIRECTIONS, TIMING_WINDOWS } from './config.js';

export { MATCH, DIRECTIONS, TIMING_WINDOWS };
export const TIMING = TIMING_WINDOWS;

export const TIMING_LABEL = Object.freeze({
  perfect: 'PERFECT HIT',
  good: 'GOOD HIT',
  early: 'EARLY',
  late: 'LATE',
  miss: 'MISS',
});

// The ball gets a little quicker with every delivery: 980 ms -> 680 ms.
export function travelTimeForBall(ballIndex) {
  const i = Math.min(Math.max(0, ballIndex), MATCH.maxBalls - 1);
  return 980 - (300 * i) / (MATCH.maxBalls - 1);
}

// pressDiff = pressTime - idealPressTime (ms). null means the player did not swing.
// Returns 'perfect' | 'good' | 'early' | 'late' | 'miss'.
export function evaluateTiming(pressDiff, windows = TIMING_WINDOWS) {
  if (pressDiff == null || !Number.isFinite(pressDiff)) return 'miss';
  if (pressDiff < -windows.early) return 'miss';
  if (pressDiff > windows.late) return 'miss';
  const a = Math.abs(pressDiff);
  if (a <= windows.perfect) return 'perfect';
  if (a <= windows.good) return 'good';
  return pressDiff < 0 ? 'early' : 'late';
}

const PERFECT_SHOTS = {
  left: [
    [6, 'SIX!', 'Slog sweep into the crowd!'],
    [4, 'FOUR!', 'Flicked fine past the keeper!'],
  ],
  straight: [
    [6, 'SIX!', 'Straight down the street!'],
    [4, 'FOUR!', 'Driven hard past the bowler!'],
  ],
  right: [
    [6, 'SIX!', 'Lofted over the covers!'],
    [4, 'FOUR!', 'Punched through the covers!'],
  ],
};

function pickWeighted(rng, table) {
  let total = 0;
  for (const [, weight] of table) total += weight;
  let r = rng() * total;
  for (const [value, weight] of table) {
    r -= weight;
    if (r < 0) return value;
  }
  return table[table.length - 1][0];
}

// Turns a timing quality and a shot direction into runs or a wicket.
export function resolveShot(quality, direction, rng = Math.random) {
  const dir = DIRECTIONS.includes(direction) ? direction : 'straight';

  if (quality === 'perfect') {
    const [runs, title, sub] = PERFECT_SHOTS[dir][rng() < 0.5 ? 0 : 1];
    return { runs, wicket: false, wicketType: null, quality: 'perfect', direction: dir, title, sub };
  }

  if (quality === 'good') {
    const runs = pickWeighted(rng, [
      [1, 35],
      [2, 32],
      [3, 16],
      [4, 17],
    ]);
    const title = runs === 1 ? 'SINGLE' : runs === 2 ? 'TWO' : runs === 3 ? 'THREE' : 'FOUR!';
    return { runs, wicket: false, wicketType: null, quality: 'good', direction: dir, title, sub: 'Good timing. Keep it going!' };
  }

  if (quality === 'early') {
    const roll = rng();
    if (roll < 0.1) {
      return { runs: 0, wicket: true, wicketType: 'caught', quality: 'early', direction: dir, title: 'CAUGHT!', sub: 'Early on it. Straight to a fielder.' };
    }
    if (roll < 0.5) {
      return { runs: 0, wicket: false, wicketType: null, quality: 'early', direction: dir, title: 'DOT BALL', sub: 'Early on it. Mistimed, no run.' };
    }
    if (roll < 0.88) {
      return { runs: 1, wicket: false, wicketType: null, quality: 'early', direction: dir, title: 'SINGLE', sub: 'Early on it, but you got a run.' };
    }
    return { runs: 2, wicket: false, wicketType: null, quality: 'early', direction: dir, title: 'TWO', sub: 'Early on it. Lucky two runs.' };
  }

  if (quality === 'late') {
    const roll = rng();
    if (roll < 0.25) {
      return { runs: 0, wicket: true, wicketType: 'bowled', quality: 'late', direction: dir, title: 'BOWLED!', sub: 'Late on it. The ball clipped the stumps.' };
    }
    if (roll < 0.78) {
      return { runs: 0, wicket: false, wicketType: null, quality: 'late', direction: dir, title: 'DOT BALL', sub: 'Late on it. The ball beat the bat.' };
    }
    return { runs: 1, wicket: false, wicketType: null, quality: 'late', direction: dir, title: 'SINGLE', sub: 'Late on it. Inside edge, one run.' };
  }

  // Miss
  const roll = rng();
  if (roll < 0.35) {
    return { runs: 0, wicket: true, wicketType: 'bowled', quality: 'miss', direction: dir, title: 'BOWLED!', sub: 'The ball crashed into the stumps.' };
  }
  return { runs: 0, wicket: false, wicketType: null, quality: 'miss', direction: dir, title: 'DOT BALL', sub: 'No run.' };
}
