# Crazy Cricket Street

A fast, browser-based arcade game about Indian street cricket batting. You get 30 balls and 3 wickets. Time your swing, pick a shot, and score as many runs as you can.

**Play online:** https://saitarun29.github.io/crazy-cricket-street/

Every push to `main` runs the tests, builds the game and deploys it to GitHub Pages (`.github/workflows/deploy.yml`). The same repository can be imported into Vercel with no changes: framework preset Vite, build command `npm run build`, output directory `dist`.

The shared leaderboard API (Cloudflare Worker + D1 database, code in `api/`) runs at https://crazy-cricket-street-oepd4m.freebuff.site. Its URL is set in `.env.production` (`VITE_LEADERBOARD_BASE`). The same site also serves the game itself.

Built with React, Vite, plain JavaScript, HTML Canvas and CSS. No backend, no external APIs, no database, no paid dependencies, no 3D engine.

## Run it

```bash
npm install
npm run dev       # start the dev server (http://localhost:5173)
npm run build     # production build into dist/
npm run preview   # serve the production build
npm test          # run the logic, physics and camera tests (node --test)
```

## How to play

Each delivery: the bowler runs in, the ball is released, you swing, the bat meets the ball (or misses), and the ball is resolved. The ball gets faster with every delivery (980 ms down to 680 ms release-to-bat time).

### Desktop

| Key | Action |
| --- | --- |
| `Space` | Swing the bat |
| `←` | Left shot |
| `↓` | Straight shot (also the default when no direction is pressed) |
| `→` | Right shot |
| `C` | Switch camera (applies from the next ball) |
| `D` | Toggle the collision debug overlay |

### Mobile

- On a phone or tablet there are no direction buttons. **Swipe on the pitch**:
  - drag **left** → the ball goes left,
  - drag **right** → the ball goes right,
  - drag **up** (or any mostly vertical swipe) → straight down the ground.
- The bat swings the moment the finger crosses the drag distance (22 px), so time the swipe like a swing. A round arrow follows your finger and lights up when the shot is locked in.
- **Tap** the pitch to play a straight shot.
- Use the **CAMERA** bar to change the view and **DBG** for the debug overlay.
- Page scrolling and zoom are blocked while you play. The direction resets to straight after every ball.

Drag swipes and desktop keys both go through the same action function (`src/game/input.js`), so both use identical game logic. On a desktop or laptop (mouse or trackpad) the LEFT / STRAIGHT / RIGHT / BAT buttons are still shown.

## Batting and collision

The bat and ball live in one world coordinate system (metres): `x` runs along the pitch from the batting stumps (0) toward the bowler (20.12), `y` is height, `z` is lateral. Cameras only project these world points to the screen; they never change the physics.

- **Ball:** moves along a fixed world path (release → pitch → contact plane → keeper) over the current delivery time.
- **Bat:** a capsule from the hands to the bat tip (length 0.85 m, half width 0.065 m) rotating through the swing in world space.
- **Contact:** when you press, the bat sweeps onto the ball. Contact is resolved in world space with the ball radius and bat width: the blade must actually overlap the ball at the ball's real position for that moment. The blade is then animated to be pointing at that ball position at the contact time, so the bat visibly meets the ball.
- **Hit zone:** the ball can only be struck while its centre `x` is between 0.42 m and 1.15 m (ahead of the stumps). Early swings are anchored to the front of that zone. Once the ball has passed it, the bat cannot reach it (LATE, no contact).
- **No tunneling / no double hits:** the ball is resolved once per delivery, at the first contact time or when it reaches the keeper line. After contact the ball switches to a 3D flight (velocity, gravity, bounce) and runs/wickets are applied exactly once.

### Timing windows

`pressDiff = pressTime - idealPressTime`, where `idealPressTime = travelTime - 45 ms`. All numbers are in `src/game/config.js` (`TIMING_WINDOWS`) and can be tuned.

