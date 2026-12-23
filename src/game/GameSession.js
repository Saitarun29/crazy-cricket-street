// Runs one 30-ball match on world-coordinate physics.
// The camera only affects drawing; it never changes these calculations.
import { MATCH, DIRECTIONS, travelTimeForBall, resolveShot } from './engine.js';
import { BALL, WORLD, DEBUG_TOOLS, KEEPER } from './config.js';
import { ballWorldAt, resolveSwing, hitZoneTimes } from './physics.js';
import { DEFAULT_CAMERA, CAMERA_MODES } from './camera.js';
import {
  FIELD_PLANS,
  FIELD_SPEED,
  CHASE_SPEED,
  PICKUP_REACH,
  CARRY_MS,
  CATCH_TIME,
  CATCH_HEIGHT,
  CATCH_RUN,
  RUN_STOP_DIST,
  THROW_SPEED,
  ROLL_DECEL,
  BOUNCE_KEEP,
  BOUNCE_VY,
  KEEPER_GLOVES_Y,
  createFielders,
  shotTendency,
  chooseFieldPlan,
  setFieldPlan,
  moveFielders,
  pickCatchFielder,
  pickChaser,
  runFielder,
  catchVelocity,
  throwVelocity,
  keeperLift,
  boundaryDistance,
  groundShot,
  isOut,
} from './fielding.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - (1 - t) * (1 - t);
// u where the ball reaches the keeper's gloves.
const KEEPER_TAKE_U = 1.2;

// Horizontal direction of each shot (x = down the street, z = lateral).
const SHOT_DIR = Object.freeze({
  left: [0.25, -0.97],
  right: [0.3, 0.95],
  straight: [0.93, 0.36],
});

function shotDir(direction) {
  const d = SHOT_DIR[direction] || SHOT_DIR.straight;
  const l = Math.hypot(d[0], d[1]) || 1;
  return [d[0] / l, d[1] / l];
}

// Shot feel and fielding timings.
const SIX_LIFT = 12; // m/s launch lift for a six
const SIX_MARGIN = 2.5; // metres a six lands beyond the boundary
const FOUR_LIFT = 4.5; // m/s launch lift for a four (one bounce, then roll)
const FOUR_MARGIN = 1.6; // metres past the line a four would stop
const BOUNDARY_STANDOFF = 0.8; // fielder stops this far inside the rope
const BOUNDARY_SIDE = 1.5; // and this far beside the ball path
const BOUNDARY_SETTLE_MS = 420; // ms from boundary to result
const HELD_CATCH_MS = 380; // ms the fielder holds a catch before the result
const THROWN_HOLD_MS = 320; // ms the keeper holds a throw before the result
const SHOT_TIMEOUT_MS = 4200; // safety end for any shot
const CARRY_HAND_Y = 1.05; // ball height in the fielding hands
const PICKUP_HEIGHT = 1.3; // ball must be lower than this to collect it

function makeBall() {
  return { mode: 'hidden', x: BALL.releaseX, y: BALL.releaseY, z: BALL.releaseZ, vx: 0, vy: 0, vz: 0, u: 0, hidden: true, trail: [] };
}

export default class GameSession {
  constructor({ best = 0, onHud = () => {}, onEnd = () => {}, rng = Math.random, camera = DEFAULT_CAMERA } = {}) {
    this.best = best;
    this.onHud = onHud;
    this.onEnd = onEnd;
    this.rng = rng;

    this.runs = 0;
    this.wickets = 0;
    this.ballsFaced = 0;
    this.fours = 0;
    this.sixes = 0;
    this.history = [];
    this.clock = 0;
    this.done = false;

    this.readyDuration = 700;
    this.runupDuration = 560;

    this.ballIndex = 0;
    this.direction = 'straight';
    this.phase = 'ready';
    this.phaseTime = 0;
    this.travelTime = travelTimeForBall(0);

    this.camera = CAMERA_MODES.includes(camera) ? camera : DEFAULT_CAMERA;
    this.pendingCamera = null;
    this.debug = false;

    this.swingInfo = null;
    this.contact = null;
    this.outcome = null;
    this.missU = 0;
    this.stumpsHitAt = null;
    this.shotAge = 0;
    this.shotDuration = 1;
    this.resultDuration = 1;
    this.ball = makeBall();

    // Dynamic fielding: four fielders walk between slots as the batsman's
    // shot habits change.
    this.fielders = createFielders();
    this.fieldPlan = 'balanced';
    this.fieldLabel = FIELD_PLANS.balanced.label;
    this.fieldChanged = false;
    this.shotLog = [];
    this.catchFielder = -1;
    this.resetFieldState();

    this.feedback = null;
    this.feedbackId = 0;
    this.hint = null;
    this.hintId = 0;

    this.emit();
  }

