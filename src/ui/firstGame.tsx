// Option « première partie » : une initiation jouée avant la partie, puis le
// terminal accompagne les débutants jusqu’au bout (pas seulement la première
// manche). Chaque explication arrive une seule fois, au moment où la chose se
// produit pour la première fois. Jamais de mot-clé ni de chiffre de code dans
// ces textes : ils restent lisibles par toute la table.

import { createContext } from "preact";
import { useContext } from "preact/hooks";
import { type GameState, type TeamId, currentRound, interceptionAllowed, otherTeam, sameCode } from "../game/rules";

export interface FirstGame {
  /** Partie de débutants en cours. */
  on: boolean;
  /** Le guide est coupé par les joueurs : la partie redevient normale. */
  end: () => void;
}

const FirstGameContext = createContext<FirstGame>({ on: false, end: () => {} });
export const FirstGameProvider = FirstGameContext.Provider;
export const useFirstGame = () => useContext(FirstGameContext);

// ---------------------------------------------------------------------------
// Ce téléphone a-t-il déjà servi ? (l’option est cochée d’office sinon)

const PLAYED_KEY = "signal-zero:games-played";

export function hasPlayedBefore(): boolean {
  try {
    // Une partie déjà lancée avant cette option compte aussi.
    return ["signal-zero:games-played", "signal-zero:last-setup", "signal-zero:online-team"].some((key) => localStorage.getItem(key));
  } catch {
    return false;
  }
}

export function markPlayed(): void {
  try {
    localStorage.setItem(PLAYED_KEY, "1");
  } catch {
    /* Non bloquant. */
  }
}

// ---------------------------------------------------------------------------
// Conseils au crypteur, manche après manche (le guide habituel couvre les
// manches 1 et 2).

const CLUE_TIPS = [
  "Tire le bandeau du haut : tes anciens indices y sont, et l’autre équipe les voit aussi. Change d’angle à chaque manche.",
  "Un indice trop proche d’un ancien se fait intercepter. Prends un autre chemin vers le même mot.",
  "Seulement le sens du mot : pas d’orthographe, pas de nombre de lettres, pas de souvenir que seuls les tiens connaissent.",
  "Tu peux viser large : un titre de film, un personnage, une expression. Tant que ton équipe suit.",
];

export function cluesTip(state: GameState, team: TeamId): string | null {
  const round = currentRound(state).number;
  if (round < 3) return null;
  if (state.teams[team].miscommunications === 1) {
    return "Ton équipe a déjà un malentendu. Un deuxième et c’est perdu : sois clair pour les tiens.";
  }
  if (state.teams[otherTeam(team)].interceptions === 1) {
    return "L’autre équipe a déjà une interception. Une de plus et elle gagne : brouille les pistes.";
  }
  if (round === state.settings.maxRounds) return "Dernière manche. Tout se joue maintenant.";
  return CLUE_TIPS[(round - 3) % CLUE_TIPS.length];
}

export function transmitTip(state: GameState): string | null {
  return currentRound(state).number === 2 ? "Une fois transmis, tu te tais jusqu’à la révélation. Pas un mot, pas une grimace." : null;
}

// ---------------------------------------------------------------------------
// Décodage et interception

export function decodeTip(state: GameState, own: boolean): string | null {
  const round = currentRound(state).number;
  if (own) {
    if (round === 2) return "Discutez à voix haute, mais votre crypteur, lui, ne dit rien. Le carnet garde vos anciens indices sous chaque mot.";
    if (round >= 3) return "Pas d’accord ? Votez. Et parlez bas : l’autre équipe écoute vos hésitations.";
    return null;
  }
  if (round >= 3) {
    return "Comparez chaque nouvel indice aux anciens de chaque colonne. Pas sûrs ? Tentez quand même : rater ne coûte rien.";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Révélation : la première fois qu’un jeton tombe, on explique ce qu’il veut dire.

function totals(state: GameState) {
  return {
    interceptions: state.teams.A.interceptions + state.teams.B.interceptions,
    miscommunications: state.teams.A.miscommunications + state.teams.B.miscommunications,
  };
}

export function revealTip(state: GameState): string | null {
  const round = currentRound(state);
  if (round.number === 1) return null;
  const transmission = round.transmissions[state.active];
  const understood = sameCode(transmission.ownGuess, transmission.code);
  const intercepted = interceptionAllowed(state) && sameCode(transmission.interceptGuess, transmission.code);
  const { interceptions, miscommunications } = totals(state);
  if (intercepted && interceptions === 1) {
    return "Première interception de la partie : un jeton pour eux, son voyant s’allume en haut. Deux et ils gagnent.";
  }
  if (!understood && miscommunications === 1) {
    return "Premier malentendu : un jeton contre l’équipe. Le crypteur peut maintenant expliquer ses indices, l’autre équipe écoute aussi.";
  }
  if (round.number === 2 && state.active === "A" && !intercepted) {
    return "Interception ratée : aucune pénalité. Ces indices rejoignent le carnet, ils aideront la prochaine fois.";
  }
  return null;
}

export const GAME_OVER_TIP = "Première partie terminée. À la revanche, le terminal ne soufflera plus que la première manche.";
