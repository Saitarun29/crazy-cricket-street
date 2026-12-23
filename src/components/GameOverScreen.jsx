import { useEffect, useState } from 'react';
import Leaderboard from './Leaderboard.jsx';
import { fetchLeaderboard, submitScore } from '../game/leaderboard.js';

// React StrictMode runs mount effects twice in development. Share one in-flight
// submit so a score is never posted twice.
let lastSubmit = null;
function submitOnce(innings) {
  const key = JSON.stringify(innings);
  if (!lastSubmit || lastSubmit.key !== key) {
    const promise = submitScore(innings).then(
      (r) => ({ state: 'ok', rank: r.rank, total: r.total, best: r.best, improved: r.improved }),
      () => ({ state: 'offline' })
    );
    lastSubmit = { key, promise };
  }
  return lastSubmit.promise;
}

export default function GameOverScreen({ result, nickname, onRestart, onHome }) {
  const { runs, wickets, ballsFaced, fours, sixes, allOut, isNewBest } = result;
  const [saved, setSaved] = useState({ state: 'saving' });
  const [board, setBoard] = useState({ state: 'loading', entries: [], total: 0 });

  useEffect(() => {
    let alive = true;
    (async () => {
      let save = { state: 'offline' };
      if (nickname) save = await submitOnce({ name: nickname, score: runs, fours, sixes, balls: ballsFaced });
      let b = { state: 'offline', entries: [], total: 0 };
      try {
        const d = await fetchLeaderboard({ limit: 10 });
        b = { state: 'ok', entries: d.entries, total: d.total };
      } catch {
        b = { state: 'offline', entries: [], total: 0 };
      }
      if (alive) {
        setSaved(save);
        setBoard(b);
      }
    })();
    return () => {
      alive = false;
    };
  }, [nickname, runs, fours, sixes, ballsFaced]);

  return (
    <main className="screen over-screen">
      <div className="over-card">
        {isNewBest && <div className="new-best">NEW PERSONAL BEST!</div>}
        <p className="over-kicker">{allOut ? 'ALL OUT!' : 'INNINGS OVER!'}</p>
        <div className="over-score">
          {runs}
          <span>/{wickets}</span>
        </div>
        <p className="over-sub">
          from {ballsFaced} balls{nickname ? ` · ${nickname}` : ''}
        </p>

        <div className="over-stats">
          <div>
            <span>FOURS</span>
            <strong>{fours}</strong>
          </div>
          <div>
            <span>SIXES</span>
            <strong>{sixes}</strong>
          </div>
          <div>
            <span>BEST</span>
            <strong>{result.best}</strong>
          </div>
        </div>

        <p className="lb-status" aria-live="polite">
          {saved.state === 'saving'
            ? 'Saving your score…'
            : saved.state === 'ok'
              ? saved.improved
                ? `New best for ${nickname}! You are #${saved.rank} of ${saved.total} on the leaderboard.`
                : `Your best ${saved.best} stays on the board. You are #${saved.rank} of ${saved.total}.`
              : 'Leaderboard is offline right now. Your score is saved on this device.'}
        </p>

        <section className="lb-card" aria-label="Leaderboard">
          <h2>
            LEADERBOARD{board.state === 'ok' && board.total > 0 ? <span> · TOP {Math.min(board.entries.length, board.total)} OF {board.total}</span> : null}
          </h2>
          {board.state === 'loading' ? (
            <p className="lb-empty">Loading…</p>
          ) : board.state === 'offline' ? (
            <p className="lb-empty">Could not load the leaderboard.</p>
          ) : (
            <Leaderboard entries={board.entries} highlight={nickname} emptyText="No scores yet." />
          )}
        </section>

        <div className="over-actions">
          <button className="btn-primary" type="button" onClick={onRestart}>
            PLAY AGAIN
          </button>
          <button className="btn-secondary" type="button" onClick={onHome}>
            HOME
          </button>
        </div>
      </div>
    </main>
  );
}
