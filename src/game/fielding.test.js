import test from 'node:test';
import assert from 'node:assert/strict';
import { BALL, SWING_TIMING, KEEPER } from './config.js';
import { DRAG_THRESHOLD, TAP_SLOP, swipeToDirection, swipeAction, applyAction, keyToAction, TOUCH_ACTIONS } from './input.js';
import {
  FIELD_PLANS,
  FIELD_SPEED,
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
} from './fielding.js';
import GameSession from './GameSession.js';

const LEAD = SWING_TIMING.leadMs;

function advanceTo(s, pred, dt = 4, max = 40000) {
  let n = 0;
  while (!pred(s) && n++ < max) s.update(dt);
  return pred(s);
}

function advanceToDelivery(s) {
  return advanceTo(s, (x) => x.phase === 'delivery');
}

// Presses the bat at `offset` ms from the ideal press on the current delivery.
function pressAt(s, offset, dir) {
  if (dir) applyAction(s, TOUCH_ACTIONS[dir]);
  const target = s.travelTime - LEAD + offset;
  if (target > s.phaseTime) s.update(target - s.phaseTime);
  return s.swing();
}

/* ------------------------------- Drag input ------------------------------ */

test('swipe direction: drag left -> left, right -> right, up -> straight', () => {
  const d = DRAG_THRESHOLD;
  assert.equal(swipeToDirection(-d - 10, 2), 'left');
  assert.equal(swipeToDirection(d + 10, -4), 'right');
  assert.equal(swipeToDirection(2, -d - 10), 'straight');
  assert.equal(swipeToDirection(d + 6, -30), 'straight', 'a mostly vertical drag is straight');
  assert.equal(swipeToDirection(40, -8), 'right', 'a mostly sideways drag is right');
  assert.equal(swipeToDirection(-40, 6), 'left');
  // Below the threshold nothing fires yet.
  assert.equal(swipeToDirection(d - 1, 0), null);
  assert.equal(swipeToDirection(0, 0), null);
  assert.equal(swipeAction(5, 5), null);
  assert.ok(TAP_SLOP < d, 'a tap must be shorter than a drag');
});

test('mobile drag swings with the dragged direction in one gesture', () => {
  const s = new GameSession({ rng: () => 0.1 });
  advanceToDelivery(s);
  const target = s.travelTime - LEAD;
  if (target > s.phaseTime) s.update(target - s.phaseTime);
  const action = swipeAction(-60, -8);
  assert.deepEqual(action, { type: 'shot', value: 'left' });
  assert.equal(applyAction(s, action), 'swung');
  assert.equal(s.swingInfo.timing, 'perfect');
  assert.equal(s.swingInfo.direction, 'left');
  assert.ok(s.swingInfo.contact, 'drag shot makes real contact');

  // Same physics result as the desktop keyboard path.
  const kb = new GameSession({ rng: () => 0.1 });
  advanceToDelivery(kb);
  applyAction(kb, keyToAction('ArrowLeft'));
  if (target > kb.phaseTime) kb.update(target - kb.phaseTime);
  applyAction(kb, keyToAction('Space', ' '));
  assert.deepEqual(s.swingInfo.contact.position, kb.swingInfo.contact.position);
  assert.equal(s.swingInfo.contact.t, kb.swingInfo.contact.t);
});

test('drag up and tap both play a straight shot; drag right plays a right shot', () => {
  for (const action of [swipeAction(4, -70), { type: 'shot', value: 'straight' }]) {
    const s = new GameSession({ rng: () => 0.1 });
    advanceToDelivery(s);
    if (s.travelTime - LEAD > s.phaseTime) s.update(s.travelTime - LEAD - s.phaseTime);
    applyAction(s, action);
    assert.equal(s.direction, 'straight');
    assert.equal(s.swingInfo.timing, 'perfect');
    assert.equal(s.swingInfo.direction, 'straight');
  }
  const r = new GameSession({ rng: () => 0.1 });
  advanceToDelivery(r);
  if (r.travelTime - LEAD > r.phaseTime) r.update(r.travelTime - LEAD - r.phaseTime);
  applyAction(r, swipeAction(70, 4));
  assert.equal(r.swingInfo.direction, 'right');
  assert.equal(r.swingInfo.timing, 'perfect');
  assert.notEqual(r.swingInfo.contact, null);
});