  snapshot() {
    return {
      runs: this.runs,
      wickets: this.wickets,
      ballsFaced: this.ballsFaced,
      ballsLeft: Math.max(0, MATCH.maxBalls - this.ballsFaced),
      ballNumber: Math.min(this.ballIndex + 1, MATCH.maxBalls),
      history: this.history.slice(),
      feedback: this.feedback,
      hint: this.hint,
      direction: this.direction,
      phase: this.phase,
      camera: this.camera,
      pendingCamera: this.pendingCamera,
      debug: this.debug,
      fieldPlan: this.fieldPlan,
      fieldLabel: this.fieldLabel,
    };
  }

  emit() {
    this.onHud(this.snapshot());
  }

  enter(phase) {
    this.phase = phase;
    this.phaseTime = 0;
  }

  // Player picks a shot direction for the current ball. No direction = straight.
  setDirection(dir) {
    if (this.done || !DIRECTIONS.includes(dir)) return;
    if (this.phase === 'shot' || this.phase === 'result' || this.phase === 'over') return;
    if (this.phase === 'delivery' && this.swingInfo) return;
    if (this.direction !== dir) {
      this.direction = dir;
      this.emit();
    }
  }

  // Camera changes apply between deliveries so the match state is never disturbed.
  setCamera(mode) {
    if (!CAMERA_MODES.includes(mode)) return;
    if (this.phase === 'ready' || this.phase === 'over') {
      this.camera = mode;
      this.pendingCamera = null;
    } else if (this.camera === mode) {
      this.pendingCamera = null;
    } else {
      this.pendingCamera = mode;
    }
    this.emit();
  }

  toggleDebug() {
    if (!DEBUG_TOOLS) return;
    this.debug = !this.debug;
    this.emit();
  }

  // Player swings the bat. Returns 'swung', 'tooEarly' (ball not released yet) or 'ignored'.
  swing() {
    if (this.done) return 'ignored';
    if (this.phase === 'delivery' && !this.swingInfo) {
      const tSwing = this.phaseTime;
      const info = resolveSwing({ tSwing, travelTime: this.travelTime });
      info.startClock = this.clock;
      info.startPhaseTime = tSwing;
      info.direction = this.direction;
      info.airSwing = !info.contact;
      this.swingInfo = info;
      // Beaten by the ball: the bat cannot reach it any more, so this ball is done.
      if (!info.contact && info.timing === 'late') this.finishBall('late', info);
      else if (!info.contact && info.timing === 'miss' && info.reason === 'tooLate') this.finishBall('miss', info);
      return 'swung';
    }
    if (this.phase === 'ready' || this.phase === 'runup') {
      this.hintId += 1;
      this.hint = { id: this.hintId, text: 'Wait for the ball!' };
      this.emit();
      return 'tooEarly';
    }
    return 'ignored';
  }

  // Clears the fielding state of a shot between deliveries.
  resetFieldState() {
    this.fieldChaser = -1;
    this.fieldChaseTarget = null;
    this.fieldCatch = null;
    this.catchFrom = null;
    this.carryAt = null;
    this.throwAt = null;
    this.throwDur = 0;
    this.throwFrom = null;
    this.keeperHasBall = false;
    this.boundaryAt = null;
    this.shotDoneAt = null;
  }

