// src/components/useShots.js
// The shots for GAA Analysis (when opened from Player Data or Team Data), Team Details and the player page, limited to what you're allowed to see:
// - in a club: the club's games (analysts can also open their own)
// - signed in, no club, nothing saved: the example season
// - no club yet, but you have saved games: your own games
// Only the admin can load the public dataset.
// Pass the userId and gameIds that Player Data or Team Data sent. If they aren't games you can see
// (or the page was opened from a link), you get all of the games you can see instead.
import { useEffect, useMemo, useState } from 'react';
import { useAnalysisData, useClub } from './ClubContext';
import { DEFAULT_USER_ID, cleanGameName, loadShots, resolveSource } from './shotScoring';

const shotsOf = (games) => games.flatMap((g) => (g.gameData || []).map((shot) => ({
  ...shot,
  _gameId: g.gameId,
  gameId: g.gameId,
  gameName: g.gameName || cleanGameName(g.gameId),
  matchDate: shot.matchDate || g.matchDate || null,
})));

export default function useShots({ userId = null, gameIds = null, skip = false } = {}) {
  const uid = useClub().user?.uid || null;
  const { datasets, loading: dataLoading, fromClub, isExample = false } = useAnalysisData();
  const [result, setResult] = useState({ shots: [], loading: true, error: null, replaced: false });

  // Club and example games are already loaded and carry their shots
  const localGames = useMemo(
    () => (fromClub || isExample ? Object.values(datasets || {}).flatMap((d) => d.games || []) : null),
    [fromClub, isExample, datasets]
  );

  useEffect(() => {
    if (skip) return undefined;
    if (!uid || dataLoading) { setResult((r) => ({ ...r, loading: true })); return undefined; }
    let cancelled = false;
    const load = async () => {
      const asked = gameIds || [];
      if (uid === DEFAULT_USER_ID && (asked.length || !localGames)) {
        const src = await resolveSource({ userId, gameIds });
        return { shots: await loadShots(src.userId, src.gameIds), replaced: false };
      }
      const found = (localGames || []).filter((g) => asked.includes(g.gameId));
      if (found.length) return { shots: shotsOf(found), replaced: false };
      if (asked.length && userId === uid && !asked.some((id) => String(id).includes('/'))) {
        return { shots: await loadShots(uid, asked), replaced: false };
      }
      const replaced = asked.length > 0;
      if (localGames) return { shots: shotsOf(localGames), replaced };
      const src = await resolveSource({ userId: uid });
      return { shots: await loadShots(src.userId, src.gameIds), replaced };
    };
    setResult((r) => ({ ...r, loading: true }));
    load()
      .then((r) => { if (!cancelled) setResult({ ...r, loading: false, error: null }); })
      .catch((e) => { if (!cancelled) setResult({ shots: [], loading: false, error: e.message, replaced: false }); });
    return () => { cancelled = true; };
  }, [uid, dataLoading, localGames, userId, gameIds, skip]);

  return { ...result, isExample };
}
