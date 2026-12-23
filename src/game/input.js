// Input mapping shared by keyboard, touch buttons and the mobile drag gesture.
// Every input path calls applyAction(session, action) -> identical game logic.
import { CAMERA_MODES } from './camera.js';

// Drag gesture tuning (CSS pixels).
export const DRAG_THRESHOLD = 22; // a drag must cover this distance to count as a shot
export const TAP_SLOP = 12; // a touch that moves less than this is a tap (straight shot)

export function keyToAction(code, key) {
  if (code === 'Space' || key === ' ') return { type: 'swing' };
  if (code === 'ArrowLeft') return { type: 'direction', value: 'left' };
  if (code === 'ArrowRight') return { type: 'direction', value: 'right' };
  if (code === 'ArrowDown') return { type: 'direction', value: 'straight' };
  if (code === 'KeyC') return { type: 'cycleCamera' };
  if (code === 'KeyD') return { type: 'toggleDebug' };
  return null;
}

// Touch buttons produce the same action objects as the keyboard.
export const TOUCH_ACTIONS = Object.freeze({
  left: { type: 'direction', value: 'left' },
  straight: { type: 'direction', value: 'straight' },
  right: { type: 'direction', value: 'right' },
  bat: { type: 'swing' },
});

// Mobile drag: drag left -> left shot, right -> right shot, up (or a mostly
// vertical drag) -> straight shot. Returns null while the finger has not moved
// far enough yet.
export function swipeToDirection(dx, dy, threshold = DRAG_THRESHOLD) {
  if (Math.hypot(dx, dy) < threshold) return null;
  if (Math.abs(dy) >= Math.abs(dx) * 0.8) return 'straight';
  return dx < 0 ? 'left' : 'right';
}

// One-gesture shot: the drag sets the direction and swings the bat together.
export function swipeAction(dx, dy, threshold = DRAG_THRESHOLD) {
  const dir = swipeToDirection(dx, dy, threshold);
  return dir ? { type: 'shot', value: dir } : null;
}

export function applyAction(session, action) {
  if (!session || !action) return 'ignored';
  switch (action.type) {
    case 'swing':
      return session.swing();
    case 'shot':
      // Direction and swing in the same call, so a swipe picks the shot and
      // times the bat at the same moment.
      session.setDirection(action.value);
      return session.swing();
    case 'direction':
      session.setDirection(action.value);
      return 'direction';
    case 'cycleCamera': {
      const order = CAMERA_MODES;
      const current = session.pendingCamera || session.camera;
      const next = order[(order.indexOf(current) + 1) % order.length];
      session.setCamera(next);
      return 'camera';
    }
    case 'toggleDebug':
      session.toggleDebug();
      return 'debug';
    default:
      return 'ignored';
  }
}