  // Gives the hit ball its launch velocity and sends a fielder after it.
  startFlight(outcome, contact) {
    const b = this.ball;
    b.hidden = false;
    b.x = contact.position.x;
    b.y = Math.max(contact.position.y, BALL.radius);
    b.z = contact.position.z;
    b.u = contact.u;
    b.trail.length = 0;
    this.shotDuration = SHOT_TIMEOUT_MS;

    if (outcome.wicketType === 'caught' && this.catchFielder >= 0) {
      // Caught: a skier toward the catching fielder. He runs in CATCH_RUN
      // metres and takes it overhead at the catch height.
      const f = this.fielders[this.catchFielder];
      const dx = b.x - f.x;
      const dz = b.z - f.z;
      const d = Math.hypot(dx, dz) || 1;
      const cp = { x: f.x + (dx / d) * CATCH_RUN, y: CATCH_HEIGHT, z: f.z + (dz / d) * CATCH_RUN };
      const v = catchVelocity({ x: b.x, y: b.y, z: b.z }, cp, CATCH_TIME / 1000, WORLD.gravity);
      b.mode = 'catch';
      b.vx = v.vx;
      b.vy = v.vy;
      b.vz = v.vz;
      this.catchFrom = { x: b.x, y: b.y, z: b.z };
      this.fieldCatch = { x: cp.x, y: cp.y, z: cp.z, at: CATCH_TIME, fielder: this.catchFielder };
      this.fieldChaser = this.catchFielder;
      this.pushTrail();
      return;
    }

    b.mode = 'flight';
    const [hx, hz] = shotDir(outcome.direction);
    const sx = b.x;
    const sz = b.z;
    const sB = boundaryDistance(sx, sz, hx, hz);
    const runs = outcome.runs;

    if (runs >= 6) {
      // Six: lofted clean over the boundary.
      const tAir = (2 * SIX_LIFT) / WORLD.gravity;
      const v0 = (sB + SIX_MARGIN) / tAir;
      b.vx = hx * v0;
      b.vy = SIX_LIFT;
      b.vz = hz * v0;
    } else if (runs === 4) {
      // Four: a low, hard hit that bounces once and rolls over the rope.
      const shot = groundShot(sx, sz, hx, hz, sB + FOUR_MARGIN, FOUR_LIFT, b.y);
      b.vx = shot.vx;
      b.vy = shot.vy;
      b.vz = shot.vz;
    } else {
      // 0-3 runs: a ground shot. The ball rolls to a stop well inside the line.
      const stop = RUN_STOP_DIST[runs] || RUN_STOP_DIST[0];
      const lift = 1.2 + runs * 0.4;
      const shot = groundShot(sx, sz, hx, hz, stop, lift, b.y);
      b.vx = shot.vx;
      b.vy = shot.vy;
      b.vz = shot.vz;
    }

    if (runs >= 4) {
      // A fielder races to the rope, beside the path of the ball, and watches it go.
      const tx = sx + hx * (sB - BOUNDARY_STANDOFF) - hz * BOUNDARY_SIDE;
      const tz = sz + hz * (sB - BOUNDARY_STANDOFF) + hx * BOUNDARY_SIDE;
      this.fieldChaser = pickChaser(this.fielders, tx, tz);
      this.fieldChaseTarget = { x: tx, z: tz };
    } else {
      // The nearest fielder to where the ball will stop chases it.
      this.fieldChaser = pickChaser(this.fielders, sx + hx * (RUN_STOP_DIST[runs] || RUN_STOP_DIST[0]), sz + hz * (RUN_STOP_DIST[runs] || RUN_STOP_DIST[0]));
    }
    this.pushTrail();
  }

  pushTrail() {
    const b = this.ball;
    b.trail.push({ x: b.x, y: b.y, z: b.z });
    if (b.trail.length > 10) b.trail.shift();
  }

