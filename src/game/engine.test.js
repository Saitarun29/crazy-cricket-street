import test from 'node:test';
import assert from 'node:assert/strict';
import { MATCH, TIMING_WINDOWS, evaluateTiming, resolveShot, travelTimeForBall } from './engine.js';
import { SWING_TIMING, BALL } from './config.js';
import GameSession from './GameSession.js';
import { keyToAction, applyAction, TOUCH_ACTIONS } from './input.js';

const seq = (...values) => {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
};
const LEAD = SWING_TIMING.leadMs;

function advanceToDelivery(s) {
  let n = 0;
  while (s.phase !== 'delivery' && n++ < 5000) s.update(5);
  assert.equal(s.phase, 'delivery');
}

function advanceTo(s, pred, dt = 2, max = 20000) {
  let n = 0;
  while (!pred(s) && n++ < max) s.update(dt);
  return pred(s);
}

// Advances to the delivery, then presses at `offsetFromIdeal` ms from the ideal press.
function pressAt(s, offsetFromIdeal) {
  advanceToDelivery(s);
  const target = s.travelTime - LEAD + offsetFromIdeal;
  const delta = target - s.phaseTime;
  if (delta > 0) s.update(delta);
  return s.swing();
}

function newSession(opts = {}) {
  const ended = [];
  const session = new GameSession({ onEnd: (r) => ended.push(r), rng: () => 0.99, ...opts });
  return { session, ended };
}

/* --------------------------------- Rules --------------------------------- */

test('timing windows: perfect, good, early, late, miss', () => {
  const W = TIMING_WINDOWS;
  assert.equal(evaluateTiming(0), 'perfect');
  assert.equal(evaluateTiming(W.perfect), 'perfect');
  assert.equal(evaluateTiming(-W.perfect), 'perfect');
  assert.equal(evaluateTiming(W.perfect + 1), 'good');
  assert.equal(evaluateTiming(-W.perfect - 1), 'good');
  assert.equal(evaluateTiming(W.good), 'good');
  assert.equal(evaluateTiming(-W.good), 'good');
  assert.equal(evaluateTiming(W.good + 1), 'late');
  assert.equal(evaluateTiming(W.late), 'late');
  assert.equal(evaluateTiming(W.late + 1), 'miss');
  assert.equal(evaluateTiming(-W.good - 1), 'early');
  assert.equal(evaluateTiming(-W.early), 'early');
  assert.equal(evaluateTiming(-W.early - 1), 'miss');
  assert.equal(evaluateTiming(null), 'miss');
});

test('ball speeds up every delivery: 980 ms to 680 ms', () => {
  assert.equal(travelTimeForBall(0), 980);
  assert.equal(travelTimeForBall(MATCH.maxBalls - 1), 680);
  assert.ok(travelTimeForBall(10) < travelTimeForBall(0));
});

test('PERFECT gives 4 or 6 and never a wicket', () => {
  for (const dir of ['left', 'straight', 'right']) {
    const six = resolveShot('perfect', dir, seq(0.1));
    const four = resolveShot('perfect', dir, seq(0.9));
    assert.equal(six.runs, 6);
    assert.equal(four.runs, 4);
    assert.equal(six.wicket, false);
    assert.equal(six.direction, dir);
  }
});

test('GOOD gives 1 to 4 runs', () => {
  const seen = new Set();
  for (let i = 0; i < 100; i++) {
    const o = resolveShot('good', 'straight', () => i / 100);
    assert.ok(o.runs >= 1 && o.runs <= 4);
    assert.equal(o.wicket, false);
    seen.add(o.runs);
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3, 4]);
});

test('EARLY, LATE and MISS outcomes', () => {
  const caught = resolveShot('early', 'left', seq(0.05));
  assert.equal(caught.wicket, true);
  assert.equal(caught.wicketType, 'caught');
  assert.equal(resolveShot('early', 'left', seq(0.6)).runs, 1);
  assert.equal(resolveShot('early', 'left', seq(0.95)).runs, 2);

  const lateOut = resolveShot('late', 'straight', seq(0.1));
  assert.equal(lateOut.wicket, true);
  assert.equal(lateOut.wicketType, 'bowled');
  assert.equal(resolveShot('late', 'straight', seq(0.5)).runs, 0);
  assert.equal(resolveShot('late', 'straight', seq(0.9)).runs, 1);

  assert.equal(resolveShot('miss', 'straight', seq(0.1)).wicket, true);
  const dot = resolveShot('miss', 'straight', seq(0.9));
  assert.equal(dot.runs, 0);
  assert.equal(dot.wicket, false);
});

/* ----------------------------- Batting session --------------------------- */

