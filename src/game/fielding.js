// Dynamic street fielding. World coordinates in metres: x = distance from the
// batting stumps toward the bowler, z = lateral (negative = left of the keeper,
// positive = right). Fielders walk between slots when the batsman's habits change,
// chase a hit ball, pick it up and throw it back to the keeper.
import { BALL, WORLD, FIELD } from './config.js';

export const FIELDER_LOOKS = Object.freeze([
  { jersey: '#26a69a', skin: '#8d5524' },
  { jersey: '#ab47bc', skin: '#c68642' },
  { jersey: '#ff7043', skin: '#8d5524' },
  { jersey: '#fdd835', skin: '#b97a4a' },
]);

// Four fielders, four slots per plan. Slots stay inside the visible ground for
// all four cameras (far side, ring, and a few near-side spots).
export const FIELD_PLANS = Object.freeze({
  balanced: {
    label: 'BALANCED FIELD',
    slots: [[14.5, -6.5], [10, -8.5], [17.5, -5], [8, 4]],
  },
  deep: {
    label: 'DEEP SWEEPERS',
    slots: [[18, -8], [17, -2.5], [18, 2], [11.5, -8.5]],
  },
  ring: {
    label: 'ATTACKING RING',
    slots: [[7, -5.5], [7, 4.5], [9.5, 0.5], [5, -2.5]],
  },
  left: {
    label: 'PACKING THE LEFT',
    slots: [[11, -8], [17, -9], [13, -5.5], [7, -6.5]],
  },
  right: {
    label: 'PACKING THE RIGHT',
    slots: [[12, 5.2], [11.5, 5], [7, 4.5], [15, -2]],
  },
  'left-deep': {
    label: 'LEFT DEEP TRAP',
    slots: [[16, -9], [18, -5], [11.5, -8.5], [13, -6]],
  },
  'right-deep': {
    label: 'RIGHT DEEP TRAP',
    slots: [[12, 5.2], [11, 5], [8, 4.5], [17, -3]],
  },
});

export const FIELD_SPEED = 3.0; // metres per second walking back to the slot
export const CHASE_SPEED = 5.2; // metres per second sprinting after the ball
export const THROW_SPEED = 15; // metres per second throw back to the keeper
export const ROLL_DECEL = 5.0; // m/s^2 rolling friction on the ground
export const BOUNCE_KEEP = 0.68; // horizontal speed kept after a bounce
export const BOUNCE_VY = 2.2; // slower vertical hits settle instead of bouncing
export const CATCH_TIME = 680; // ms from contact until the ball is in the fielder's hands
export const CATCH_HEIGHT = 1.72; // fielder hands height (arms raised) in metres
export const CATCH_RUN = 2.0; // metres the fielder runs in to take a catch
export const PICKUP_REACH = 0.8; // metres: a fielder this close to a low ball collects it
export const CARRY_MS = 260; // ms the fielder holds the ball before throwing
export const KEEPER_GLOVES_Y = 1.4;
// Where a ground shot comes to rest by runs (metres from the bat). Kept well
// inside the boundary so a fielder can cut it off.
export const RUN_STOP_DIST = Object.freeze({ 0: 4.6, 1: 5.8, 2: 7.2, 3: 8.6 });

export function createFielders() {
  return FIELD_PLANS.balanced.slots.map(([x, z], i) => ({
    x,
    z,
    tx: x,
    tz: z,
    ...FIELDER_LOOKS[i],
  }));
}

// How the batsman has been playing lately. `shots` is oldest -> newest.
// side: -1 (all left) .. +1 (all right). boundary: -1 (dot balls) .. +1 (sixes).
export function shotTendency(shots, span = 8) {
  const recent = shots.slice(-span);
  let sw = 0;
  let side = 0;
  let bw = 0;
  let boundary = 0;
  recent.forEach((s, i) => {
    const w = i + 1; // recent shots count more
    const sd = s.direction === 'right' ? 1 : s.direction === 'left' ? -1 : 0;
    side += w * sd;
    sw += w;
    let b = 0;
    if (s.wicket) b = -0.6;
    else if (s.runs >= 6) b = 1.5;
    else if (s.runs >= 4) b = 1;
    else if (s.runs <= 1) b = -0.25;
    boundary += w * b;
    bw += w;
  });
  if (!sw) return { side: 0, boundary: 0, shots: 0 };
  return { side: side / sw, boundary: boundary / bw, shots: recent.length };
}

// Picks the fielding plan that best answers the batsman's habits.
export function chooseFieldPlan(t) {
  if (!t || t.shots < 2) return 'balanced';
  const s = t.side;
  const b = t.boundary;
  if (b >= 0.45 && s >= 0.3) return 'right-deep';
  if (b >= 0.45 && s <= -0.3) return 'left-deep';
  if (s >= 0.35) return 'right';
  if (s <= -0.35) return 'left';
  if (b >= 0.45) return 'deep';
  if (b <= -0.2) return 'ring';
  return 'balanced';
}

