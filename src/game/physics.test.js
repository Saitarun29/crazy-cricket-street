import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL, BAT, SWING_TIMING, WORLD } from './config.js';
import {
  ballWorldAt,
  ballWorldAtTime,
  hitZoneTimes,
  resolveSwing,
  bladeSegment,
  bladeTouchesBall,
  pointSegmentDistance,
  batDirAt,
  BAT_PIVOT,
  REST_DIR,
} from './physics.js';
import { CAMERA_MODES, CAMERAS, createCamera } from './camera.js';
import GameSession from './GameSession.js';

const LEAD = SWING_TIMING.leadMs;

/* ------------------------------- Ball path ------------------------------- */

test('ball travels from the bowler to the batting area along the pitch', () => {
  const release = ballWorldAt(0);
  assert.deepEqual(release, { x: BALL.releaseX, y: BALL.releaseY, z: BALL.releaseZ });
  const pitch = ballWorldAt(BALL.pitchU);
  assert.ok(Math.abs(pitch.x - BALL.pitchX) < 1e-9);
  assert.ok(Math.abs(pitch.y - BALL.pitchY) < 1e-9);
  const contact = ballWorldAt(1);
  assert.ok(Math.abs(contact.x - BALL.contactX) < 1e-9);
  assert.ok(Math.abs(contact.y - BALL.contactY) < 1e-9);
  // x decreases steadily (approaches the batsman) and the ball rises after pitching.
  let prev = ballWorldAt(0).x;
  for (let u = 0.05; u <= 1; u += 0.05) {
    const p = ballWorldAt(u);
    assert.ok(p.x < prev, 'ball must keep moving toward the batsman');
    prev = p.x;
  }
  assert.ok(ballWorldAt(0.8).y > ballWorldAt(BALL.pitchU).y, 'ball bounces up after pitching');
  // Past the batsman it keeps going toward the keeper.
  assert.ok(ballWorldAt(1.1).x < ballWorldAt(1).x);
});

test('hit zone times bracket the contact plane for every ball speed', () => {
  for (const travelTime of [980, 830, 680]) {
    const { tIn, tOut } = hitZoneTimes(travelTime);
    assert.ok(tIn < travelTime && travelTime < tOut, 'contact plane arrival sits inside the hit zone');
    assert.ok(tOut - tIn > 25, 'hit zone is wide enough to make contact');
    const atIn = ballWorldAtTime(tIn, travelTime).x;
    const atOut = ballWorldAtTime(tOut, travelTime).x;
    assert.ok(Math.abs(atIn - BALL.hitFront) < 1e-6);
    assert.ok(Math.abs(atOut - BALL.hitBack) < 1e-6);
  }
});

/* ------------------------------- Collision ------------------------------- */

test('perfect timing produces a real world-space bat-ball collision', () => {
  const travelTime = 820;
  const tSwing = travelTime - LEAD;
  const res = resolveSwing({ tSwing, travelTime });
  assert.equal(res.timing, 'perfect');
  assert.ok(Math.abs(res.pressDiff) < 1e-9);
  assert.ok(res.contact, 'contact expected');
  const c = res.contact;

  // Contact point is the ball's actual world position at the contact time.
  const ballNow = ballWorldAtTime(c.t, travelTime);
  assert.ok(Math.hypot(ballNow.x - c.position.x, ballNow.y - c.position.y, ballNow.z - c.position.z) < 1e-9);
  assert.ok(Math.abs(c.position.x - BALL.contactX) < 1e-6, 'blade meets the ball at the contact plane');
  assert.ok(Math.abs(c.position.y - BALL.contactY) < 1e-6);

  // Blade capsule overlaps the ball circle (ball radius + bat half width).
  const seg = bladeSegment(BAT_PIVOT, c.dir);
  const clearance = BALL.radius + BAT.halfWidth;
  assert.ok(pointSegmentDistance(c.ball, seg.a, seg.b) <= clearance);
  assert.equal(bladeTouchesBall(c.dir, c.ball), true);
  assert.ok(c.r >= BAT.minR - clearance && c.r <= BAT.maxR + clearance);

  // The blade points at the ball: contact direction equals the pivot -> ball vector.
  const vx = c.ball.x - BAT.pivotX;
  const vy = c.ball.y - BAT.pivotY;
  const vz = c.ball.z - BAT.pivotZ;
  const len = Math.hypot(vx, vy, vz);
  assert.ok(Math.abs(c.dir.x - vx / len) < 1e-9);
  assert.ok(Math.abs(c.dir.y - vy / len) < 1e-9);
  assert.ok(Math.abs(c.dir.z - vz / len) < 1e-9);
});

