export default function StartScreen({ best, onStart }) {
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

        {best > 0 && (
          <div className="best-badge">
            PERSONAL BEST <strong>{best}</strong>
          </div>
        )}

        <button className="btn-primary" type="button" onClick={onStart}>
          ▶ START MATCH
        </button>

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
      </div>
    </main>
  );
}
