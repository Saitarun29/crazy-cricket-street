// Runs one 30-ball match on world-coordinate physics.
// The camera only affects drawing; it never changes these calculations.
import { MATCH, DIRECTIONS, travelTimeForBall, resolveShot } from './engine.js';
import { BALL, WORLD, DEBUG_TOOLS, KEEPER } from './config.js';
import { ballWorldAt, resolveSwing, hitZoneTimes } from './physics.js';
import { DEFAULT_CAMERA, CAMERA_MODES } from './camera.js';
import {
  FIELD_PLANS,
  CATCH_TIME,
  CATCH_HEIGHT,
  KEEPER_GLOVES_Y,
  createFielders,
  shotTendency,
  chooseFieldPlan,
  setFieldPlan,
  moveFielders,
  pickCatchFielder,
  catchVelocity,
  keeperLift,
} from './fielding.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - (1 - t) * (1 - t);
// u where the ball reaches the keeper's gloves.
const KEEPER_TAKE_U = 1.2;

// Hit ball launch speeds (m/s). Vertical speed is `lift`.
const FLIGHT = {
  0: { speed: 4.5, lift: 1.2 },
  1: { speed: 7.0, lift: 1.8 },
  2: { speed: 9.5, lift: 2.4 },
  3: { speed: 12.0, lift: 3.0 },
  4: { speed: 14.5, lift: 5.0 },
  6: { speed: 16.5, lift: 11.5 },
};

function shotVelocity(outcome) {
  const dir = outcome.direction;
  if (outcome.wicket) {
    // Caught: a gentle loft toward the field.
    const popHx = dir === 'straight' ? 0.75 : 0.45;
    const popHz = dir === 'left' ? -0.75 : dir === 'right' ? 0.8 : 0.25;
    const l = Math.hypot(popHx, popHz) || 1;
    return { vx: (popHx / l) * 6.5, vy: 7.2, vz: (popHz / l) * 6.5 };
  }
  let hx;
  let hz;
  if (dir === 'left') {
    hx = 0.25;
    hz = -0.97;
  } else if (dir === 'right') {
    hx = 0.3;
    hz = 0.95;
  } else {
    hx = 0.93;
    hz = 0.36;
  }
  const spec = FLIGHT[outcome.runs] || FLIGHT[0];
  const l = Math.hypot(hx, hz) || 1;
  return { vx: (hx / l) * spec.speed, vy: spec.lift, vz: (hz / l) * spec.speed };
}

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
    this.caughtAt = null;
    this.catchPoint = null;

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

  startFlight(outcome, contact) {
    const b = this.ball;
    b.mode = 'flight';
    b.hidden = false;
    b.x = contact.position.x;
    b.y = Math.max(contact.position.y, BALL.radius);
    b.z = contact.position.z;
    b.u = contact.u;
    const fielder = this.catchFielder >= 0 ? this.fielders[this.catchFielder] : null;
    if (outcome.wicketType === 'caught' && fielder) {
      // Caught: the ball flies to the fielder's raised hands and stays there.
      const target = { x: fielder.x, y: CATCH_HEIGHT, z: fielder.z };
      const v = catchVelocity({ x: b.x, y: b.y, z: b.z }, target, CATCH_TIME / 1000, WORLD.gravity);
      b.vx = v.vx;
      b.vy = v.vy;
      b.vz = v.vz;
      this.catchPoint = target;
      this.caughtAt = CATCH_TIME;
    } else {
      const v = shotVelocity(outcome);
      b.vx = v.vx;
      b.vy = v.vy;
      b.vz = v.vz;
    }
    b.trail.length = 0;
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
    this.caughtAt = null;
    this.catchPoint = null;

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
      this.shotDuration = outcome.wicket ? 950 : outcome.runs >= 4 ? 900 : 780;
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
    if (this.phase === 'shot' || this.phase === 'result') {
      if (b.hidden) return;
      if (b.mode === 'flight') {
        // Caught: the ball rests in the fielder's hands.
        if (this.catchPoint && this.caughtAt != null && this.shotAge >= this.caughtAt) {
          b.x = this.catchPoint.x;
          b.y = this.catchPoint.y;
          b.z = this.catchPoint.z;
          b.vx = 0;
          b.vy = 0;
          b.vz = 0;
          return;
        }
        const s = Math.min(dt, 40) / 1000;
        b.vy -= WORLD.gravity * s;
        b.x += b.vx * s;
        b.y += b.vy * s;
        b.z += b.vz * s;
        const R = BALL.radius;
        if (b.y <= R) {
          b.y = R;
          if (b.vy < -1.6) b.vy = -b.vy * 0.38;
          else b.vy = 0;
          b.vx *= 0.55;
          b.vz *= 0.55;
          if (Math.hypot(b.vx, b.vz) < 0.6) {
            b.vx = 0;
            b.vz = 0;
          }
        }
        this.pushTrail();
        if (this.shotAge > 2600) b.hidden = true;
      } else if (b.mode === 'pass') {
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
        }
      }
      return;
    }
    b.hidden = true;
    b.trail.length = 0;
  }

  update(dt) {
    if (this.done) return;
    this.clock += dt;
    this.phaseTime += dt;
    if (this.outcome) this.shotAge += dt;

    // Fielders walk to their new slots between deliveries.
    if (this.phase === 'ready' || this.phase === 'runup') moveFielders(this.fielders, dt);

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
      case 'shot':
        if (this.phaseTime >= this.shotDuration) this.enter('result');
        break;
      case 'result':
        if (this.phaseTime >= this.resultDuration) {
          if (this.ballsFaced >= MATCH.maxBalls || this.wickets >= MATCH.maxWickets) this.finishMatch();
          else this.nextBall();
        }
        break;
      default:
        break;
    }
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
    this.caughtAt = null;
    this.catchPoint = null;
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
