// Un téléphone, décodage simultané : le téléphone reste à plat au milieu de
// la table, l’écran coupé en deux moitiés tête-bêche. Chaque équipe décode
// de son côté, en même temps que l’autre : d’abord son propre signal, puis
// l’interception. Ses mots-clés n’apparaissent que tant qu’un doigt reste
// appuyé sur « NOS MOTS » : l’équipe prend alors le téléphone vers elle.

import { useEffect, useRef, useState } from "preact/hooks";
import { play, vibrate } from "../fx/feedback";
import {
  type Action,
  type GameState,
  type TeamId,
  RuleError,
  currentRound,
  interceptionAllowed,
  notebook,
  otherTeam,
  signalsToDecode,
} from "../game/rules";
import { LETTERS, teamMark } from "./kit";
import { place } from "./widgets";

interface Props {
  state: GameState;
  dispatch: (action: Action) => unknown;
  toast: (message: string) => void;
}

export function DuoDecode({ state, dispatch, toast }: Props) {
  const round = currentRound(state);
  return (
    <div class="duo">
      <DuoHalf key={`B:${round.number}`} state={state} team="B" dispatch={dispatch} toast={toast} />
      <div class="duo__seam" aria-hidden="true">
        <span>
          MANCHE {String(round.number).padStart(2, "0")} · DÉCODAGE SIMULTANÉ
        </span>
      </div>
      <DuoHalf key={`A:${round.number}`} state={state} team="A" dispatch={dispatch} toast={toast} />
    </div>
  );
}

/** Ordre de la moitié : son propre signal d’abord, puis l’interception. */
function nextSignal(state: GameState, team: TeamId): TeamId | undefined {
  const left = signalsToDecode(state, team);
  return left.includes(team) ? team : left[0];
}

function DuoHalf({ state, team, dispatch, toast }: Props & { team: TeamId }) {
  const round = currentRound(state);
  const other = otherTeam(team);
  const signal = nextSignal(state, team);
  const [guess, setGuess] = useState<(number | null)[]>([null, null, null]);
  const [peek, setPeek] = useState(false);
  const lastSignal = useRef(signal);

  // Nouveau signal pour cette moitié : on repart d’une grille vide.
  useEffect(() => {
    if (lastSignal.current !== signal) {
      lastSignal.current = signal;
      setGuess([null, null, null]);
      setPeek(false);
    }
  }, [signal]);

  const name = state.teams[team].name.toUpperCase();
  const otherName = state.teams[other].name.toUpperCase();

  if (!signal) {
    const waiting = signalsToDecode(state, other).length > 0;
    return (
      <section class="duo__half is-done" data-tint={team} data-side={team}>
        <p class="duo__who">
          {teamMark(team)} {name}
        </p>
        <p class="duo__big">RÉPONSES VERROUILLÉES</p>
        <p class="duo__hint">{waiting ? `L’équipe ${teamMark(other)} ${otherName} finit de décoder. La révélation suit.` : "Révélation…"}</p>
      </section>
    );
  }

  const own = signal === team;
  const transmission = round.transmissions[signal];
  const clues = transmission.clues ?? [];
  // On n’intercepte qu’un code déjà verrouillé par son équipe : personne ne
  // copie la grille d’en face, encore ouverte.
  const gated = !own && !transmission.ownGuess;
  const complete = guess.every((digit) => digit !== null);
  const columns = notebook(state, signal);

  const lock = () => {
    if (!complete) return;
    try {
      dispatch({ type: "submitGuess", team, guess: guess as number[], round: round.number, active: signal, now: Date.now() });
      play("lock");
      vibrate(40);
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
      play("error");
      toast(error.message);
    }
  };

  const showWords = (on: boolean) => {
    if (on === peek) return;
    setPeek(on);
    if (on) {
      play("beam");
      vibrate(15);
    } else play("fade");
  };

  return (
    <section class={`duo__half${gated ? " is-gated" : ""}`} data-tint={team} data-side={team}>
      <header class="duo__head">
        <p class="duo__who">
          {teamMark(team)} {name}
        </p>
        <p class="duo__task" data-tint={signal}>
          {own ? "DÉCODAGE ALLIÉ" : `INTERCEPTION ${teamMark(other)} ${otherName}`}
          <small>
            {own
              ? `${transmission.encryptor} se tait`
              : interceptionAllowed(state) && signalsToDecode(state, team).length > 1
                ? "puis…"
                : "dernier signal"}
          </small>
        </p>
      </header>

      {/* Anciens indices de l’équipe visée, rangés sous leur numéro. */}
      <div class="duo__past" data-tint={signal} aria-label="Anciens indices">
        {columns.map((entries, index) => (
          <div key={index} class="duo__col">
            <b>{index + 1}</b>
            {entries.slice(-3).map((entry) => (
              <span key={`${entry.round}-${entry.clue}`}>{entry.clue}</span>
            ))}
            {entries.length === 0 && <span class="is-empty">—</span>}
          </div>
        ))}
      </div>

      <div class="duo__rows">
        {clues.map((clue, row) => (
          <div class="duo__row" key={row}>
            <span class="duo__clue">
              <i>{LETTERS[row]}</i>
              {clue}
            </span>
            <span class="duo__digits">
              {[1, 2, 3, 4].map((digit) => (
                <button
                  type="button"
                  key={digit}
                  class={guess[row] === digit ? "is-on" : ""}
                  disabled={gated}
                  aria-label={`Indice ${LETTERS[row]} : numéro ${digit}`}
                  onClick={() =>
                    guess[row] === digit ? setGuess(guess.map((d, i) => (i === row ? null : d))) : place(guess, setGuess, row, digit)
                  }
                >
                  {digit}
                </button>
              ))}
            </span>
          </div>
        ))}
      </div>

      {own && round.number === 1 && !gated && (
        <p class="duo__hint">Touchez le numéro du mot que désigne chaque indice. Pour revoir vos mots, prenez le téléphone et maintenez NOS MOTS.</p>
      )}

      {gated ? (
        <p class="duo__hint duo__gate">
          On attend que {teamMark(other)} {otherName} verrouille son propre code. Étudiez ses indices en attendant.
        </p>
      ) : (
        <div class="duo__actions">
          {own && (
            <button
              type="button"
              class="duo__peek"
              onPointerDown={(event) => {
                (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
                showWords(true);
              }}
              onPointerUp={() => showWords(false)}
              onPointerCancel={() => showWords(false)}
              onContextMenu={(event) => event.preventDefault()}
            >
              ◎ NOS MOTS
              <small>maintenir</small>
            </button>
          )}
          <button type="button" class="duo__lock" disabled={!complete} onClick={lock}>
            VERROUILLER
          </button>
        </div>
      )}

      {peek && (
        <div class="duo__words" aria-live="polite">
          {state.teams[team].words.map((word, index) => (
            <p key={word}>
              <b>{index + 1}</b>
              {word}
            </p>
          ))}
          <small>Relâchez pour cacher</small>
        </div>
      )}
    </section>
  );
}
