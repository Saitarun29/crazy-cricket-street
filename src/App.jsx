import { useCallback, useRef, useState } from 'react';
import StartScreen from './components/StartScreen.jsx';
import GameScreen from './components/GameScreen.jsx';
import GameOverScreen from './components/GameOverScreen.jsx';
import { loadBest, saveBest } from './game/storage.js';

export default function App() {
  const [screen, setScreen] = useState('start');
  const [best, setBest] = useState(loadBest);
  const [result, setResult] = useState(null);
  const [gameId, setGameId] = useState(0);
  const bestRef = useRef(best);
  bestRef.current = best;

  const startGame = useCallback(() => {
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

  return (
    <div className={`app screen-${screen}`}>
      {screen === 'start' && <StartScreen best={best} onStart={startGame} />}
      {screen === 'play' && <GameScreen key={gameId} best={best} onEnd={handleEnd} />}
      {screen === 'over' && result && <GameOverScreen result={result} onRestart={startGame} onHome={goHome} />}
    </div>
  );
}
