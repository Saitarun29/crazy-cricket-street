export default function GameOverScreen({ result, onRestart, onHome }) {
  const { runs, wickets, ballsFaced, fours, sixes, allOut, isNewBest } = result;
  return (
    <main className="screen over-screen">
      <div className="over-card">
        {isNewBest && <div className="new-best">NEW PERSONAL BEST!</div>}
        <p className="over-kicker">{allOut ? 'ALL OUT!' : 'INNINGS OVER!'}</p>
        <div className="over-score">
          {runs}
          <span>/{wickets}</span>
        </div>
        <p className="over-sub">from {ballsFaced} balls</p>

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