test('a second drag in the same delivery cannot hit the ball twice', () => {
  const s = new GameSession({ rng: () => 0.1 });
  advanceToDelivery(s);
  if (s.travelTime - LEAD > s.phaseTime) s.update(s.travelTime - LEAD - s.phaseTime);
  assert.equal(applyAction(s, swipeAction(-60, 0)), 'swung');
  assert.equal(applyAction(s, swipeAction(60, 0)), 'ignored');
  assert.ok(advanceTo(s, (x) => x.phase === 'shot'));
  assert.equal(s.ballsFaced, 1);
  assert.equal(s.runs, 6);
});

/* ----------------------------- Fielding logic ---------------------------- */

test('field plans: every plan has four slots and fielders walk to them', () => {
  const fielders = createFielders();
  assert.equal(fielders.length, 4);
  for (const [id, plan] of Object.entries(FIELD_PLANS)) {
    assert.equal(plan.slots.length, 4, `${id}: four fielders`);
    for (const [x, z] of plan.slots) {
      assert.ok(Math.abs(z) <= 9.5, `${id}: slot ${x},${z} stays near the pitch`);
      assert.ok(x >= 4 && x <= 19, `${id}: slot ${x},${z} stays in the field`);
    }
    const copy = createFielders();
    const applied = setFieldPlan(copy, id);
    assert.equal(applied.label, plan.label);
    const targets = copy.map((f) => [f.tx, f.tz]).sort();
    const expected = plan.slots.map((s) => [s[0], s[1]]).sort();
    assert.deepEqual(targets, expected, `${id}: all slots filled`);
  }
});

test('fielders move at the fielding speed and stop at their slot', () => {
  const fielders = [{ x: 5, z: 0, tx: 8, tz: 4 }];
  moveFielders(fielders, 1000);
  assert.ok(Math.abs(Math.hypot(fielders[0].x - 5, fielders[0].z - 0) - FIELD_SPEED) < 1e-9);
  for (let i = 0; i < 100; i++) moveFielders(fielders, 100);
  assert.equal(fielders[0].x, 8);
  assert.equal(fielders[0].z, 4);
});

test('shot tendency reads the batsman: side bias and boundary bias', () => {
  const rightFours = shotTendency([
    { direction: 'right', runs: 4, wicket: false },
    { direction: 'right', runs: 6, wicket: false },
  ]);
  assert.ok(rightFours.side > 0.9);
  assert.ok(rightFours.boundary > 0.9);

  const leftDots = shotTendency([
    { direction: 'left', runs: 0, wicket: false },
    { direction: 'left', runs: 1, wicket: false },
  ]);
  assert.ok(leftDots.side < -0.9);
  assert.ok(leftDots.boundary < 0);

  assert.deepEqual(shotTendency([]), { side: 0, boundary: 0, shots: 0 });
});

