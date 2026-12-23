// World-coordinate batting physics. No canvas, no camera, no DOM.
// Everything here is tested independently of rendering.
import { BALL, BAT, SWING_TIMING, TIMING_WINDOWS } from './config.js';
import { evaluateTiming } from './engine.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) * (1 - t);
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// Horizontal ball speed (per unit u) on the far and near parts of the pitch.
const SLOPE_FAR = (BALL.pitchX - BALL.releaseX) / BALL.pitchU;
const SLOPE_NEAR = (BALL.contactX - BALL.pitchX) / (1 - BALL.pitchU);

export function ballXAt(u) {
  return u <= BALL.pitchU ? BALL.releaseX + SLOPE_FAR * u : BALL.contactX + SLOPE_NEAR * (u - 1);
}

// u for a given world x.
export function uForX(x) {
  if (x >= BALL.pitchX) return (x - BALL.releaseX) / SLOPE_FAR;
  return 1 + (x - BALL.contactX) / SLOPE_NEAR;
}

// Ball world position. u = 0 release, u = 0.62 pitch, u = 1 contact plane,
// u > 1 continues past the batsman toward the keeper.
export function ballWorldAt(u) {
  const uu = Math.max(0, u);
  const x = ballXAt(uu);
  let y;
  let z;
  if (uu <= BALL.pitchU) {
    const k = clamp(uu / BALL.pitchU, 0, 1);
    y = lerp(BALL.releaseY, BALL.pitchY, k * k);
    z = lerp(BALL.releaseZ, BALL.pitchZ, k);
  } else if (uu <= 1) {
    const k = (uu - BALL.pitchU) / (1 - BALL.pitchU);
    y = lerp(BALL.pitchY, BALL.contactY, Math.pow(k, 0.85));
    z = lerp(BALL.pitchZ, BALL.contactZ, k);
  } else {
    const k = clamp((uu - 1) / (BALL.keeperU - 1), 0, 1);
    y = lerp(BALL.contactY, BALL.keeperY, k);
    z = lerp(BALL.contactZ, BALL.keeperZ, k);
  }
  return { x, y, z };
}

export function ballWorldAtTime(t, travelTime) {
  return ballWorldAt(t / travelTime);
}

// Times when the ball is inside the bat's reach along the pitch: x in [hitBack, hitFront].
export function hitZoneTimes(travelTime) {
  return {
    tIn: uForX(BALL.hitFront) * travelTime,
    tOut: uForX(BALL.hitBack) * travelTime,
  };
}

export const BAT_PIVOT = Object.freeze({ x: BAT.pivotX, y: BAT.pivotY, z: BAT.pivotZ });

const vnorm = (v) => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};

export function nlerp(a, b, t) {
  const k = clamp(t, 0, 1);
  return vnorm({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k) });
}

const toObj = (a) => ({ x: a[0], y: a[1], z: a[2] });
export const REST_DIR = Object.freeze(toObj(BAT.restDir));
export const BACK_DIR = Object.freeze(toObj(BAT.backDir));
export const AIR_THROUGH_DIR = Object.freeze(vnorm({ x: 0.86, y: -0.5, z: 0.06 }));

export function rotateUp(dir, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return vnorm({ x: dir.x * c - dir.y * s, y: dir.x * s + dir.y * c, z: 0.25 });
}

// Blade segment [a, b] in world space for a bat at `pivot` pointing along `dir`.
export function bladeSegment(pivot, dir, minR = BAT.minR, maxR = BAT.maxR) {
  return {
    a: { x: pivot.x + dir.x * minR, y: pivot.y + dir.y * minR, z: pivot.z + dir.z * minR },
    b: { x: pivot.x + dir.x * maxR, y: pivot.y + dir.y * maxR, z: pivot.z + dir.z * maxR },
  };
}

// Distance from point p to segment [a, b] in 3D.
export function pointSegmentDistance(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const apz = p.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz || 1e-9;
  const t = clamp((apx * abx + apy * aby + apz * abz) / len2, 0, 1);
  const cx = a.x + abx * t - p.x;
  const cy = a.y + aby * t - p.y;
  const cz = a.z + abz * t - p.z;
  return Math.hypot(cx, cy, cz);
}

// Collision test: does the bat capsule touch the ball circle?
// The bat is a capsule from pivot+minR to pivot+maxR with radius halfWidth.
export function bladeTouchesBall(dir, ball, clearance = BALL.radius + BAT.halfWidth, pivot = BAT_PIVOT) {
  const seg = bladeSegment(pivot, dir);
  return pointSegmentDistance(ball, seg.a, seg.b) <= clearance;
}