test('PERFECT timing: bat meets the ball, runs are scored once', () => {
  const { session } = newSession({ rng: () => 0.1 });
  assert.equal(pressAt(session, 0), 'swung');
  assert.equal(session.swingInfo.timing, 'perfect');
  assert.ok(session.swingInfo.contact, 'perfect timing must produce a bat-ball contact');
  assert.equal(session.ballsFaced, 0, 'the ball is not resolved before contact time');
  assert.ok(advanceTo(session, (s) => s.phase === 'shot'));
  assert.equal(session.feedback.timing, 'perfect');
  assert.equal(session.feedback.hasContact, true);
  assert.equal(session.runs, 6);
  assert.equal(session.ballsFaced, 1);
  assert.equal(session.history[0], '6');
  // No duplicate scoring while the ball flies and the result is shown.
  for (let i = 0; i < 300; i++) session.update(10);
  assert.equal(session.runs, 6);
  assert.equal(session.ballsFaced, 1);
  assert.equal(session.history.length, 1);
});

test('GOOD timing: early side of the window connects, runs 1 to 4', () => {
  const { session } = newSession({ rng: () => 0.5 });
  assert.equal(pressAt(session, -90), 'swung');
  assert.equal(session.swingInfo.timing, 'good');
  assert.ok(session.swingInfo.contact);
  assert.ok(advanceTo(session, (s) => s.phase === 'shot'));
  assert.equal(session.feedback.timing, 'good');
  assert.ok(session.runs >= 1 && session.runs <= 4);
});

test('GOOD timing pressed late is downgraded to LATE when the ball is past', () => {
  const { session } = newSession();
  assert.equal(pressAt(session, 90), 'swung');
  assert.equal(session.swingInfo.timing, 'late');
  assert.equal(session.swingInfo.contact, null);
  assert.equal(session.phase, 'shot');
  assert.equal(session.feedback.timing, 'late');
  assert.equal(session.feedback.hasContact, false);
});

test('EARLY swing: bat still reaches the ball at the front of the hit zone', () => {
  const { session } = newSession({ rng: () => 0.5 });
  assert.equal(pressAt(session, -250), 'swung');
  assert.equal(session.swingInfo.timing, 'early');
  assert.ok(session.swingInfo.contact, 'early swings make a mistimed contact');
  assert.ok(advanceTo(session, (s) => s.phase === 'shot'));
  assert.equal(session.feedback.timing, 'early');
  assert.equal(session.feedback.hasContact, true);
  assert.ok([0, 1, 2].includes(session.runs));
});

test('LATE swing: ball beat the bat, no contact', () => {
  const { session } = newSession({ rng: () => 0.5 });
  assert.equal(pressAt(session, 130), 'swung');
  assert.equal(session.swingInfo.timing, 'late');
  assert.equal(session.swingInfo.contact, null);
  assert.equal(session.phase, 'shot');
  assert.equal(session.feedback.timing, 'late');
  assert.equal(session.Feedback, undefined);
  assert.equal(session.runs, 0);
});

test('MISS: no swing at all is a dot ball or bowled, with no contact', () => {
  const { session } = newSession({ rng: () => 0.5 });
  advanceToDelivery(session);
  assert.ok(advanceTo(session, (s) => s.phase === 'shot', 5));
  assert.equal(session.feedback.timing, 'miss');
  assert.equal(session.feedback.reason, 'none');
  assert.equal(session.feedback.hasContact, false);
  assert.equal(session.contact, null);
  assert.equal(session.ballsFaced, 1);
  assert.equal(session.runs, 0);
});

test('swing far too early is an air swing (MISS, tooEarly), ball is not hit', () => {
  const { session } = newSession();
  assert.equal(pressAt(session, -500), 'swung');
  assert.equal(session.swingInfo.timing, 'miss');
  assert.equal(session.swingInfo.reason, 'tooEarly');
  assert.equal(session.swingInfo.contact, null);
  assert.equal(session.phase, 'delivery');
  assert.ok(advanceTo(session, (s) => s.phase === 'shot', 5));
  assert.equal(session.feedback.timing, 'miss');
  assert.equal(session.feedback.reason, 'tooEarly');
  assert.equal(session.feedback.hasContact, false);
});

test('Space during the run-up does not swing and shows a hint', () => {
  const { session } = newSession();
  assert.equal(session.swing(), 'tooEarly');
  assert.equal(session.hint.text, 'Wait for the ball!');
  assert.equal(session.swingInfo, null);
  assert.equal(session.ballsFaced, 0);
});

test('one delivery can only be resolved and hit once', () => {
  const { session } = newSession({ rng: () => 0.1 });
  pressAt(session, 0);
  assert.equal(session.swing(), 'ignored'); // second press in the same delivery
  assert.ok(advanceTo(session, (s) => s.phase === 'shot'));
  assert.equal(session.runs, 6);
  for (let i = 0; i < 20; i++) {
    session.swing();
    session.update(5);
  }
  assert.equal(session.runs, 6);
  assert.equal(session.ballsFaced, 1);
});

