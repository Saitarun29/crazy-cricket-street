import { useEffect, useRef, useState } from 'react';
import GameSession from '../game/GameSession.js';
import { drawScene } from '../game/scene.js';
import { MATCH, TIMING_LABEL } from '../game/engine.js';
import { CAMERA_LIST, DEFAULT_CAMERA } from '../game/camera.js';
import { DEBUG_TOOLS } from '../game/config.js';
import { TAP_SLOP, TOUCH_ACTIONS, applyAction, keyToAction, swipeToDirection } from '../game/input.js';

const DIRECTIONS = [
  { id: 'left', label: 'LEFT', key: '←', action: TOUCH_ACTIONS.left },
  { id: 'straight', label: 'STRAIGHT', key: '↓', action: TOUCH_ACTIONS.straight },
  { id: 'right', label: 'RIGHT', key: '→', action: TOUCH_ACTIONS.right },
];

const DRAG_GLYPH = { left: '←', straight: '↑', right: '→' };

const EMPTY_HUD = {
  runs: 0,
  wickets: 0,
  ballsFaced: 0,
  ballsLeft: MATCH.maxBalls,
  ballNumber: 1,
  history: [],
  feedback: null,
  hint: null,
  direction: 'straight',
  phase: 'ready',
  camera: DEFAULT_CAMERA,
  pendingCamera: null,
  debug: false,
  fieldPlan: 'balanced',
  fieldLabel: 'BALANCED FIELD',
};

function qualityLabel(fb) {
  if (fb.timing === 'miss') {
    if (fb.reason === 'none') return 'MISS · NO SHOT';
    if (fb.reason === 'tooEarly') return 'MISS · TOO EARLY';
    if (fb.reason === 'tooLate') return 'MISS · TOO LATE';
    return 'MISS';
  }
  return TIMING_LABEL[fb.timing] || 'MISS';
}

function isTouchDevice() {
  return typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
}