  // Resolves the delivery. This is the only place where runs or wickets change.
  finishBall(timing, swingInfo) {
    if (this.phase !== 'delivery') return;
    const contact = swingInfo && swingInfo.contact ? swingInfo.contact : null;
    const quality = timing;
    const direction = swingInfo && swingInfo.direction ? swingInfo.direction : this.direction;

    const outcome = resolveShot(quality, direction, this.rng);
    this.outcome = outcome;
    this.contact = contact;
    this.catchFielder = -1;
    this.resetFieldState();

    // Dynamic fielding: learn from this shot and move the field if needed.
    this.shotLog.push({ direction, runs: outcome.runs, wicket: !!outcome.wicket });
    const planId = chooseFieldPlan(shotTendency(this.shotLog));
    if (planId !== this.fieldPlan) {
      this.fieldPlan = planId;
      this.fieldLabel = setFieldPlan(this.fielders, planId).label;
      this.fieldChanged = true;
    }
    if (contact && outcome.wicketType === 'caught') {
      this.catchFielder = pickCatchFielder(this.fielders, direction);
    }

    this.ballsFaced += 1;
    this.runs += outcome.runs;
    if (outcome.wicket) this.wickets += 1;
    if (outcome.runs === 4) this.fours += 1;
    if (outcome.runs === 6) this.sixes += 1;
    this.history.push(outcome.wicket ? 'W' : String(outcome.runs));

    this.stumpsHitAt = null;
    if (contact) {
      this.startFlight(outcome, contact);
    } else {
      this.missU = clamp(this.phaseTime / this.travelTime, 0, 1.3);
      const b = this.ball;
      const p = ballWorldAt(this.missU);
      b.mode = 'pass';
      b.hidden = false;
      b.x = p.x;
      b.y = p.y;
      b.z = p.z;
      b.u = this.missU;
      b.trail.length = 0;
      this.pushTrail();
      this.shotDuration = 650;
    }
    this.shotAge = 0;
    this.resultDuration = outcome.wicket ? 1200 : 950;
    this.enter('shot');

    let sub = outcome.sub;
    if (!contact && outcome.quality === 'miss' && !outcome.wicket) {
      if (!swingInfo) sub = 'No shot offered.';
      else if (swingInfo.reason === 'tooEarly') sub = 'Swung too early and missed.';
      else sub = 'Too late! The ball beat the bat.';
    }
    if (!contact && outcome.quality === 'late' && !outcome.wicket) sub = 'Late on it. The ball beat the bat.';

    this.feedback = {
      ...outcome,
      sub,
      id: (this.feedbackId += 1),
      timing,
      reason: swingInfo ? swingInfo.reason : 'none',
      pressDiff: swingInfo ? swingInfo.pressDiff : null,
      hasContact: !!contact,
    };
    this.hint = null;
    this.emit();
  }

  updateDelivery() {
    const sw = this.swingInfo;
    if (sw && sw.contact && this.phaseTime >= sw.contact.t) {
      this.finishBall(sw.timing, sw);
      return;
    }
    if (sw && sw.contact) return; // bat is swinging and will meet the ball
    // The ball is dead once it reaches the keeper line. This leaves time for a
    // late swing (which is classified as LATE) after the bat has been beaten.
    const zone = hitZoneTimes(this.travelTime);
    const missTime = Math.max(zone.tOut + 30, BALL.keeperU * this.travelTime - 10);
    if (this.phaseTime >= missTime) {
      // No contact: no shot offered or a very early air swing.
      this.finishBall('miss', sw);
    }
  }