| pressDiff | Feedback | Result |
| --- | --- | --- |
| `-45 … +45 ms` (and within bat reach) | **PERFECT HIT** | Bat meets ball at the contact plane. 4 or 6 runs. |
| `-120 … -46 ms` | **GOOD HIT** | Contact at the front of the hit zone. 1, 2, 3 or 4 runs. |
| `+46 … +120 ms` (ball already past reach) | **LATE** | Bat arrives after the ball. 0 or 1 run, or bowled. |
| `-380 … -121 ms` | **EARLY** | Bat reaches out at the front of the hit zone. 0, 1 or 2 runs, or caught. |
| `+121 … +300 ms` | **LATE** | Ball beat the bat. 0 or 1 run, or bowled. |
| No swing, or beyond the windows | **MISS** (`NO SHOT`, `TOO EARLY` air swing, `TOO LATE`) | Dot ball, or bowled. |

The match ends after 30 balls or 3 wickets. Your best score is saved in LocalStorage (`crazy-cricket-street:best`).

## Dynamic fielding and catching

The four fielders are not static (`src/game/fielding.js`). The game reads your last eight shots:

- keep hitting to one side → the field packs that side (`PACKING THE RIGHT` / `PACKING THE LEFT`);
- keep hitting fours and sixes → fielders drop back (`DEEP SWEEPERS`); with a side bias it becomes a `LEFT/RIGHT DEEP TRAP`;
- keep getting dot balls and singles → the field comes up (`ATTACKING RING`);
- otherwise the field stays balanced.

The current plan is shown as `FIELD · …` on the pitch. When the plan changes, the fielders walk to their new spots while the next ball is on its way (3 m/s) and a short message tells you `Field changes: …`. Fielding never changes the collision or the score.

### Ball physics in the field

Hit balls use real ground physics (`src/game/fielding.js`, `src/game/GameSession.js`):

- gravity pulls the ball down; a hard landing bounces (vertical speed × 0.38, ground speed × 0.68); rolling friction then slows it at 5 m/s² until it stops;
- a chalk boundary line marks the ground: `x = 20.5 m` at the far end and `z = ±10.5 m` on the sides;
- **0–3 runs**: a ground shot. The launch speed is solved by bisection so the ball stops 4.6–8.6 m from the bat, inside the line. The nearest fielder sprints after it (5.2 m/s), collects it when it is low and within 0.8 m, holds it for 0.26 s and throws it back to the keeper. The keeper takes the throw in his raised gloves;
- **4**: a low, hard hit that bounces once and rolls over the boundary. A fielder races to the rope beside the path of the ball, but it beats him;
- **6**: a lofted hit that clears the boundary in the air; a fielder runs to the rope and watches it go;
- **Caught**: an early shot goes up as a skier toward the best-placed fielder. He runs in 2 m toward the bat and takes the ball overhead at 1.72 m after 0.68 s. The ball stays in his raised hands while the wicket is counted.

The shot phase lasts until the fielding is done, then the result is shown. A pass to the keeper or a bowled ball is unchanged.

Hands and gear are drawn at the ball:

- the batsman's arms and batting gloves hold the bat handle through the backlift, swing and follow-through;
- the keeper takes every ball that beats the bat in his raised gloves, and the ball stays there;
- a bowled ball stops at the stumps;

## Nickname and leaderboard

- On the start screen you type a nickname (2 to 14 letters). It is remembered on your device (`crazy-cricket-street:nickname`).
- The start screen shows the top 5 players and how many people have played.
- When an innings ends, the score is sent to the shared leaderboard. The game over screen shows your rank, for example `You are #3 of 42 on the leaderboard`, and the top 10 with your own row highlighted.
- One row is kept per nickname (case-insensitive). A better score replaces your old one; a lower score leaves it alone but still counts as a game played.
- The board shows your best score, your sixes and fours.
- If the leaderboard server cannot be reached, the game still works: your personal best stays on your device and the screens say that the leaderboard is offline.

### Leaderboard API (`api/`)

`api/worker.js` is a Cloudflare Worker. It serves the built game from the `ASSETS` binding and answers `/api/leaderboard` from a D1 database (`DB` binding):