// Makes the contact event for a swing that reaches the ball.
function makeContact(tContact, travelTime, timing, pressDiff) {
  const ball = ballWorldAtTime(tContact, travelTime);
  const v = { x: ball.x - BAT_PIVOT.x, y: ball.y - BAT_PIVOT.y, z: ball.z - BAT_PIVOT.z };
  const dist = Math.hypot(v.x, v.y, v.z);
  const dir = vnorm(v);
  const clearance = BALL.radius + BAT.halfWidth;
  if (dist > BAT.maxR + clearance || dist < BAT.minR - clearance) return null;
  const seg = bladeSegment(BAT_PIVOT, dir);
  // The blade must physically overlap the ball. If the ball is just outside the
  // blade ends, slide the contact to the closest point on the blade.
  let point = { ...ball };
  if (pointSegmentDistance(ball, seg.a, seg.b) > clearance) return null;
  if (dist > BAT.maxR) {
    const k = BAT.maxR / dist;
    point = { x: BAT_PIVOT.x + v.x * k, y: BAT_PIVOT.y + v.y * k, z: BAT_PIVOT.z + v.z * k };
  } else if (dist < BAT.minR) {
    const k = BAT.minR / dist;
    point = { x: BAT_PIVOT.x + v.x * k, y: BAT_PIVOT.y + v.y * k, z: BAT_PIVOT.z + v.z * k };
  }
  const contact = {
    t: tContact,
    u: tContact / travelTime,
    position: point,
    ball,
    dir,
    r: dist,
    timing,
    pressDiff,
    clearance,
    // Distance between the ball centre and the blade when contact is made.
    separation: pointSegmentDistance(ball, seg.a, seg.b),
  };
  if (!bladeTouchesBall(dir, ball)) return null;
  return contact;
}

// Resolves a swing press at tSwing (ms after release) against the delivery.
// Returns { timing, reason, pressDiff, idealSwingTime, contact }.
// timing: 'perfect' | 'good' | 'early' | 'late' | 'miss'
// reason: timing value, or 'none' (no swing), 'tooEarly' (air swing), 'tooLate' (beaten).
// contact: world-space contact event, or null when bat and ball did not touch.
export function resolveSwing({ tSwing, travelTime, windows = TIMING_WINDOWS }) {
  const idealSwingTime = travelTime - SWING_TIMING.leadMs;
  if (tSwing == null || !Number.isFinite(tSwing)) {
    return { timing: 'miss', reason: 'none', pressDiff: null, idealSwingTime, contact: null };
  }
  const pressDiff = tSwing - idealSwingTime;
  let timing = evaluateTiming(pressDiff, windows);
  let reason = timing;
  if (timing === 'miss') reason = pressDiff < -windows.early ? 'tooEarly' : 'tooLate';
  let contact = null;

  if (timing !== 'miss') {
    const zone = hitZoneTimes(travelTime);
    const tContact = clamp(tSwing + SWING_TIMING.leadMs, zone.tIn, zone.tOut);
    const canReach = tContact >= tSwing + SWING_TIMING.minSwingMs;
    if (canReach) contact = makeContact(tContact, travelTime, timing, pressDiff);
    if (!contact) {
      if (timing === 'perfect' || timing === 'good') {
        // The bat arrived after the ball had already passed the hitting zone.
        timing = 'late';
        reason = 'late';
      } else if (timing === 'early') {
        timing = 'miss';
        reason = 'tooEarly';
      } else {
        // 'late': beaten, no contact
        reason = 'late';
      }
    }
  }
  return { timing, reason, pressDiff, idealSwingTime, contact };
}

// Blade direction (unit vector, world space) at `age` ms after the swing started.
export function batDirAt(swingInfo, age) {
  if (!swingInfo) return REST_DIR;
  const { backliftMs, downMs, followMs } = SWING_TIMING;
  if (swingInfo.contact) {
    const tC = swingInfo.contact.t - swingInfo.startPhaseTime;
    const cDir = swingInfo.contact.dir;
    const follow = rotateUp(cDir, BAT.followAngle);
    let bl = backliftMs;
    let dn = downMs;
    if (tC < bl + dn) {
      bl = Math.max(0, tC * 0.35);
      dn = Math.max(1, tC - bl);
    }
    if (age <= 0) return REST_DIR;
    if (age < bl) return nlerp(REST_DIR, BACK_DIR, easeInOut(age / bl));
    if (age < tC - dn) return BACK_DIR;
    if (age < tC) {
      const p = (age - (tC - dn)) / dn;
      return nlerp(BACK_DIR, cDir, p * p);
    }
    if (age < tC + followMs) return nlerp(cDir, follow, easeOut((age - tC) / followMs));
    return follow;
  }
  // Air swing: full swing through the hitting zone, no contact.
  const bl = backliftMs;
  const tC = bl + downMs;
  const follow = rotateUp(AIR_THROUGH_DIR, BAT.followAngle);
  if (age <= 0) return REST_DIR;
  if (age < bl) return nlerp(REST_DIR, BACK_DIR, easeInOut(age / bl));
  if (age < tC) {
    const p = (age - bl) / downMs;
    return nlerp(BACK_DIR, AIR_THROUGH_DIR, p * p);
  }
  if (age < tC + followMs) return nlerp(AIR_THROUGH_DIR, follow, easeOut((age - tC) / followMs));
  return follow;
}