test('field plan adapts to where and how hard the batsman hits', () => {
  const shoot = (direction, runs, n, wicket = false) =>
    Array.from({ length: n }, () => ({ direction, runs, wicket }));
  assert.equal(chooseFieldPlan(shotTendency([])), 'balanced');
  assert.equal(chooseFieldPlan(shotTendency(shoot('right', 4, 1))), 'balanced', 'one ball is not a pattern');
  assert.equal(chooseFieldPlan(shotTendency(shoot('right', 4, 2))), 'right-deep');
  assert.equal(chooseFieldPlan(shotTendency(shoot('right', 1, 3))), 'right');
  assert.equal(chooseFieldPlan(shotTendency(shoot('left', 4, 3))), 'left-deep');
  assert.equal(chooseFieldPlan(shotTendency(shoot('left', 2, 3))), 'left');
  assert.equal(chooseFieldPlan(shotTendency(shoot('straight', 6, 3))), 'deep');
  assert.equal(chooseFieldPlan(shotTendency(shoot('straight', 0, 3))), 'ring');
  // Recent form wins: two big hits to the right after a quiet start.
  const mixed = shotTendency([
    { direction: 'left', runs: 0, wicket: false },
    { direction: 'left', runs: 0, wicket: false },
    { direction: 'right', runs: 6, wicket: false },
    { direction: 'right', runs: 6, wicket: false },
  ]);
  assert.equal(chooseFieldPlan(mixed), 'right-deep');
  // Three quiet balls to one side then two big hits to the other: deep field,
  // because the side bias (0.2) is not strong enough yet.
  const mixed2 = shotTendency([
    { direction: 'left', runs: 0, wicket: false },
    { direction: 'left', runs: 1, wicket: false },
    { direction: 'left', runs: 0, wicket: false },
    { direction: 'right', runs: 6, wicket: false },
    { direction: 'right', runs: 6, wicket: false },
  ]);
  assert.equal(chooseFieldPlan(mixed2), 'deep');
});

test('the best-placed fielder is picked to take a catch', () => {
  const fielders = [
    { x: 14, z: -8 },
    { x: 10, z: 6 },
    { x: 17, z: 0 },
    { x: 8, z: -5 },
  ];
  assert.equal(pickCatchFielder(fielders, 'left'), 0);
  assert.equal(pickCatchFielder(fielders, 'right'), 1);
  assert.equal(pickCatchFielder(fielders, 'straight'), 2);
});

test('a catch ball flies to the fielder hands in CATCH_TIME', () => {
  const p = { x: 0.9, y: 0.85, z: 0 };
  const target = { x: 14, y: CATCH_HEIGHT, z: -8 };
  const t = CATCH_TIME / 1000;
  const v = catchVelocity(p, target, t, 20);
  const g = 20;
  const at = (s) => ({ x: p.x + v.vx * s, y: p.y + v.vy * s - 0.5 * g * s * s, z: p.z + v.vz * s });
  const end = at(t);
  assert.ok(Math.abs(end.x - target.x) < 1e-9);
  assert.ok(Math.abs(end.y - target.y) < 1e-6);
  assert.ok(Math.abs(end.z - target.z) < 1e-9);
  // The ball stays in the air on the way (no ground contact).
  for (let s = 0; s <= t; s += 0.05) assert.ok(at(s).y > BALL.radius);
});

/* --------------------------- Session behaviour --------------------------- */

test('dynamic fielding in a match: repeated right-side fours move the field', () => {
  const session = new GameSession({ rng: () => 0.99 });
  const start = session.fielders.map((f) => [f.x, f.z]);
  assert.equal(session.fieldPlan, 'balanced');
  const plans = [];
  const hints = [];
  for (let i = 0; i < 4; i++) {
    assert.ok(advanceToDelivery(session));
    pressAt(session, 0, 'right');
    assert.equal(session.swingInfo.timing, 'perfect');
    assert.ok(advanceTo(session, (s) => s.phase === 'ready' || s.done));
    plans.push(session.fieldPlan);
    hints.push(session.hint ? session.hint.text : null);
  }
  assert.equal(session.fieldLabel, FIELD_PLANS[session.fieldPlan].label);
  assert.equal(session.fieldPlan, 'right-deep', 'field reacts to right-side boundaries');
  assert.deepEqual(plans, ['balanced', 'right-deep', 'right-deep', 'right-deep']);
  assert.equal(hints[0], null, 'no field change after the first ball');
  assert.match(hints[1], /Field changes/, 'the field change is announced to the player');
  // Some fielders have new targets on the right side and have started walking.
  const onRight = session.fielders.filter((f) => f.tz >= 4.5);
  assert.ok(onRight.length >= 2, 'fielders moved to the right side');
  const moved = session.fielders.some((f, i) => Math.hypot(f.x - start[i][0], f.z - start[i][1]) > 0.5);
  assert.ok(moved, 'fielders visibly walk to the new slots');
  // Batting is untouched: same score from the same shots.
  assert.equal(session.runs, 16);
  assert.equal(session.ballsFaced, 4);
});