export default function GameScreen({ best, onEnd }) {
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const sessionRef = useRef(null);
  const dragRef = useRef(null);
  const [hud, setHud] = useState(EMPTY_HUD);
  const [touchUI] = useState(isTouchDevice);
  const [drag, setDrag] = useState(null);

  // Game loop + responsive canvas.
  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const view = { w: 300, h: 300 };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = stage.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      view.w = w;
      view.h = h;
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(stage);

    const initialCamera = window.innerWidth < window.innerHeight ? 'behind' : DEFAULT_CAMERA;
    const session = new GameSession({ best, onHud: setHud, onEnd, camera: initialCamera });
    sessionRef.current = session;
    if (import.meta.env.DEV) window.__ccsSession = session;

    let raf = 0;
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(50, Math.max(0, now - last));
      last = now;
      session.update(dt);
      drawScene(ctx, view.w, view.h, session);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      sessionRef.current = null;
      if (import.meta.env.DEV && window.__ccsSession === session) delete window.__ccsSession;
    };
  }, [best, onEnd]);

  // Keyboard: Space = bat, arrows = shot direction, C = camera, D = debug overlay.
  useEffect(() => {
    const onKeyDown = (e) => {
      const session = sessionRef.current;
      if (!session) return;
      const action = keyToAction(e.code, e.key);
      if (!action) return;
      e.preventDefault();
      if (e.repeat) return;
      applyAction(session, action);
    };
    const onKeyUp = (e) => {
      if (e.code === 'Space' || e.key === ' ') e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const stop = (e) => e.preventDefault();
  const run = (action) => (e) => {
    e.preventDefault();
    applyAction(sessionRef.current, action);
  };
  const handleCamera = (id) => (e) => {
    e.preventDefault();
    sessionRef.current?.setCamera(id);
  };

  /* ------------------------- Mobile drag-to-bat -------------------------- */
  // Drag left / up / right on the pitch: the moment the finger crosses the
  // threshold the bat swings in that direction. A tap swings straight.
  const localPoint = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const onStageDown = (e) => {
    if (e.pointerType === 'mouse' && !touchUI) return; // desktop uses keys and buttons
    if (dragRef.current) return;
    e.preventDefault();
    dragRef.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, fired: false };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer capture is optional */
    }
    const p = localPoint(e);
    setDrag({ x: p.x, y: p.y, dir: null });
  };
  const onStageMove = (e) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    const dir = swipeToDirection(dx, dy);
    if (dir && !d.fired) {
      d.fired = true;
      applyAction(sessionRef.current, { type: 'shot', value: dir });
    }
    const p = localPoint(e);
    setDrag({ x: p.x, y: p.y, dir });
  };
  const onStageUp = (e) => {
    const d = dragRef.current;
    if (!d || d.id !== e.pointerId) return;
    dragRef.current = null;
    if (!d.fired && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < TAP_SLOP) {
      applyAction(sessionRef.current, { type: 'shot', value: 'straight' });
    }
    setDrag(null);
  };

  const recent = hud.history.slice(-8);
  const offset = hud.history.length - recent.length;
  const fb = hud.feedback;

  return (
    <main className={`game-screen${touchUI ? ' touch-ui' : ''}`}>
      <header className="hud">
        <div className="hud-block">
          <span className="hud-label">SCORE</span>
          <span className="hud-value">
            {hud.runs}
            <span className="hud-small">/{hud.wickets}</span>
          </span>
        </div>

        <div className="hud-block hud-center">
          <span className="hud-label">
            BALL {hud.ballNumber} / {MATCH.maxBalls}
          </span>
          <div className="hud-bar">
            <div className="hud-bar-fill" style={{ width: `${(hud.ballsFaced / MATCH.maxBalls) * 100}%` }} />
          </div>
          <div className="hud-chips">
            {recent.map((h, i) => (
              <span
                key={offset + i}
                className={`chip ${h === 'W' ? 'chip-w' : h === '6' ? 'chip-six' : h === '4' ? 'chip-four' : h === '0' ? 'chip-dot' : ''}`}
              >
                {h}
              </span>
            ))}
          </div>
        </div>

        <div className="hud-block hud-right">
          <span className="hud-label">BEST</span>
          <span className="hud-value">{Math.max(best, hud.runs)}</span>
        </div>
      </header>

      <div className="cambar" role="group" aria-label="Camera">
        <span className="cambar-label">CAMERA{hud.pendingCamera ? ' · NEXT BALL' : ''}</span>
        {CAMERA_LIST.map((c) => (
          <button
            key={c.id}
            type="button"
            tabIndex={-1}
            className={`cam-btn${hud.camera === c.id ? ' active' : ''}${hud.pendingCamera === c.id ? ' pending' : ''}`}
            aria-label={`${c.label} camera`}
            aria-pressed={hud.camera === c.id}
            onPointerDown={handleCamera(c.id)}
            onContextMenu={stop}
            onDragStart={stop}
          >
            {c.label}
          </button>
        ))}
        {DEBUG_TOOLS && (
          <button
            type="button"
            tabIndex={-1}
            className={`cam-btn dbg-btn${hud.debug ? ' active' : ''}`}
            aria-label="Debug overlay"
            aria-pressed={hud.debug}
            onPointerDown={run({ type: 'toggleDebug' })}
            onContextMenu={stop}
            onDragStart={stop}
          >
            DBG
          </button>
        )}
      </div>

      <section
        className="stage"
        ref={stageRef}
        onPointerDown={onStageDown}
        onPointerMove={onStageMove}
        onPointerUp={onStageUp}
        onPointerCancel={onStageUp}
        onContextMenu={stop}
        onDragStart={stop}
      >
        <canvas ref={canvasRef} aria-label="Street cricket ground" />
        <div className="field-tag" aria-live="polite">
          FIELD · {hud.fieldLabel}
        </div>
        {fb && (
          <div
            key={fb.id}
            className={`feedback q-${fb.quality}${fb.wicket ? ' is-wicket' : ''}${fb.runs >= 4 ? ' is-boundary' : ''}`}
          >
            <span className="feedback-quality">{qualityLabel(fb)}</span>
            <div className="feedback-title">{fb.title}</div>
            <div className="feedback-sub">{fb.sub}</div>
          </div>
        )}
        {hud.hint && (
          <div key={hud.hint.id} className="hint">
            {hud.hint.text}
          </div>
        )}
        {touchUI && hud.ballsFaced === 0 && !drag && (
          <div className="drag-tip">Swipe ← / ↑ / → on the pitch to bat</div>
        )}
        {drag && (
          <div className={`drag-arrow${drag.dir ? ' armed' : ''}`} style={{ left: drag.x, top: drag.y }} aria-hidden="true">
            {drag.dir ? DRAG_GLYPH[drag.dir] : '•'}
          </div>
        )}
      </section>

      {!touchUI && (
        <footer className="controls" aria-label="Batting controls">
          <div className="dirs">
            {DIRECTIONS.map((d) => (
              <button
                key={d.id}
                type="button"
                tabIndex={-1}
                className={`btn-dir${hud.direction === d.id ? ' active' : ''}`}
                aria-label={`${d.label} shot`}
                aria-pressed={hud.direction === d.id}
                onPointerDown={run(d.action)}
                onContextMenu={stop}
                onDragStart={stop}
              >
                <span>{d.label}</span>
                <span className="key-hint">{d.key}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            tabIndex={-1}
            className="btn-bat"
            aria-label="Bat"
            onPointerDown={run(TOUCH_ACTIONS.bat)}
            onContextMenu={stop}
            onDragStart={stop}
          >
            <span>BAT</span>
            <span className="key-hint">SPACE</span>
          </button>
        </footer>
      )}
    </main>
  );
}
