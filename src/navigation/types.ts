export type RootStackParamList = {
  Login: undefined;
  Dashboard: undefined;
  MatchList: { openMatchId?: string } | undefined;
  PlayerEvaluation: {
    /** Bestehenden Bericht direkt laden (nötig bei Berichten ohne Spiel) */
    evaluationId?: string;
    matchId?: string;
    matchName?: string;
    matchDate?: string;
    matchArt?: string;
    matchZeit?: string;
    fussballDeUrl?: string;
    mannschaft?: string;
    playerName?: string;
    playerNumber?: string;
    playerPosition?: string;
    playerBirthYear?: string;
  };
  Watchlist: { tab?: 'watchlist' | 'ziel' | 'beobachtet' | 'scouts' } | undefined;
  Sportstipendium: undefined;
  Suchmaschine: { mode?: 'topscorer' } | undefined; // mode topscorer = Topscorer-Liste (Kachel im Dashboard)
};
