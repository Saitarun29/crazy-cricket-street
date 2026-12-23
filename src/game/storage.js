// Personal best score, saved in LocalStorage.
const KEY = 'crazy-cricket-street:best';

export function loadBest() {
  try {
    const raw = localStorage.getItem(KEY);
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

export function saveBest(value) {
  try {
    localStorage.setItem(KEY, String(Math.floor(value)));
  } catch {
    // Storage can be blocked (private mode). The game still works without it.
  }
}
