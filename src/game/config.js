// Shared game configuration. All distances are in metres, times in milliseconds.
// World axes: x runs along the pitch from the batting stumps (0) toward the bowler (20.12).
// y is height above the ground. z is lateral (0 = middle stump line).

export const MATCH = Object.freeze({ maxBalls: 30, maxWickets: 3 });

export const DIRECTIONS = Object.freeze(['left', 'straight', 'right']);

// Configurable timing window. pressDiff = pressTime - idealPressTime.
// Negative = player pressed before the ideal moment. Change these to tune difficulty.
export const TIMING_WINDOWS = Object.freeze({
  perfect: 45, // |pressDiff| <= 45  -> PERFECT HIT
  good: 120, // |pressDiff| <= 120 -> GOOD HIT (or LATE when the ball is already past)
  early: 380, // -380 <= pressDiff < -120 -> EARLY
  late: 300, // 120 < pressDiff <= 300 -> LATE (no contact, ball beat the bat)
});

// Bat swing timing. The blade reaches the ball `leadMs` after the press.
export const SWING_TIMING = Object.freeze({
  leadMs: 45,
  minSwingMs: 20,
  backliftMs: 30,
  downMs: 35,
  followMs: 150,
});

export const WORLD = Object.freeze({
  stumpsX: 0,
  pitchEndX: 20.12,
  pitchHalfWidth: 1.55,
  gravity: 20, // arcade gravity for hit balls
});

export const BALL = Object.freeze({
  radius: 0.09,
  releaseX: 19.6,
  releaseY: 2.05,
  releaseZ: 0.25,
  pitchX: 7.2,
  pitchY: 0.09,
  pitchZ: 0.1,
  contactX: 0.9,
  contactY: 0.85,
  contactZ: 0.0,
  keeperX: -1.7,
  keeperY: 1.0,
  keeperZ: 0.0,
  pitchU: 0.62, // u = 0 release, u = 1 contact plane
  keeperU: 1.1568,
  hitFront: 1.15, // ball can be struck while its centre x is in [hitBack, hitFront]
  hitBack: 0.42,
});

export const BAT = Object.freeze({
  pivotX: 0.35,
  pivotY: 1.0,
  pivotZ: 0.0,
  minR: 0.1, // collision reach starts at the hands
  maxR: 0.85, // full bat length
  halfWidth: 0.065,
  restDir: [0.3, -0.95, 0.08],
  backDir: [-0.5, 0.86, -0.05],
  followAngle: 1.15, // radians added to the contact direction for the follow-through
});

// The keeper stands behind the stumps and takes the ball in his gloves.
export const KEEPER = Object.freeze({
  x: -2.35,
  z: 0.1,
  height: 1.4,
});

// Ground boundary (gully cricket chalk line). A hit ball is a boundary once
// its centre reaches x >= boundaryX (far end of the street) or |z| >= boundaryZ
// (the side lines).
export const FIELD = Object.freeze({
  boundaryX: 20.5,
  boundaryZ: 10.5,
});

// Debug overlay (collision circles, bat region, contact point, timing bar).
// Set DEBUG_TOOLS to false to remove the debug button and overlay from production.
export const DEBUG_TOOLS = true;
