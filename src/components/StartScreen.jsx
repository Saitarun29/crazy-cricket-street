import { useEffect, useState } from 'react';
import Leaderboard from './Leaderboard.jsx';
import { NICKNAME_MAX, cleanNickname, fetchLeaderboard } from '../game/leaderboard.js';

export default function StartScreen({ best, onStart, initialNickname = '' }) {
  const [nick, setNick] = useState(initialNickname);
  const [board, setBoard] = useState({ state: 'loading', entries: [], total: 0 });

  useEffect(() => {
    let alive = true;
    fetchLeaderboard({ limit: 5 })
      .then((d) => {
        if (alive) setBoard({ state: 'ok', entries: d.entries, total: d.total });
      })
      .catch(() => {
        if (alive) setBoard({ state: 'offline', entries: [], total: 0 });
      });
    return () => {
      alive = false;
    };
  }, []);

  const clean = cleanNickname(nick);
  const submit = (e) => {
    e.preventDefault();
    if (clean) onStart(clean);
  };

  return (
    <main className="screen start-screen">
      <div className="start-card">
        <p className="start-kicker">30 BALLS · 3 WICKETS · ONE DUSTY STREET</p>
        <h1 className="start-title">
          <span className="t-crazy">CRAZY</span>
          <span className="t-cricket">CRICKET</span>
          <span className="t-street">STREET</span>
        </h1>
        <p className="start-tag">Time the swing. Pick your shot. Smash the ball into the neighbours' rooftops.</p>

        <form className="nick-form" onSubmit={submit}>
          <label htmlFor="nick">YOUR NICKNAME</label>
          <input
            id="nick"
            className="nick-input"
            name="nickname"
            type="text"
            maxLength={NICKNAME_MAX}
            autoComplete="nickname"
            autoCapitalize="words"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="e.g. Bunty"
            value={nick}
            onChange={(e) => setNick(e.target.value)}
          />
          <button className="btn-primary" type="submit" disabled={!clean}>
            ▶ START MATCH
          </button>
          <p className="nick-hint">
            {clean ? 'Your best score goes on the leaderboard.' : 'Type a nickname (2 to 14 letters) to play.'}
          </p>
        </form>

        {best > 0 && (
          <div className="best-badge">
            PERSONAL BEST <strong>{best}</strong>
          </div>
        )}

        <div className="howto">
          <div className="howto-col">
            <h2>Desktop</h2>
            <p>
              <kbd>Space</kbd> to swing the bat
            </p>
            <p>
              <kbd>←</kbd> left · <kbd>↓</kbd> straight · <kbd>→</kbd> right
            </p>
            <p>No direction pressed means a straight shot.</p>
          </div>
          <div className="howto-col">
            <h2>Mobile</h2>
            <p>
              Swipe <strong>←</strong> left, <strong>↑</strong> straight or <strong>→</strong> right on the pitch to bat.
            </p>
            <p>Tap the pitch to play a straight shot.</p>
            <p>Time the swipe when the ball reaches you.</p>
          </div>
        </div>

        <div className="scoring">
          <span>
            <b>PERFECT</b> 4 or 6
          </span>
          <span>
            <b>GOOD</b> 1 to 4
          </span>
          <span>
            <b>EARLY</b> 0 to 2 or caught
          </span>
          <span>
            <b>LATE</b> dot ball or bowled
          </span>
          <span>
            <b>MISS</b> dot ball or bowled
          </span>
        </div>

        <section className="lb-card" aria-label="Top players">
          <h2>
            TOP PLAYERS
            {board.state === 'ok' && board.total > 0 ? <span> · {board.total} played</span> : null}
          </h2>
          {board.state === 'loading' ? (
            <p className="lb-empty">Loading…</p>
          ) : board.state === 'offline' ? (
            <p className="lb-empty">Leaderboard is offline right now. Your personal best is saved on this device.</p>
          ) : (
            <Leaderboard entries={board.entries} highlight={clean} emptyText="No scores yet. Be the first on the board!" />
          )}
        </section>
      </div>
    </main>
  );
}