test('fielding never changes the ball or the collision', () => {
  const a = new GameSession({ rng: () => 0.1 });
  const b = new GameSession({ rng: () => 0.1 });
  // Give session b a different field plan before the ball.
  setFieldPlan(b.fielders, 'left-deep');
  b.fieldPlan = 'left-deep';
  for (const s of [a, b]) {
    assert.ok(advanceToDelivery(s));
    pressAt(s, 0, 'straight');
    assert.ok(advanceTo(s, (x) => x.phase === 'shot'));
  }
  assert.deepEqual(a.contact.position, b.contact.position);
  assert.deepEqual(
    [a.ball.vx, a.ball.vy, a.ball.vz],
    [b.ball.vx, b.ball.vy, b.ball.vz],
  );
});

test('caught: the ball ends in the catching fielder hands and stays there', () => {
  const session = new GameSession({ rng: () => 0.05 }); // early -> caught
  assert.ok(advanceToDelivery(session));
  pressAt(session, -(LEAD + 250), 'right');
  assert.equal(session.swingInfo.timing, 'early');
  assert.ok(session.swingInfo.contact);
  assert.ok(advanceTo(session, (s) => s.phase === 'shot'));
  assert.equal(session.outcome.wicketType, 'caught');
  assert.ok(session.catchFielder >= 0, 'a fielder is assigned the catch');
  const f = session.fielders[session.catchFielder];
  assert.deepEqual(session.catchPoint, { x: f.x, y: CATCH_HEIGHT, z: f.z });
  // After the catch time the ball is in his hands, visible, and not moving.
  assert.ok(advanceTo(session, (s) => s.shotAge >= CATCH_TIME));
  assert.equal(session.ball.hidden, false);
  assert.equal(session.ball.x, f.x);
  assert.equal(session.ball.y, CATCH_HEIGHT);
  assert.equal(session.ball.z, f.z);
  assert.equal(session.ball.vx, 0);
  assert.equal(session.wickets, 1);
  // Still in his hands at the end of the result phase.
  for (let i = 0; i < 40; i++) session.update(10);
  assert.equal(session.ball.x, f.x);
  assert.equal(session.ball.y, CATCH_HEIGHT);
  assert.equal(session.wickets, 1, 'the wicket is counted once');
});

test('miss: the keeper takes the ball in his gloves', () => {
  const session = new GameSession({ rng: () => 0.99 });
  assert.ok(advanceToDelivery(session));
  assert.ok(advanceTo(session, (s) => s.phase === 'shot'));
  assert.equal(session.feedback.timing, 'miss');
  assert.equal(session.ball.mode, 'pass');
  for (let i = 0; i < 70; i++) session.update(10);
  assert.equal(session.phase, 'result');
  assert.equal(session.ball.hidden, false, 'the ball stays visible in the gloves');
  assert.equal(session.ball.x, KEEPER.x);
  assert.equal(session.ball.y, KEEPER_GLOVES_Y);
  assert.equal(session.ball.z, KEEPER.z);
  for (let i = 0; i < 40; i++) session.update(10);
  assert.equal(session.ball.x, KEEPER.x);
  assert.equal(session.ball.y, KEEPER_GLOVES_Y);
});

test('bowled: the ball stays at the stumps after hitting them', () => {
  const session = new GameSession({ rng: () => 0 });
  assert.ok(advanceToDelivery(session));
  assert.ok(advanceTo(session, (s) => s.phase === 'shot'));
  assert.equal(session.outcome.wicketType, 'bowled');
  assert.ok(advanceTo(session, (s) => s.stumpsHitAt != null));
  for (let i = 0; i < 30; i++) session.update(10);
  assert.equal(session.stumpsHitAt != null, true);
  assert.ok(session.ball.x <= 0.06, 'the ball does not run on to the keeper');
  assert.equal(session.ball.hidden, false);
  assert.equal(session.wickets, 1);
});