test('the bat blade actually sweeps onto the ball during the swing animation', () => {
  const travelTime = 900;
  const res = resolveSwing({ tSwing: travelTime - LEAD, travelTime });
  const sw = { ...res, startPhaseTime: travelTime - LEAD };
  const c = res.contact;
  const ageAtContact = c.t - sw.startPhaseTime;
  const dirAtContact = batDirAt(sw, ageAtContact);
  // At the contact moment the animated blade points at the ball and touches it.
  assert.ok(Math.abs(dirAtContact.x - c.dir.x) < 1e-6);
  assert.ok(Math.abs(dirAtContact.y - c.dir.y) < 1e-6);
  assert.equal(bladeTouchesBall(dirAtContact, ballWorldAtTime(c.t, travelTime)), true);
  // Before the swing starts the bat is nowhere near the contact point.
  assert.equal(bladeTouchesBall(REST_DIR, ballWorldAtTime(c.t + 250, travelTime)), false);
  // And a wrong direction (blade pointing up) misses the ball at the contact plane.
  assert.equal(bladeTouchesBall({ x: 0.1, y: 0.99, z: 0 }, ballWorldAtTime(travelTime, travelTime)), false);
});

test('bat capsule geometry uses ball and bat dimensions', () => {
  const ball = ballWorldAtTime(800, 800); // at the contact plane
  const seg = bladeSegment(BAT_PIVOT, REST_DIR);
  // REST_DIR points down-forward; compute the closest approach of a horizontal blade instead.
  const flat = { x: 1, y: 0, z: 0 };
  const flatSeg = bladeSegment(BAT_PIVOT, flat);
  // Ball is above the flat blade line by about 0.15 m: with clearance 0.155 it touches.
  const clearance = BALL.radius + BAT.halfWidth;
  const d = pointSegmentDistance(ball, flatSeg.a, flatSeg.b);
  assert.ok(Math.abs(d - (BAT.pivotY - ball.y)) < 1e-9, 'distance equals the vertical gap');
  assert.equal(bladeTouchesBall(flat, ball), d <= clearance);
  assert.equal(bladeTouchesBall(flat, ball, 0.01), false, 'a smaller clearance misses');
  assert.ok(seg.b.x > seg.a.x || seg.b.y < seg.a.y);
});

test('early swing connects at the front of the hit zone', () => {
  const travelTime = 900;
  const res = resolveSwing({ tSwing: travelTime - LEAD - 250, travelTime });
  assert.equal(res.timing, 'early');
  assert.equal(res.reason, 'early');
  assert.ok(res.contact);
  const { tIn } = hitZoneTimes(travelTime);
  assert.ok(Math.abs(res.contact.t - tIn) < 1e-9, 'contact happens when the ball enters the bat reach');
  assert.ok(Math.abs(res.contact.position.x - BALL.hitFront) < 1e-6);
  assert.equal(bladeTouchesBall(res.contact.dir, res.contact.ball), true);
});

test('late swing: bat cannot reach a ball that has passed, so there is no contact', () => {
  const travelTime = 900;
  for (const offset of [130, 200, 300]) {
    const res = resolveSwing({ tSwing: travelTime - LEAD + offset, travelTime });
    assert.equal(res.timing, 'late');
    assert.equal(res.contact, null);
  }
  // Pressed a little late but still within the reach: contact at the back of the hit zone.
  const close = resolveSwing({ tSwing: travelTime - LEAD + 30, travelTime });
  assert.equal(close.timing, 'perfect');
  assert.ok(close.contact);
  const edge = resolveSwing({ tSwing: travelTime - LEAD + 70, travelTime });
  assert.equal(edge.timing, 'late');
  assert.equal(edge.contact, null);
});

test('good timing on the early side connects; on the late side depends on reach', () => {
  for (const offset of [-119, -90, -46]) {
    const res = resolveSwing({ tSwing: 850 - LEAD + offset, travelTime: 850 });
    assert.equal(res.timing, 'good');
    assert.ok(res.contact, `good at ${offset} ms must connect`);
    assert.equal(bladeTouchesBall(res.contact.dir, res.contact.ball), true);
  }
});

test('way-too-early and way-too-late swings are misses with no contact', () => {
  const early = resolveSwing({ tSwing: 900 - LEAD - 500, travelTime: 900 });
  assert.equal(early.timing, 'miss');
  assert.equal(early.reason, 'tooEarly');
  assert.equal(early.contact, null);

  const late = resolveSwing({ tSwing: 900 - LEAD + 400, travelTime: 900 });
  assert.equal(late.timing, 'miss');
  assert.equal(late.reason, 'tooLate');
  assert.equal(late.contact, null);

  const none = resolveSwing({ tSwing: null, travelTime: 900 });
  assert.equal(none.timing, 'miss');
  assert.equal(none.reason, 'none');
  assert.equal(none.contact, null);
});

test('contact works the same for slow and fast deliveries', () => {
  for (const travelTime of [980, 830, 680]) {
    const res = resolveSwing({ tSwing: travelTime - LEAD, travelTime });
    assert.equal(res.timing, 'perfect');
    assert.ok(res.contact);
    assert.ok(bladeTouchesBall(res.contact.dir, res.contact.ball));
    assert.ok(Math.abs(res.contact.t - travelTime) < 1e-9);
  }
});

