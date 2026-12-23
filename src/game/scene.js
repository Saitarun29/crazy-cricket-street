// Canvas drawing. The world is projected through the active camera; drawing never
// feeds back into gameplay physics.
import { BALL, BAT, WORLD, TIMING_WINDOWS, KEEPER, FIELD } from './config.js';
import { createCamera } from './camera.js';
import { batDirAt, bladeSegment, BAT_PIVOT, REST_DIR } from './physics.js';
import { TAU, clamp, rr } from './utils.js';

const HOUSE_COLORS = [
  ['#f7a8b8', '#b03a48', 'flat'],
  ['#ffd97d', '#b5651d', 'tri'],
  ['#7fd1c1', '#2c7a7b', 'flat'],
  ['#ffb677', '#a0522d', 'tri'],
  ['#c3a6e0', '#5b3e96', 'flat'],
  ['#f5e6a8', '#c0392b', 'tri'],
  ['#f28b82', '#7b4b2a', 'flat'],
];

function shade(hex, percent) {
  const n = parseInt(hex.slice(1), 16);
  const amt = Math.round(2.55 * percent);
  const r = clamp((n >> 16) + amt, 0, 255);
  const g = clamp(((n >> 8) & 0xff) + amt, 0, 255);
  const b = clamp((n & 0xff) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}

function drawSky(ctx, w, h, hz, t) {
  const g = ctx.createLinearGradient(0, 0, 0, Math.max(hz, 1));
  g.addColorStop(0, '#2c8fd6');
  g.addColorStop(0.55, '#7cc9f2');
  g.addColorStop(1, '#ffe4ad');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, hz + 1);

  // Sun with a soft halo.
  const sx = w * 0.8;
  const sy = hz * 0.3;
  const sr = clamp(w * 0.035, 16, 40);
  const halo = ctx.createRadialGradient(sx, sy, sr * 0.4, sx, sy, sr * 3.4);
  halo.addColorStop(0, 'rgba(255, 236, 170, 0.75)');
  halo.addColorStop(1, 'rgba(255, 236, 170, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(sx, sy, sr * 3.4, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, TAU);
  ctx.fill();

  // Drifting clouds.
  const clouds = [
    { x: 0.08, y: 0.3, sz: 1.0, v: 0.006 },
    { x: 0.42, y: 0.18, sz: 0.72, v: 0.009 },
    { x: 0.65, y: 0.42, sz: 0.85, v: 0.005 },
    { x: 0.9, y: 0.24, sz: 0.6, v: 0.007 },
  ];
  const base = clamp(w * 0.05, 24, 52);
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  for (const c of clouds) {
    const fx = ((c.x + t * c.v) % 1.2) - 0.1;
    const cx = fx * w;
    const cy = hz * c.y;
    const r = base * c.sz;
    const parts = [
      [cx, cy, r * 1.7, r * 0.62],
      [cx - r * 0.7, cy + r * 0.12, r * 0.85, r * 0.5],
      [cx + r * 0.75, cy + r * 0.1, r * 0.95, r * 0.52],
    ];
    for (const [px, py, prx, pry] of parts) {
      ctx.beginPath();
      ctx.ellipse(px, py, prx, pry, 0, 0, TAU);
      ctx.fill();
    }
  }
}

function drawHouse(ctx, x, baseY, hw, hh, spec) {
  const [color, roof, type] = spec;
  const top = baseY - hh;
  const g = ctx.createLinearGradient(0, top, 0, baseY);
  g.addColorStop(0, shade(color, 10));
  g.addColorStop(1, shade(color, -12));
  ctx.fillStyle = g;
  ctx.fillRect(x, top, hw, hh);
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(x + hw - Math.max(3, hw * 0.06), top, Math.max(3, hw * 0.06), hh);

  if (type === 'tri') {
    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.moveTo(x - 4, top + 2);
    ctx.lineTo(x + hw + 4, top + 2);
    ctx.lineTo(x + hw / 2, top - hh * 0.28);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = roof;
    ctx.fillRect(x - 3, top - Math.max(3, hh * 0.06), hw + 6, Math.max(4, hh * 0.075));
    ctx.fillStyle = shade(roof, 16);
    ctx.fillRect(x - 2, top - Math.max(7, hh * 0.11), hw * 0.32, Math.max(3, hh * 0.05));
  }

  // Windows + door
  const ww = hw * 0.17;
  const wh = Math.min(hh * 0.2, ww * 1.3);
  const wy = top + hh * 0.16;
  for (const fx of [0.2, 0.63]) {
    ctx.fillStyle = '#6b4a33';
    ctx.fillRect(x + hw * fx - 1.5, wy - 1.5, ww + 3, wh + 3);
    ctx.fillStyle = '#9ed3ea';
    ctx.fillRect(x + hw * fx, wy, ww, wh);
    ctx.fillStyle = 'rgba(70,50,30,0.5)';
    ctx.fillRect(x + hw * fx, wy + wh / 2 - 0.5, ww, 1);
  }
  const dw = hw * 0.16;
  const dh = hh * 0.3;
  ctx.fillStyle = shade(roof, -8);
  rr(ctx, x + hw * 0.42, baseY - dh, dw, dh, dw * 0.3);
  ctx.fill();
}

function drawSkyline(ctx, w, hz, h, yaw) {
  const hh = clamp((h - hz) * 0.5, 38, h * 0.24);
  const hw = hh * 1.1;
  const period = hw * HOUSE_COLORS.length;
  const offset = (((-yaw * w * 0.35) % period) + period) % period;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, hz + 4);
  ctx.clip();
  for (let x = -offset - period, i = 0; x < w + hw; x += hw, i++) {
    const spec = HOUSE_COLORS[((i % HOUSE_COLORS.length) + HOUSE_COLORS.length) % HOUSE_COLORS.length];
    const factor = 0.78 + 0.3 * Math.abs(Math.sin(i * 12.9898) % 1);
    drawHouse(ctx, x, hz + 3, hw + 1, hh * factor, spec);
  }
  ctx.restore();
}