// Gives every fielder a new target slot. Uses a greedy nearest match so that
// fielders do not cross each other more than needed.
export function setFieldPlan(fielders, planId) {
  const plan = FIELD_PLANS[planId] || FIELD_PLANS.balanced;
  const free = fielders.map((_, i) => i);
  for (const [tx, tz] of plan.slots) {
    let best = 0;
    let bestD = Infinity;
    for (let k = 0; k < free.length; k++) {
      const f = fielders[free[k]];
      const d = Math.hypot(f.x - tx, f.z - tz) + Math.hypot(f.tx - tx, f.tz - tz) * 0.5;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    const idx = free.splice(best, 1)[0];
    fielders[idx].tx = tx;
    fielders[idx].tz = tz;
  }
  return plan;
}

// Runs one fielder toward (tx, tz) at `speed` m/s for `dt` ms. Returns true
// when the fielder is standing on the target.
export function runFielder(f, tx, tz, speed, dt) {
  const step = (speed * Math.max(0, dt)) / 1000;
  const dx = tx - f.x;
  const dz = tz - f.z;
  const d = Math.hypot(dx, dz);
  if (d <= step || d < 1e-9) {
    f.x = tx;
    f.z = tz;
    return true;
  }
  f.x += (dx / d) * step;
  f.z += (dz / d) * step;
  return false;
}

// Walks every fielder toward its target slot.
export function moveFielders(fielders, dt) {
  for (const f of fielders) runFielder(f, f.tx, f.tz, FIELD_SPEED, dt);
}

// --- Ground and boundary physics -----------------------------------------

export function isOut(x, z) {
  return x >= FIELD.boundaryX || Math.abs(z) >= FIELD.boundaryZ;
}

// Horizontal distance from (x, z) along unit direction (hx, hz) to the boundary.
export function boundaryDistance(x, z, hx, hz) {
  let best = Infinity;
  if (hx > 1e-6) best = Math.min(best, (FIELD.boundaryX - x) / hx);
  else if (hx < -1e-6) best = Math.min(best, (0 - x) / hx);
  if (hz > 1e-6) best = Math.min(best, (FIELD.boundaryZ - z) / hz);
  else if (hz < -1e-6) best = Math.min(best, (FIELD.boundaryZ + z) / -hz);
  return Math.max(0, best);
}

// Mirrors the ball integration in GameSession: a launch from (x0, y0, z0) at
// ground speed v0, lift vy0 and unit direction (hx, hz), using the same gravity,
// bounce and rolling friction. Returns the time (s) when the ball stops or
// crosses the boundary, its position then, and how far it got horizontally.
export function simulateRoll(x0, y0, z0, vx, vz, vy0, gravity, maxTime = 6) {
  const step = 1 / 120;
  let x = x0;
  let y = y0;
  let z = z0;
  let vy = vy0;
  let hx = vx;
  let hz = vz;
  let t = 0;
  let out = false;
  const startX = x0;
  const startZ = z0;
  while (t < maxTime) {
    if (isOut(x, z)) {
      out = true;
      break;
    }
    vy -= gravity * step;
    y += vy * step;
    x += hx * step;
    z += hz * step;
    if (y <= BALL.radius) {
      y = BALL.radius;
      if (vy < -BOUNCE_VY) {
        vy = -vy * 0.38;
        hx *= BOUNCE_KEEP;
        hz *= BOUNCE_KEEP;
      } else {
        vy = 0;
        const hs = Math.hypot(hx, hz);
        if (hs > 0) {
          const dec = Math.min(hs, ROLL_DECEL * step);
          hx -= (hx / hs) * dec;
          hz -= (hz / hs) * dec;
        }
      }
    }
    t += step;
  }
  return {
    x,
    y,
    z,
    t,
    out,
    dist: Math.hypot(x - startX, z - startZ),
  };
}

// Launch speed and lift so a ground shot of the given direction comes to rest
// (or reaches the boundary) at about `dist` metres. Bisection over a mirror
// simulation of the ball update.
export function groundShot(x0, z0, dirX, dirZ, dist, lift = 1.2, y0 = BALL.radius) {
  const len = Math.hypot(dirX, dirZ) || 1;
  const hx = dirX / len;
  const hz = dirZ / len;
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    const r = simulateRoll(x0, y0, z0, hx * mid, hz * mid, lift, WORLD.gravity);
    // A ball that crosses the boundary would have gone on past the target.
    const reached = r.out ? Infinity : r.dist;
    if (reached >= dist) hi = mid;
    else lo = mid;
  }
  const v0 = (lo + hi) / 2;
  return { vx: hx * v0, vz: hz * v0, vy: lift, v0, hx, hz };
}

// Nearest fielder to a point (x, z).
export function pickChaser(fielders, x, z, skip = -1) {
  let best = -1;
  let bestD = Infinity;
  fielders.forEach((f, i) => {
    if (i === skip) return;
    const d = Math.hypot(f.x - x, f.z - z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

// Velocity of a throw from p to target in `timeSec` seconds under gravity.
export function throwVelocity(p, target, timeSec, gravity) {
  const t = Math.max(0.1, timeSec);
  return {
    vx: (target.x - p.x) / t,
    vz: (target.z - p.z) / t,
    vy: (target.y - p.y) / t + 0.5 * gravity * t,
  };
}

// Which fielder is best placed to take a catch from a given shot direction.
export function pickCatchFielder(fielders, direction) {
  let best = 0;
  let bestScore = -Infinity;
  fielders.forEach((f, i) => {
    let score;
    if (direction === 'left') score = -f.z + f.x * 0.15;
    else if (direction === 'right') score = f.z + f.x * 0.15;
    else score = f.x - Math.abs(f.z) * 0.6;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

// Initial velocity that carries the ball from p to the catch point in `timeSec`
// seconds under the game's gravity.
export function catchVelocity(p, target, timeSec, gravity) {
  const t = Math.max(0.05, timeSec);
  return {
    vx: (target.x - p.x) / t,
    vz: (target.z - p.z) / t,
    vy: (target.y - p.y) / t + 0.5 * gravity * t,
  };
}

// Ball lift while it travels to the keeper so it ends in the raised gloves.
export function keeperLift(progress) {
  return (KEEPER_GLOVES_Y - BALL.keeperY) * progress;
}