- `GET /api/leaderboard` returns the top 20: `{ entries: [{ rank, name, score, fours, sixes, balls, games }], total }`.
- `POST /api/leaderboard` with `{ name, score, fours, sixes, balls }` stores the innings and returns `{ ok, improved, rank, total, best }`.
- The server validates everything: nickname rules, whole numbers, at most 30 balls and 180 runs, and that the score is possible from the fours, sixes and balls given.
- Pure rules live in `api/leaderboard.js` and are unit tested in `api/leaderboard.test.js`. `api/wrangler.toml` runs the worker locally with `npx wrangler dev --config api/wrangler.toml` (local D1).
- Deploying: `deploy.json` is the manifest for the hosted site (worker modules plus `dist` assets). A local or different-host frontend can point to another API with `VITE_LEADERBOARD_BASE`.

## Cameras

Four selectable cameras, all built on the same Canvas 2D renderer with a small perspective projection (`src/game/camera.js`):

| Mode | View |
| --- | --- |
| **BEHIND** | Over the batsman's shoulder, looking down the pitch at the bowler. Default on portrait phones. |
| **SIDE** | Classic side-on view of the pitch from the off side. Default on desktop and landscape. |
| **BOWLER** | Behind the bowler's end, looking at the batsman. |
| **TV** | Elevated broadcast-style diagonal view. |

Use the **CAMERA** bar (or `C`). Switching during a live delivery is queued: the label shows `CAMERA · NEXT BALL` and the new view is applied at the start of the next delivery, so the score, wickets, ball and swing are never disturbed. Switching while the bowler waits applies at once. Frame width and distance are fitted for each mode so the batsman, bat and contact point stay on screen on wide and tall canvases.

## Debug overlay

Press `DBG` (or `D`) to toggle. It draws:

- the ball's collision circle (solid) and clearance circle (dashed, ball radius + bat half width),
- the bat collision capsule and blade centreline,
- the hit zone markers (`IN` / `OUT`),
- the contact point with the blade radius (`CONTACT r=…m`),
- a timing bar showing the timing bands and the marker for the current press.

It is off by default. To remove it from a build, set `DEBUG_TOOLS = false` in `src/game/config.js`: this hides the `DBG` button and stops the overlay from being drawn.

## Project structure

```
index.html
src/
  main.jsx                  React entry point
  App.jsx                   Screen routing: start, play, over
  index.css                 All styles (responsive, mobile controls, camera bar, leaderboard)
  components/
    Leaderboard.jsx         Top players list (start and game over screens)
    StartScreen.jsx         Title, how to play, personal best
    GameScreen.jsx          HUD, camera bar, canvas loop, keyboard and touch controls
    GameOverScreen.jsx      Final score, stats, leaderboard submit, restart
  game/
    config.js               World dimensions, timing windows, swing timing, debug flag
    engine.js               Pure rules: timing classification, shot outcomes, ball speed
    physics.js              World-space ball path, bat capsule, contact resolution, swing animation
    camera.js               Four camera definitions and world -> screen projection
    input.js                Keyboard, touch button and drag-swipe actions (shared logic)
    fielding.js             Dynamic field plans, ground physics, boundary, chase, throw and catch helpers
    GameSession.js          Match state machine, ball flight, fielding, camera queue, scoring
    scene.js                Canvas rendering through the active camera + debug overlay
    utils.js                Shared drawing helpers
    storage.js              LocalStorage personal best
    leaderboard.js          Leaderboard API client, nickname save/load
    engine.test.js          Rules, session, inputs, 3 wickets, 30 balls, no double scoring
    physics.test.js         Ball path, bat-ball collision, timing cases, ball speeds, cameras, aspect ratios
    fielding.test.js        Drag-swipe input, field plans, ground physics, chase and throw, boundary, catch in hands, keeper takes the ball
    leaderboard.test.js     API client, nickname rules, offline handling
api/
  worker.js                 Cloudflare Worker: static assets + /api/leaderboard
  leaderboard.js            Nickname and innings validation rules (shared with the client)
  leaderboard.test.js       Server rule tests
  wrangler.toml             Local dev config for wrangler (local D1)
deploy.json                 Manifest for deploying the worker + dist assets to Freebuff Sites
site.json                   Hosted site id and URLs
```

## Notes

- All visuals are original Canvas drawings. No image assets are used.
- Collision numbers are computed in metres and do not depend on canvas size, device pixel ratio or camera mode.
- In the `dev` server only, `window.__ccsSession` exposes the running session for manual testing; production builds do not include it.
