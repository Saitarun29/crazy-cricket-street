// Cameras: pure world -> screen projection. Cameras never change gameplay physics.

export const CAMERA_LIST = Object.freeze([
  { id: 'behind', label: 'BEHIND' },
  { id: 'side', label: 'SIDE' },
  { id: 'bowler', label: 'BOWLER' },
  { id: 'broadcast', label: 'TV' },
]);

export const CAMERA_MODES = Object.freeze(CAMERA_LIST.map((c) => c.id));
export const DEFAULT_CAMERA = 'side';

// pos / target in world metres. targetDist and fitWidth keep the action framed
// on narrow (phone) and wide (desktop) canvases.
export const CAMERAS = Object.freeze({
  behind: { pos: [-5.8, 3.0, 2.8], target: [6.0, 1.25, -0.2], fov: 50, targetDist: 12.1, fitWidth: 9.8 },
  side: { pos: [8.2, 2.3, 14.0], target: [8.4, 1.0, 0], fov: 38, targetDist: 14.2, fitWidth: 23 },
  bowler: { pos: [25.5, 2.6, -0.4], target: [0.6, 0.9, 0], fov: 26, targetDist: 25.2, fitWidth: 4.6 },
  broadcast: { pos: [10, 7, 15.5], target: [8, 2.4, 0], fov: 40, targetDist: 17.0, fitWidth: 21 },
});

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export function createCamera(mode, w, h) {
  const safeMode = CAMERAS[mode] ? mode : DEFAULT_CAMERA;
  const cfg = CAMERAS[safeMode];
  const pos = cfg.pos;
  const f = norm(sub(cfg.target, pos));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f); // already unit length because f and r are unit and orthogonal
  const tanHalf = Math.tan((cfg.fov * Math.PI) / 360) || 1;
  const fpx = Math.min((0.5 * h) / tanHalf, (w * cfg.targetDist) / cfg.fitWidth);
  const fh = Math.hypot(f[0], f[2]) || 1e-6;
  const horizonY = h / 2 + (f[1] / fh) * fpx;
  const yaw = Math.atan2(f[2], f[0]);
  const halfW = w / 2;
  const halfH = h / 2;

  return {
    mode: safeMode,
    w,
    h,
    fpx,
    pos,
    f,
    r,
    u,
    horizonY,
    yaw,
    project(x, y, z) {
      const dx = x - pos[0];
      const dy = y - pos[1];
      const dz = z - pos[2];
      const depth = dx * f[0] + dy * f[1] + dz * f[2];
      const scale = fpx / Math.max(depth, 0.001);
      return {
        x: halfW + (dx * r[0] + dy * r[1] + dz * r[2]) * scale,
        y: halfH - (dx * u[0] + dy * u[1] + dz * u[2]) * scale,
        depth,
        scale,
      };
    },
  };
}