  updateBall(dt) {
    const b = this.ball;
    if (this.phase === 'delivery') {
      const u = Math.min(this.phaseTime / this.travelTime, 1.3);
      const p = ballWorldAt(u);
      b.mode = 'delivery';
      b.hidden = false;
      b.x = p.x;
      b.y = p.y;
      b.z = p.z;
      b.u = u;
      this.pushTrail();
      return;
    }
    if (this.phase !== 'shot' && this.phase !== 'result') {
      b.hidden = true;
      b.trail.length = 0;
      return;
    }
    if (b.hidden) return;

    if (b.mode === 'flight') {
      // Real bounce and roll: gravity, a damped bounce on hard contact and
      // rolling friction on the ground.
      const s = Math.min(dt, 40) / 1000;
      b.vy -= WORLD.gravity * s;
      b.x += b.vx * s;
      b.y += b.vy * s;
      b.z += b.vz * s;
      const R = BALL.radius;
      if (b.y <= R) {
        b.y = R;
        if (b.vy < -BOUNCE_VY) {
          b.vy = -b.vy * 0.38;
          b.vx *= BOUNCE_KEEP;
          b.vz *= BOUNCE_KEEP;
        } else {
          b.vy = 0;
          const hs = Math.hypot(b.vx, b.vz);
          if (hs > 0) {
            const dec = Math.min(hs, ROLL_DECEL * s);
            b.vx -= (b.vx / hs) * dec;
            b.vz -= (b.vz / hs) * dec;
          }
        }
      }
      // The chalk line: once the ball reaches it, the boundary is signalled.
      if (this.boundaryAt == null && isOut(b.x, b.z)) {
        this.boundaryAt = this.shotAge;
        this.shotDoneAt = this.shotAge + BOUNDARY_SETTLE_MS;
      }
      if (this.boundaryAt != null && this.shotAge >= this.shotDoneAt) {
        b.hidden = true;
        b.trail.length = 0;
        return;
      }
      this.pushTrail();
      return;
    }

    if (b.mode === 'catch') {
      // Skier for a catch: an exact arc to the catch point in CATCH_TIME.
      const fc = this.fieldCatch;
      if (!fc || !this.catchFrom) return;
      const t = Math.min(this.shotAge, fc.at) / 1000;
      b.x = this.catchFrom.x + b.vx * t;
      b.y = this.catchFrom.y + b.vy * t - 0.5 * WORLD.gravity * t * t;
      b.z = this.catchFrom.z + b.vz * t;
      if (this.shotAge >= fc.at) {
        b.x = fc.x;
        b.y = fc.y;
        b.z = fc.z;
        b.vx = 0;
        b.vy = 0;
        b.vz = 0;
        b.mode = 'held';
        this.shotDoneAt = this.shotAge + HELD_CATCH_MS;
      }
      this.pushTrail();
      return;
    }

    if (b.mode === 'carry') {
      // Held by the chaser for a moment before the throw.
      const f = this.fielders[this.fieldChaser];
      if (f) {
        b.x = f.x;
        b.y = CARRY_HAND_Y;
        b.z = f.z;
      }
      b.vx = 0;
      b.vy = 0;
      b.vz = 0;
      if (this.carryAt != null && this.shotAge - this.carryAt >= CARRY_MS) this.startThrow();
      return;
    }

    if (b.mode === 'throw') {
      // Throw back to the keeper's gloves.
      const t = (this.shotAge - this.throwAt) / 1000;
      if (t >= this.throwDur) {
        this.takeByKeeper();
        return;
      }
      b.x = this.throwFrom.x + b.vx * t;
      b.y = Math.max(BALL.radius, this.throwFrom.y + b.vy * t - 0.5 * WORLD.gravity * t * t);
      b.z = this.throwFrom.z + b.vz * t;
      this.pushTrail();
      return;
    }

    if (b.mode === 'held') return;

    if (b.mode === 'pass') {
      // Bowled: the ball has crashed into the stumps and stays there.
      if (this.outcome && this.outcome.wicketType === 'bowled' && this.stumpsHitAt != null) return;
      const k = clamp(this.shotAge / this.shotDuration, 0, 1);
      const reach = easeOut(k);
      const startU = Math.min(this.missU, KEEPER_TAKE_U);
      const u = startU + (KEEPER_TAKE_U - startU) * reach;
      const p = ballWorldAt(u);
      b.x = p.x;
      b.y = p.y + keeperLift(reach);
      b.z = p.z;
      b.u = u;
      this.pushTrail();
      if (this.outcome && this.outcome.wicketType === 'bowled' && this.stumpsHitAt == null && p.x <= 0.04) {
        this.stumpsHitAt = this.shotAge;
      }
      // Taken by the keeper: the ball sits in his gloves.
      if (k >= 1) {
        b.x = KEEPER.x;
        b.y = KEEPER_GLOVES_Y;
        b.z = KEEPER.z;
        b.u = KEEPER_TAKE_U;
        if (!(this.outcome && this.outcome.wicketType === 'bowled')) this.keeperHasBall = true;
      }
    }
  }

  // A fielder collects the rolling ball.
  collectBall() {
    const b = this.ball;
    const f = this.fielders[this.fieldChaser];
    if (!f) return;
    b.mode = 'carry';
    b.x = f.x;
    b.y = CARRY_HAND_Y;
    b.z = f.z;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    b.trail.length = 0;
    this.carryAt = this.shotAge;
  }

  // The chaser throws the ball back to the keeper's gloves.
  startThrow() {
    const b = this.ball;
    const f = this.fielders[this.fieldChaser];
    if (!f) {
      this.shotDoneAt = this.shotAge + 200;
      return;
    }
    const from = { x: f.x, y: CARRY_HAND_Y, z: f.z };
    const to = { x: KEEPER.x, y: KEEPER_GLOVES_Y, z: KEEPER.z };
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    const dur = clamp(dist / THROW_SPEED, 0.42, 1.05);
    const v = throwVelocity(from, to, dur, WORLD.gravity);
    b.mode = 'throw';
    b.x = from.x;
    b.y = from.y;
    b.z = from.z;
    b.vx = v.vx;
    b.vy = v.vy;
    b.vz = v.vz;
    b.trail.length = 0;
    this.throwFrom = from;
    this.throwAt = this.shotAge;
    this.throwDur = dur;
    this.pushTrail();
  }

  // The keeper takes the throw in his gloves.
  takeByKeeper() {
    const b = this.ball;
    b.x = KEEPER.x;
    b.y = KEEPER_GLOVES_Y;
    b.z = KEEPER.z;
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    b.mode = 'held';
    b.trail.length = 0;
    this.keeperHasBall = true;
    if (this.shotDoneAt == null) this.shotDoneAt = this.shotAge + THROWN_HOLD_MS;
  }