test('different ball speeds: perfect timing works on the slowest and fastest ball', () => {
  for (const ballIndex of [0, 29]) {
    const { session } = newSession({ rng: () => 0.1 });
    session.ballIndex = ballIndex;
    assert.equal(pressAt(session, 0), 'swung');
    assert.ok(Math.abs(session.travelTime - travelTimeForBall(ballIndex)) < 1e-9);
    assert.equal(session.swingInfo.timing, 'perfect');
    assert.ok(session.swingInfo.contact);
    assert.ok(advanceTo(session, (s) => s.phase === 'shot'));
    assert.equal(session.runs, 6);
  }
});

/* --------------------------- Input and sessions -------------------------- */

test('desktop keyboard and mobile touch produce the same actions', () => {
  assert.deepEqual(keyToAction('Space', ' '), TOUCH_ACTIONS.bat);
  assert.deepEqual(keyToAction('ArrowLeft'), TOUCH_ACTIONS.left);
  assert.deepEqual(keyToAction('ArrowDown'), TOUCH_ACTIONS.straight);
  assert.deepEqual(keyToAction('ArrowRight'), TOUCH_ACTIONS.right);
  assert.equal(keyToAction('KeyX'), null);

  // Keyboard path
  const kb = newSession({ rng: () => 0.1 }).session;
  advanceToDelivery(kb);
  applyAction(kb, keyToAction('ArrowLeft'));
  assert.equal(kb.direction, 'left');
  kb.update(kb.travelTime - LEAD);
  assert.equal(applyAction(kb, keyToAction('Space', ' ')), 'swung');
  assert.equal(kb.swingInfo.timing, 'perfect');
  assert.equal(kb.swingInfo.direction, 'left');

  // Touch path
  const touch = newSession({ rng: () => 0.1 }).session;
  advanceToDelivery(touch);
  applyAction(touch, TOUCH_ACTIONS.left);
  assert.equal(touch.direction, 'left');
  touch.update(touch.travelTime - LEAD);
  assert.equal(applyAction(touch, TOUCH_ACTIONS.bat), 'swung');
  assert.equal(touch.swingInfo.timing, 'perfect');
  assert.equal(touch.swingInfo.direction, 'left');

  // Same physics result on both paths
  assert.deepEqual(kb.swingInfo.contact.position, touch.swingInfo.contact.position);
});

test('direction resets to straight for the next delivery', () => {
  const { session } = newSession({ rng: () => 0.1 });
  advanceToDelivery(session);
  applyAction(session, TOUCH_ACTIONS.right);
  assert.equal(session.direction, 'right');
  pressAtNext(session);
  assert.ok(advanceTo(session, (s) => s.phase === 'ready', 5));
  assert.equal(session.direction, 'straight');
});

function pressAtNext(session) {
  // Already in delivery: press on time.
  const target = session.travelTime - LEAD;
  if (target > session.phaseTime) session.update(target - session.phaseTime);
  session.swing();
}

test('three wickets end the match early', () => {
  const { session, ended } = newSession({ rng: () => 0 });
  for (let i = 0; i < 40000 && !session.done; i++) session.update(10);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].wickets, 3);
  assert.equal(ended[0].ballsFaced, 3);
  assert.equal(ended[0].allOut, true);
});

test('a full 30-ball match completes without wickets', () => {
  const { session, ended } = newSession({ rng: () => 0.99 });
  for (let i = 0; i < 60000 && !session.done; i++) session.update(10);
  assert.equal(ended.length, 1);
  assert.equal(ended[0].ballsFaced, MATCH.maxBalls);
  assert.equal(ended[0].wickets, 0);
  assert.equal(ended[0].allOut, false);
});

test('a new session restarts clean and keeps the personal best', () => {
  const fresh = new GameSession({ best: 42, rng: () => 0.99 });
  assert.equal(fresh.runs, 0);
  assert.equal(fresh.wickets, 0);
  assert.equal(fresh.ballsFaced, 0);
  assert.equal(fresh.ballIndex, 0);
  assert.equal(fresh.phase, 'ready');
  assert.equal(fresh.best, 42);
});

test('ball position reaches the hitting zone before the ball is resolved', () => {
  const { session } = newSession();
  advanceToDelivery(session);
  let lastX = Infinity;
  let n = 0;
  while (session.phase === 'delivery' && n++ < 500) {
    session.update(5);
    if (session.phase === 'delivery' || session.phase === 'shot') {
      if (session.ball.mode === 'delivery') assert.ok(session.ball.x < lastX + 0.001);
      lastX = session.ball.x;
    }
  }
  assert.ok(BALL.contactX > 0 && lastX < 1.2);
});