test('configurable timing window changes the classification', () => {
  const tight = { perfect: 20, good: 60, early: 200, late: 150 };
  const base = resolveSwing({ tSwing: 900 - LEAD + 30, travelTime: 900 });
  assert.equal(base.timing, 'perfect');
  const r = resolveSwing({ tSwing: 900 - LEAD + 30, travelTime: 900, windows: tight });
  assert.equal(r.timing, 'good', 'the same press becomes GOOD with a tighter perfect window');
  assert.ok(r.contact);
  const wide = { perfect: 90, good: 200, early: 500, late: 400 };
  const r2 = resolveSwing({ tSwing: 900 - LEAD - 100, travelTime: 900, windows: wide });
  assert.equal(r2.timing, 'good');
  assert.ok(r2.contact);
});

/* -------------------------------- Cameras -------------------------------- */

const ASPECTS = [
  [1280, 760],
  [390, 844],
  [844, 390],
];

test('all four cameras project the key world points on every aspect ratio', () => {
  const points = [
    [BAT.pivotX, BAT.pivotY, BAT.pivotZ],
    [BALL.releaseX, BALL.releaseY, BALL.releaseZ],
    [BALL.contactX, BALL.contactY, BALL.contactZ],
    [WORLD.stumpsX, 0, 0],
    [WORLD.pitchEndX, 0, 0],
    [-2, 0, 0],
    [15, 0, 5],
  ];
  for (const mode of CAMERA_MODES) {
    for (const [w, h] of ASPECTS) {
      const cam = createCamera(mode, w, h);
      assert.equal(cam.mode, mode);
      assert.ok(cam.fpx > 0 && Number.isFinite(cam.fpx));
      for (const [x, y, z] of points) {
        const p = cam.project(x, y, z);
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.scale));
        assert.ok(p.scale > 0);
      }
      // The bat pivot and the contact point must be on the visible canvas in every camera.
      const bat = cam.project(BAT.pivotX, BAT.pivotY, BAT.pivotZ);
      const contact = cam.project(BALL.contactX, BALL.contactY, BALL.contactZ);
      assert.ok(contact.depth > 1, `${mode} ${w}x${h}: contact point in front of camera`);
      assert.ok(contact.scale > 4, `${mode} ${w}x${h}: contact point large enough to see`);
      for (const p of [bat, contact]) {
        assert.ok(p.x > -w * 0.05 && p.x < w * 1.05, `${mode} ${w}x${h}: point on screen horizontally`);
        assert.ok(p.y > -h * 0.05 && p.y < h * 1.05, `${mode} ${w}x${h}: point on screen vertically`);
      }
    }
  }
});

test('collision coordinates are independent of camera mode and canvas size', () => {
  const travelTime = 900;
  const base = resolveSwing({ tSwing: travelTime - LEAD, travelTime });
  for (const mode of CAMERA_MODES) {
    for (const [w, h] of ASPECTS) {
      createCamera(mode, w, h); // creating cameras must not mutate physics
      const r = resolveSwing({ tSwing: travelTime - LEAD, travelTime });
      assert.deepEqual(r, base);
    }
  }
});

/* -------------------------- Camera switching rules ----------------------- */

test('camera switching applies between deliveries and keeps the match state', () => {
  const session = new GameSession({ rng: () => 0.1, camera: 'side' });
  assert.equal(session.camera, 'side');

  // In the ready phase the camera changes immediately.
  session.setCamera('behind');
  assert.equal(session.camera, 'behind');
  assert.equal(session.pendingCamera, null);

  // During a delivery the change is queued until the next ball.
  let n = 0;
  while (session.phase !== 'delivery' && n++ < 2000) session.update(5);
  session.setCamera('bowler');
  assert.equal(session.camera, 'behind');
  assert.equal(session.pendingCamera, 'bowler');

  // Play a perfect shot and make sure nothing about the ball changed.
  session.update(session.travelTime - LEAD);
  session.swing();
  assert.equal(session.swingInfo.timing, 'perfect');
  assert.equal(session.direction, 'straight');
  while (session.phase !== 'ready' && !session.done && n++ < 5000) session.update(5);
  assert.equal(session.camera, 'bowler', 'pending camera applied for the next ball');
  assert.equal(session.pendingCamera, null);
  assert.equal(session.runs, 6);
  assert.equal(session.ballsFaced, 1);
  assert.equal(session.history.length, 1);
  assert.equal(session.ballIndex, 1);
});

test('every camera mode keeps batting functional', () => {
  for (const mode of CAMERA_MODES) {
    const session = new GameSession({ rng: () => 0.1, camera: mode });
    let n = 0;
    while (session.phase !== 'delivery' && n++ < 2000) session.update(5);
    session.update(session.travelTime - LEAD);
    session.swing();
    assert.equal(session.swingInfo.timing, 'perfect', `${mode}: perfect timing`);
    assert.ok(session.swingInfo.contact, `${mode}: contact made`);
    while (session.phase !== 'shot' && n++ < 500) session.update(2);
    assert.equal(session.runs, 6, `${mode}: runs scored`);
  }
});

test('gameplay geometry does not depend on camera config', () => {
  // Physics imports only config/engine, never camera.js.
  assert.equal(CAMERAS.side.pos.length, 3);
  assert.ok(!('camera' in BAT) && !('camera' in BALL) && !('camera' in WORLD));
});