function drawGround(ctx, w, h, hz) {
  const g = ctx.createLinearGradient(0, hz, 0, h);
  g.addColorStop(0, '#ecc892');
  g.addColorStop(0.45, '#d9a566');
  g.addColorStop(1, '#b3793f');
  ctx.fillStyle = g;
  ctx.fillRect(0, hz, w, h - hz);
  ctx.fillStyle = 'rgba(90,60,30,0.25)';
  ctx.fillRect(0, hz, w, 2);
}

function drawPitch(ctx, cam) {
  const hw = WORLD.pitchHalfWidth;
  const corners = [
    [-2.6, -hw],
    [21.2, -hw],
    [21.2, hw],
    [-2.6, hw],
  ].map(([x, z]) => cam.project(x, 0, z));
  if (corners.every((c) => c.depth > 0.2)) {
    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i].x, corners[i].y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(243, 220, 176, 0.8)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  // Crease lines at both ends of the pitch.
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  for (const x of [WORLD.stumpsX, WORLD.pitchEndX]) {
    const a = cam.project(x, 0.01, -hw + 0.05);
    const b = cam.project(x, 0.01, hw - 0.05);
    if (a.depth < 0.2 || b.depth < 0.2) continue;
    ctx.lineWidth = clamp(0.06 * cam.project(x, 0, 0).scale, 1.5, 5);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
}

// Chalk boundary line on the ground: side lines and the far line.
function drawBoundary(ctx, cam) {
  const X = FIELD.boundaryX;
  const Z = FIELD.boundaryZ;
  const segments = [
    [[-2.6, -Z], [X, -Z]],
    [[-2.6, Z], [X, Z]],
    [[X, -Z], [X, Z]],
  ];
  ctx.save();
  ctx.setLineDash([10, 7]);
  ctx.strokeStyle = 'rgba(255,255,255,0.62)';
  for (const [[x1, z1], [x2, z2]] of segments) {
    const a = cam.project(x1, 0.01, z1);
    const b = cam.project(x2, 0.01, z2);
    if (a.depth < 0.3 || b.depth < 0.3) continue;
    ctx.lineWidth = clamp(0.07 * ((a.scale + b.scale) / 2), 1.2, 5);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
}

/* ------------------------------- People -------------------------------- */

function drawPerson(ctx, cam, wx, wz, opts) {
  const feet = cam.project(wx, 0, wz);
  if (feet.depth < 0.5) return;
  const H = (opts.height || 1.75) * feet.scale;
  if (H < 6) return;
  const x = feet.x;
  const y = feet.y;
  const jersey = opts.jersey || '#1f6fe0';
  const pants = opts.pants || '#26324a';
  const skin = opts.skin || '#c98d5b';

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.ellipse(x, y, H * 0.26, H * 0.06, 0, 0, TAU);
  ctx.fill();

  ctx.lineCap = 'round';
  const hipY = y - H * 0.44;
  const shoulderY = y - H * 0.78;
  const headY = y - H * 0.9;
  const lw = Math.max(2, H * 0.085);

  // Legs (pads are cream coloured)
  const legX = opts.wide ? H * 0.14 : H * 0.09;
  ctx.strokeStyle = pants;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x - H * 0.05, hipY);
  ctx.lineTo(x - legX, y - H * 0.03);
  ctx.moveTo(x + H * 0.05, hipY);
  ctx.lineTo(x + legX, y - H * 0.03);
  ctx.stroke();
  ctx.fillStyle = '#222';
  for (const sx of [-legX, legX]) {
    ctx.beginPath();
    ctx.ellipse(x + sx, y - H * 0.02, H * 0.07, H * 0.035, 0, 0, TAU);
    ctx.fill();
  }

  // Torso
  ctx.fillStyle = jersey;
  rr(ctx, x - H * 0.16, shoulderY, H * 0.32, hipY - shoulderY + H * 0.05, H * 0.08);
  ctx.fill();
  if (opts.stripe) {
    ctx.fillStyle = opts.stripe;
    ctx.fillRect(x - H * 0.16, shoulderY + H * 0.17, H * 0.32, H * 0.045);
  }

  // Arms (the batsman draws his own arms to the bat handle)
  if (opts.arms !== false) {
    ctx.strokeStyle = skin;
    ctx.lineWidth = Math.max(2, H * 0.06);
    const handY = opts.armsUp ? shoulderY - H * 0.24 : shoulderY + H * 0.28;
    ctx.beginPath();
    ctx.moveTo(x - H * 0.15, shoulderY + H * 0.06);
    ctx.lineTo(x - H * 0.24, handY);
    ctx.moveTo(x + H * 0.15, shoulderY + H * 0.06);
    ctx.lineTo(x + H * 0.24, handY);
    ctx.stroke();
  }

  // Head + hair
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(x, headY, H * 0.1, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#161616';
  ctx.beginPath();
  ctx.arc(x, headY - H * 0.01, H * 0.1, Math.PI * 1.02, Math.PI * 1.98);
  ctx.fill();
  ctx.fillStyle = '#161616';
  ctx.beginPath();
  ctx.arc(x - H * 0.035, headY + H * 0.005, Math.max(1, H * 0.013), 0, TAU);
  ctx.arc(x + H * 0.035, headY + H * 0.005, Math.max(1, H * 0.013), 0, TAU);
  ctx.fill();
}

function drawFielders(ctx, cam, g) {
  const boundary = g.outcome && g.outcome.runs >= 4 && (g.phase === 'shot' || g.phase === 'result');
  const live = g.phase === 'shot' || g.phase === 'result';
  // Fielders stand at their dynamic world positions (see fielding.js).
  const list = g.fielders || [];
  list.forEach((f, i) => {
    const catching = g.catchFielder === i && g.outcome && g.outcome.wicketType === 'caught' && live;
    drawPerson(ctx, cam, f.x, f.z, {
      height: 1.7,
      jersey: f.jersey,
      pants: '#26324a',
      skin: f.skin,
      armsUp: boundary || catching,
    });
  });
  // Keeper (skipped in the behind-batsman camera, where he sits behind the camera line of sight).
  if (g.camera !== 'behind') {
    const ball = g.ball;
    const keeperCatch =
      live &&
      ((ball && ball.mode === 'pass' && !ball.hidden && ball.x < -0.4) ||
        (ball && ball.mode === 'throw' && ball.x < 0) ||
        g.keeperHasBall);
    drawPerson(ctx, cam, KEEPER.x, KEEPER.z, {
      height: KEEPER.height,
      jersey: '#e53935',
      pants: '#26324a',
      skin: '#b97a4a',
      wide: true,
      armsUp: keeperCatch,
    });
  }
}

function drawBowler(ctx, cam, g) {
  if (g.camera === 'bowler') return; // this camera sits behind the bowler
  let x = 21.8;
  if (g.phase === 'runup') {
    const p = clamp(g.phaseTime / g.runupDuration, 0, 1);
    x = 21.8 + (19.3 - 21.8) * (p * p * (3 - 2 * p));
  } else if (g.phase !== 'ready') {
    x = 19.3;
  }
  drawPerson(ctx, cam, x, 0.35, {
    height: 1.82,
    jersey: '#ff8c1a',
    pants: '#f1f1f1',
    skin: '#c98d5b',
    stripe: '#1b8a5a',
    armsUp: g.phase === 'delivery' || g.phase === 'shot',
  });
}

function drawStumps(ctx, cam, g) {
  const bowled = g.outcome && g.outcome.wicketType === 'bowled' && g.stumpsHitAt != null;
  let k = -1;
  let dx = 0;
  if (bowled) {
    k = g.shotAge - g.stumpsHitAt;
    if (k >= 0) dx = 0.32 * Math.exp(-k / 240) * Math.sin(k / 45);
  }
  const xs = WORLD.stumpsX;
  for (const z of [-0.11, 0, 0.11]) {
    const base = cam.project(xs, 0, z + dx * 0.12);
    const top = cam.project(xs + dx * 0.6, 0.72, z + dx * 0.3);
    if (base.depth < 0.3) continue;
    const w = Math.max(2, 0.05 * base.scale);
    ctx.strokeStyle = 'rgba(120,90,50,0.7)';
    ctx.lineWidth = w + 2;
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(top.x, top.y);
    ctx.stroke();
    ctx.strokeStyle = '#f6e7c8';
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(base.x, base.y);
    ctx.lineTo(top.x, top.y);
    ctx.stroke();
  }
  // Bails
  if (!bowled || k < 0) {
    const a = cam.project(xs + dx * 0.6, 0.74, -0.1 + dx * 0.3);
    const b = cam.project(xs + dx * 0.6, 0.74, 0.1 + dx * 0.3);
    if (a.depth > 0.3) {
      ctx.strokeStyle = '#ffe9b8';
      ctx.lineWidth = Math.max(1.5, 0.035 * a.scale);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  } else if (k < 620) {
    const t = k / 1000;
    for (const side of [-1, 1]) {
      const p = cam.project(0.0, 0.74 + 2.6 * t - 0.5 * 9.8 * t * t, side * (0.07 + 0.7 * t));
      if (p.depth < 0.3) continue;
      ctx.fillStyle = '#ffe9b8';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, Math.max(2, 0.05 * p.scale), Math.max(1.2, 0.02 * p.scale), side * t * 8, 0, TAU);
      ctx.fill();
    }
  }
}

function drawBatsman(ctx, cam, g) {
  const wx = 0.5;
  const wz = -0.18;
  drawPerson(ctx, cam, wx, wz, {
    height: 1.72,
    jersey: '#1f6fe0',
    pants: '#f1ead8',
    skin: '#c98d5b',
    stripe: '#ffb300',
    wide: true,
    arms: false,
  });
  drawBat(ctx, cam, g);
  drawBatArms(ctx, cam, wx, wz, g);
}

// Both arms reach for the bat handle and the gloves close around it, so the
// bat is visibly held in the hands through the backlift, swing and follow-through.
function drawBatArms(ctx, cam, wx, wz, g) {
  const feet = cam.project(wx, 0, wz);
  if (feet.depth < 0.5) return;
  const H = 1.72 * feet.scale;
  if (H < 6) return;
  const sw = g.swingInfo;
  const dir = sw ? batDirAt(sw, g.clock - sw.startClock) : REST_DIR;
  const pv = BAT_PIVOT;
  const lower = cam.project(pv.x + dir.x * 0.05, pv.y + dir.y * 0.05, pv.z + dir.z * 0.05);
  const upper = cam.project(pv.x + dir.x * 0.19, pv.y + dir.y * 0.19, pv.z + dir.z * 0.19);
  const shA = cam.project(wx, 1.34, wz - 0.13);
  const shB = cam.project(wx, 1.34, wz + 0.13);
  if (lower.depth < 0.3 || upper.depth < 0.3 || shA.depth < 0.3 || shB.depth < 0.3) return;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#c98d5b';
  ctx.lineWidth = Math.max(2, H * 0.062);
  ctx.beginPath();
  ctx.moveTo(shA.x, shA.y);
  ctx.lineTo(lower.x, lower.y);
  ctx.moveTo(shB.x, shB.y);
  ctx.lineTo(upper.x, upper.y);
  ctx.stroke();
  // Batting gloves gripping the handle.
  ctx.strokeStyle = 'rgba(60,45,30,0.6)';
  for (const h of [lower, upper]) {
    const r = Math.max(2.2, H * 0.05);
    ctx.fillStyle = '#f4f1e6';
    ctx.beginPath();
    ctx.arc(h.x, h.y, r, 0, TAU);
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.25);
    ctx.stroke();
  }
}

function drawBat(ctx, cam, g) {
  const sw = g.swingInfo;
  const dir = sw ? batDirAt(sw, g.clock - sw.startClock) : REST_DIR;
  const pv = BAT_PIVOT;
  const p0 = cam.project(pv.x, pv.y, pv.z);
  if (p0.depth < 0.4) return;
  const mx = pv.x + dir.x * 0.28;
  const my = pv.y + dir.y * 0.28;
  const mz = pv.z + dir.z * 0.28;
  const tx = pv.x + dir.x * BAT.maxR;
  const ty = pv.y + dir.y * BAT.maxR;
  const tz = pv.z + dir.z * BAT.maxR;
  const p1 = cam.project(mx, my, mz);
  const p2 = cam.project(tx, ty, tz);
  ctx.lineCap = 'round';
  // Handle
  ctx.strokeStyle = '#5b3a1e';
  ctx.lineWidth = Math.max(2, 0.042 * p0.scale);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  ctx.stroke();
  // Blade
  ctx.strokeStyle = '#b8915a';
  ctx.lineWidth = Math.max(4, 0.125 * p1.scale);
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();
  ctx.strokeStyle = '#f2d59b';
  ctx.lineWidth = Math.max(3, 0.1 * p1.scale);
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();
  // Sticker stripe near the shoulder of the blade
  ctx.strokeStyle = '#e04f3f';
  ctx.lineWidth = Math.max(2, 0.035 * p1.scale);
  ctx.beginPath();
  ctx.moveTo(p1.x + (p2.x - p1.x) * 0.18, p1.y + (p2.y - p1.y) * 0.18);
  ctx.lineTo(p1.x + (p2.x - p1.x) * 0.3, p1.y + (p2.y - p1.y) * 0.3);
  ctx.stroke();
}

function drawBall(ctx, cam, g) {
  const b = g.ball;
  if (b.hidden || !b || b.mode === 'hidden') return;
  const p = cam.project(b.x, b.y, b.z);
  if (p.depth < 0.45) return;
  const r = clamp(BALL.radius * p.scale * 1.25, 2.8, 38);

  // Shadow on the ground
  const gp = cam.project(b.x, 0, b.z);
  if (gp.depth > 0.45) {
    ctx.save();
    ctx.globalAlpha = clamp(0.3 - b.y * 0.04, 0.06, 0.3);
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(gp.x, gp.y, r * (1.3 + Math.min(b.y, 3) * 0.25), r * 0.42, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Trail
  const trail = b.trail;
  for (let i = 0; i < trail.length - 1; i++) {
    const q = cam.project(trail[i].x, trail[i].y, trail[i].z);
    if (q.depth < 0.45) continue;
    const k = (i + 1) / trail.length;
    ctx.save();
    ctx.globalAlpha = 0.22 * k;
    ctx.fillStyle = '#ffb703';
    ctx.beginPath();
    ctx.arc(q.x, q.y, clamp(BALL.radius * q.scale, 2, 30) * 0.7 * k, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Ball
  ctx.fillStyle = '#d32f2f';
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, r * 0.2);
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.7, -0.9 + g.clock / 90, 0.9 + g.clock / 90);
  ctx.stroke();
}

/* ------------------------------- Debug --------------------------------- */

function drawDebug(ctx, w, h, cam, g, hz) {
  const b = g.ball;
  const sw = g.swingInfo;
  const dir = sw ? batDirAt(sw, g.clock - sw.startClock) : REST_DIR;

  // Bat collision region (capsule) and blade centreline.
  const seg = bladeSegment(BAT_PIVOT, dir);
  const a = cam.project(seg.a.x, seg.a.y, seg.a.z);
  const c = cam.project(seg.b.x, seg.b.y, seg.b.z);
  if (a.depth > 0.4 && c.depth > 0.4) {
    const avg = (a.scale + c.scale) / 2;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,0,255,0.28)';
    ctx.lineWidth = 2 * (BAT.halfWidth + BALL.radius) * avg;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,60,255,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(c.x, c.y);
    ctx.stroke();
    ctx.restore();
  }

  // Hit zone markers on the ball's contact height.
  for (const [label, x] of [
    ['IN', BALL.hitFront],
    ['OUT', BALL.hitBack],
  ]) {
    const p = cam.project(x, BALL.contactY, 0);
    if (p.depth < 0.4) continue;
    ctx.strokeStyle = 'rgba(60,255,120,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 8);
    ctx.lineTo(p.x, p.y + 8);
    ctx.stroke();
    ctx.fillStyle = 'rgba(60,255,120,0.95)';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, p.x, p.y - 12);
  }

  // Ball collision circles (ball radius + bat half width clearance).
  if (!b.hidden) {
    const p = cam.project(b.x, b.y, b.z);
    if (p.depth > 0.4) {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(0,255,255,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (BALL.radius + BAT.halfWidth) * p.scale, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(0,220,255,1)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, BALL.radius * p.scale, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  // Contact point marker
  if (g.contact) {
    const cp = g.contact.position;
    const p = cam.project(cp.x, cp.y, cp.z);
    if (p.depth > 0.4) {
      ctx.strokeStyle = '#ffe600';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10, 0, TAU);
      ctx.moveTo(p.x - 14, p.y);
      ctx.lineTo(p.x + 14, p.y);
      ctx.moveTo(p.x, p.y - 14);
      ctx.lineTo(p.x, p.y + 14);
      ctx.stroke();
      ctx.fillStyle = '#ffe600';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`CONTACT r=${g.contact.r.toFixed(2)}m`, p.x + 14, p.y - 10);
    }
  }

  // Timing indicator bar (screen space, bottom-left of the stage).
  const W = TIMING_WINDOWS;
  const total = W.early + W.late;
  const barW = clamp(w * 0.42, 150, 260);
  const x0 = 12;
  const y0 = h - 26;
  ctx.save();
  ctx.fillStyle = 'rgba(8,14,24,0.78)';
  rr(ctx, x0 - 6, y0 - 20, barW + 12, 34, 8);
  ctx.fill();
  const bandX = (ms) => x0 + ((ms + W.early) / total) * barW;
  const bands = [
    [-W.early, -W.good, '#ff8a3d'],
    [-W.good, -W.perfect, '#ffd166'],
    [-W.perfect, W.perfect, '#4ade80'],
    [W.perfect, W.good, '#ffd166'],
    [W.good, W.late, '#f87171'],
  ];
  for (const [from, to, color] of bands) {
    ctx.fillStyle = color;
    ctx.fillRect(bandX(from), y0, bandX(to) - bandX(from), 8);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x0, y0, barW, 8);
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#dbe7f5';
  if (sw && sw.pressDiff != null) {
    const px = bandX(clamp(sw.pressDiff, -W.early, W.late));
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, y0 - 4);
    ctx.lineTo(px, y0 + 12);
    ctx.stroke();
    ctx.fillText(`${sw.timing.toUpperCase()} ${sw.pressDiff > 0 ? '+' : ''}${Math.round(sw.pressDiff)}ms`, x0, y0 - 6);
  } else {
    ctx.fillText('no swing yet', x0, y0 - 6);
  }
  ctx.restore();

  // Debug tag
  ctx.fillStyle = 'rgba(8,14,24,0.78)';
  rr(ctx, x0 - 6, 8, 118, 20, 6);
  ctx.fill();
  ctx.fillStyle = '#7dd3fc';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('DEBUG · COLLISION', x0, 22);
  void hz;
}

export function drawScene(ctx, w, h, g) {
  const cam = createCamera(g.camera, w, h);
  const hz = clamp(cam.horizonY, h * 0.05, h * 0.78);
  const t = g.clock / 1000;
  ctx.clearRect(0, 0, w, h);
  drawSky(ctx, w, h, hz, t);
  drawSkyline(ctx, w, hz, h, cam.yaw);
  drawGround(ctx, w, h, hz);
  drawPitch(ctx, cam);
  drawBoundary(ctx, cam);
  drawFielders(ctx, cam, g);
  drawBowler(ctx, cam, g);
  drawStumps(ctx, cam, g);
  drawBatsman(ctx, cam, g);
  drawBall(ctx, cam, g);
  if (g.debug) drawDebug(ctx, w, h, cam, g, hz);
}
