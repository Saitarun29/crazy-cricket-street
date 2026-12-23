export default function Leaderboard({ entries, highlight = '', compact = false, emptyText = 'No scores yet. Be the first!' }) {
  if (!entries || entries.length === 0) return <p className="lb-empty">{emptyText}</p>;
  const hi = highlight.trim().toLowerCase();
  return (
    <ol className={`lb-list${compact ? ' is-compact' : ''}`}>
      {entries.map((e) => {
        const me = hi && String(e.name).trim().toLowerCase() === hi;
        const meta = [e.sixes ? `${e.sixes}×6` : '', e.fours ? `${e.fours}×4` : ''].filter(Boolean).join(' ');
        return (
          <li key={`${e.rank}-${e.name}`} className={`lb-row${e.rank <= 3 ? ' is-top' : ''}${me ? ' is-me' : ''}`}>
            <span className="lb-rank">{e.rank}</span>
            <span className="lb-name">{e.name}</span>
            <span className="lb-meta">{meta}</span>
            <strong className="lb-score">{e.score}</strong>
          </li>
        );
      })}
    </ol>
  );
}
