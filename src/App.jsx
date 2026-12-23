import { useCallback, useRef, useState } from 'react';
import StartScreen from './components/StartScreen.jsx';
import GameScreen from './components/GameScreen.jsx';
import GameOverScreen from './components/GameOverScreen.jsx';
import { loadBest, saveBest } from './game/storage.js';
import { loadNickname, saveNickname } from './game/leaderboard.js';

export default function App() {
  const [screen, setScreen] = useState('start');
  const [best, setBest] = useState(loadBest);
  const [nickname, setNickname] = useState(loadNickname);
  const [result, setResult] = useState(null);
  const [gameId, setGameId] = useState(0);
  const bestRef = useRef(best);
  bestRef.current = best;

  const startGame = useCallback((name) => {
    if (typeof name === 'string' && name.trim()) setNickname(saveNickname(name));
    setGameId((n) => n + 1);
    setResult(null);
    setScreen('play');
  }, []);

  const handleEnd = useCallback((res) => {
    const prevBest = bestRef.current;
    const newBest = Math.max(prevBest, res.runs);
    const isNewBest = res.runs > prevBest;
    if (isNewBest) {
      saveBest(newBest);
      setBest(newBest);
    }
    setResult({ ...res, best: newBest, isNewBest });
    setScreen('over');
  }, []);

  const goHome = useCallback(() => setScreen('start'), []);
  const restart = useCallback(() => startGame(), [startGame]);

  return (
    <div className={`app screen-${screen}`}>
      {screen === 'start' && <StartScreen best={best} initialNickname={nickname} onStart={startGame} />}
      {screen === 'play' && <GameScreen key={gameId} best={best} onEnd={handleEnd} />}
      {screen === 'over' && result && (
        <GameOverScreen result={result} nickname={nickname} onRestart={restart} onHome={goHome} />
      )}
    </div>
  );
}