  // Fielding movement while a shot is in play.
  updateFielding(dt) {
    if (this.fieldChaser < 0) return;
    const f = this.fielders[this.fieldChaser];
    if (!f) return;
    const b = this.ball;
    if (this.phase === 'result') {
      // Jog back to the slot once the ball is with the keeper.
      if (this.keeperHasBall) runFielder(f, f.tx, f.tz, FIELD_SPEED, dt);
      return;
    }
    if (this.fieldCatch && this.fieldCatch.fielder === this.fieldChaser) {
      // Running in under the skier.
      if (this.shotAge < this.fieldCatch.at) runFielder(f, this.fieldCatch.x, this.fieldCatch.z, CHASE_SPEED, dt);
      return;
    }
    if (this.fieldChaseTarget) {
      // Boundary shot: race to the rope beside the path of the ball.
      runFielder(f, this.fieldChaseTarget.x, this.fieldChaseTarget.z, CHASE_SPEED, dt);
      return;
    }
    if (b.mode !== 'flight') return;
    // Sprint to the ball and collect it once it is low enough.
    runFielder(f, b.x, b.z, CHASE_SPEED, dt);
    const canCollect = this.outcome && !this.outcome.wicket && this.outcome.runs < 4;
    if (canCollect && b.y <= PICKUP_HEIGHT && Math.hypot(f.x - b.x, f.z - b.z) <= PICKUP_REACH) {
      this.collectBall();
    }
  }

  update(dt) {
    if (this.done) return;
    this.clock += dt;
    this.phaseTime += dt;
    if (this.outcome) this.shotAge += dt;

    // Fielders walk back to their slots while the next ball is on its way.
    if (this.phase === 'ready' || this.phase === 'runup' || this.phase === 'delivery') moveFielders(this.fielders, dt);

    switch (this.phase) {
      case 'ready':
        if (this.phaseTime >= this.readyDuration) this.enter('runup');
        break;
      case 'runup':
        if (this.phaseTime >= this.runupDuration) {
          this.travelTime = travelTimeForBall(this.ballIndex);
          this.enter('delivery');
          if (this.hint) {
            this.hint = null;
            this.emit();
          }
        }
        break;
      case 'delivery':
        this.updateDelivery();
        break;
      case 'shot': {
        // Contact shots end when the fielding is done (shotDoneAt); a pass
        // to the keeper ends on shotDuration. shotAge > timeout is a safety net.
        const settled =
          this.shotDoneAt != null ? this.shotAge >= this.shotDoneAt : this.phaseTime >= this.shotDuration;
        if (settled || this.shotAge > SHOT_TIMEOUT_MS) this.enter('result');
        break;
      }
      case 'result':
        if (this.phaseTime >= this.resultDuration) {
          if (this.ballsFaced >= MATCH.maxBalls || this.wickets >= MATCH.maxWickets) this.finishMatch();
          else this.nextBall();
        }
        break;
      default:
        break;
    }
    if (this.phase === 'shot' || this.phase === 'result') this.updateFielding(dt);
    this.updateBall(dt);
  }

  nextBall() {
    if (this.pendingCamera) {
      this.camera = this.pendingCamera;
      this.pendingCamera = null;
    }
    this.ballIndex = this.ballsFaced;
    this.direction = 'straight';
    this.outcome = null;
    this.contact = null;
    this.catchFielder = -1;
    this.resetFieldState();
    this.swingInfo = null;
    this.feedback = null;
    this.hint = null;
    if (this.fieldChanged) {
      this.fieldChanged = false;
      this.hint = { id: (this.hintId += 1), text: `Field changes: ${this.fieldLabel}` };
    }
    this.shotAge = 0;
    this.stumpsHitAt = null;
    this.missU = 0;
    this.ball = makeBall();
    this.enter('ready');
    this.emit();
  }

  finishMatch() {
    this.done = true;
    this.phase = 'over';
    this.phaseTime = 0;
    this.feedback = null;
    this.ball.hidden = true;
    this.emit();
    this.onEnd({
      runs: this.runs,
      wickets: this.wickets,
      ballsFaced: this.ballsFaced,
      fours: this.fours,
      sixes: this.sixes,
      history: this.history.slice(),
      allOut: this.wickets >= MATCH.maxWickets,
      best: this.best,
    });
  }
}
