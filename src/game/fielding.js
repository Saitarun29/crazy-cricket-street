// Dynamic street fielding. World coordinates in metres: x = distance from the
// batting stumps toward the bowler, z = lateral (negative = left of the keeper,
// positive = right). Fielders walk between slots when the batsman's habits change.
import { BALL } from './config.js';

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

export const FIELD_SPEED = 3.0; // metres per second, between deliveries
export const CATCH_TIME = 620; // ms from contact until the ball is in the fielder's hands
export const CATCH_HEIGHT = 1.72; // fielder hands height (arms raised) in metres
// Where the keeper takes the ball (gloves height). Kept beside BALL so the
// pass animation ends in the keeper's hands.
export const KEEPER_GLOVES_Y = 1.4;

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

// Walks every fielder toward its target slot.
export function moveFielders(fielders, dt) {
  const step = (FIELD_SPEED * Math.max(0, dt)) / 1000;
  for (const f of fielders) {
    const dx = f.tx - f.x;
    const dz = f.tz - f.z;
    const d = Math.hypot(dx, dz);
    if (d <= step) {
      f.x = f.tx;
      f.z = f.tz;
    } else {
      f.x += (dx / d) * step;
      f.z += (dz / d) * step;
    }
  }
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
