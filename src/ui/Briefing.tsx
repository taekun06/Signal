// Initiation de la première partie : six trames reçues sur un « canal
// d’essai », avec une équipe fictive. Tout ce qui s’affiche ici est inventé :
// aucun vrai mot-clé, aucun vrai code. Le téléphone peut donc rester posé au
// milieu de la table, sous les yeux des deux équipes.

import { useEffect, useRef, useState } from "preact/hooks";
import { play, vibrate } from "../fx/feedback";
import { type Code, type GameState, type Transmission, createGame, sameCode } from "../game/rules";
import { PixelIcon } from "./icons";
import { Button, DecryptText, LETTERS, TypeText, reducedMotion } from "./kit";
import { CodeDigits, GuessPicker, KeywordGrid, Notebook } from "./widgets";
import "./briefing.css";

const PRACTICE_WORDS = ["BALEINE", "PIANO", "LUNE", "CHÂTEAU"];
const FIRST: { code: Code; clues: string[] } = { code: [3, 1, 4], clues: ["NUIT", "OCÉAN", "DONJON"] };
const SECOND: { code: Code; clues: string[] } = { code: [2, 1, 3], clues: ["TOUCHES", "HARPON", "CRATÈRE"] };
const PROBE = "MOBY DICK";

/** Partie fictive après deux manches : son carnet sert à l’exemple d’interception. */
function practiceState(): GameState {
  const state = createGame({ teams: { A: { name: "ESSAI", players: ["1", "2"] }, B: { name: "EN FACE", players: ["1", "2"] } } }, 7);
  state.teams.A.words = PRACTICE_WORDS;
  const sent = (code: Code, clues: string[]): Transmission => ({ encryptor: "", code, clues, ownGuess: code, interceptGuess: null, revealed: true });
  const silent: Transmission = { encryptor: "", code: [1, 2, 3], clues: null, ownGuess: null, interceptGuess: null, revealed: false };
  state.rounds = [
    { number: 1, transmissions: { A: sent(FIRST.code, FIRST.clues), B: silent } },
    { number: 2, transmissions: { A: sent(SECOND.code, SECOND.clues), B: silent } },
  ];
  return state;
}

export type BriefingMode = "one" | "two";

const TRAMES = ["MOTS", "CODE", "INDICES", "DÉCODAGE", "ÉCOUTE", "JETONS"];

export function Briefing({ mode, replay = false, onDone }: { mode: BriefingMode; replay?: boolean; onDone: () => void }) {
  const [step, setStep] = useState(0);
  const last = step === TRAMES.length - 1;
  const bodyRef = useRef<HTMLDivElement>(null);

  // Chaque trame arrive comme une transmission : faisceau, puis texte.
  useEffect(() => {
    play(step === 0 ? "modem" : "beam");
    vibrate(12);
    bodyRef.current?.scrollTo?.({ top: 0 });
  }, [step]);

  const next = () => (last ? onDone() : setStep(step + 1));

  return (
    <div class="screen brief">
      <header class="brief__head">
        <p class="prompt">&gt; INITIATION</p>
        <span class="eyebrow">CANAL D’ESSAI · TRAME {String(step + 1).padStart(2, "0")}/{String(TRAMES.length).padStart(2, "0")}</span>
      </header>
      <ol class="brief__meter" aria-label={`Trame ${step + 1} sur ${TRAMES.length}`}>
        {TRAMES.map((name, index) => (
          <li key={name} class={index < step ? "is-done" : index === step ? "is-now" : ""}>
            <i />
            <span>{name}</span>
          </li>
        ))}
      </ol>
      <div class="brief__body" ref={bodyRef} key={step}>
        <span class="brief__sweep" aria-hidden="true" />
        {step === 0 && <TrameWords mode={mode} />}
        {step === 1 && <TrameCode />}
        {step === 2 && <TrameClues />}
        {step === 3 && <TrameDecode />}
        {step === 4 && <TrameListen />}
        {step === 5 && <TrameTokens />}
      </div>
      <footer class="brief__foot">
        <div class="brief__nav">
          {step > 0 ? (
            <button type="button" class="linkish" onClick={() => setStep(step - 1)}>
              ◀ trame précédente
            </button>
          ) : (
            <span />
          )}
          {!last && (
            <button type="button" class="linkish" onClick={onDone}>
              {replay ? "fermer" : "passer l’initiation"}
            </button>
          )}
        </div>
        <Button onClick={next} class="btn--big" sound={last ? "send" : "select"}>
          {last ? (replay ? "REPRENDRE LA PARTIE ▶" : "COMMENCER LA PARTIE ▶") : "TRAME SUIVANTE ▶"}
        </Button>
      </footer>
    </div>
  );
}

function Title({ text }: { text: string }) {
  return (
    <h1 class="brief__title" aria-label={text}>
      <DecryptText text={text} step={45} />
    </h1>
  );
}

// ---------------------------------------------------------------------------

function TrameWords({ mode }: { mode: BriefingMode }) {
  return (
    <>
      <Title text="QUATRE MOTS SECRETS" />
      <p class="lead">Chaque équipe reçoit quatre mots-clés, numérotés de 1 à 4, gardés toute la partie. Voici ceux d’une équipe d’essai :</p>
      <KeywordGrid words={PRACTICE_WORDS} />
      <p class="brief__note">
        <PixelIcon name={mode === "one" ? "phone" : "antenna"} size={18} />
        {mode === "one"
          ? "Un seul téléphone : il reste posé au milieu de la table. Quand il faut cacher quelque chose, le terminal dit qui le prend et qui regarde ailleurs."
          : "Deux téléphones : chaque équipe garde le sien de son côté de la table. Vos mots n’apparaissent jamais sur l’autre."}
      </p>
    </>
  );
}

function TrameCode() {
  const [open, setOpen] = useState(false);
  const show = () => {
    if (open) return;
    setOpen(true);
    play("beam");
    vibrate(15);
  };
  const hide = () => {
    if (!open) return;
    setOpen(false);
    play("fade");
  };
  return (
    <>
      <Title text="UN CRYPTEUR, UN CODE" />
      <p class="lead">
        À chaque manche, un joueur de l’équipe devient crypteur, chacun son tour. Le terminal lui donne un code : trois chiffres parmi 1, 2, 3
        et 4.
      </p>
      <button
        type="button"
        class={`code-toggle is-rich brief__code${open ? " is-open" : ""}`}
        onPointerDown={(event) => {
          (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
          show();
        }}
        onPointerUp={hide}
        onPointerCancel={hide}
        onContextMenu={(event) => event.preventDefault()}
        onClick={(event) => event.detail === 0 && (open ? hide() : show())}
        aria-pressed={open}
      >
        <span class="code-toggle__name">CODE D’ESSAI</span>
        <span class="code-toggle__digits">
          {FIRST.code.map((digit, index) => (
            <b key={index} style={{ "--i": index }}>
              {open ? digit : "?"}
            </b>
          ))}
        </span>
        <span class="code-toggle__label">{open ? "◉ LÂCHER" : "◎ MAINTENIR"}</span>
      </button>
      <KeywordGrid words={PRACTICE_WORDS} highlight={open ? FIRST.code : []} />
      <p class="hint">Chaque chiffre désigne un mot : ici le 3, puis le 1, puis le 4.</p>
      <p class="brief__note brief__note--warn">
        <PixelIcon name="eye" size={18} />
        Ici c’est un essai, tout le monde peut regarder. En partie, seul le crypteur voit son code, et il ne le dit jamais à voix haute.
      </p>
    </>
  );
}

function TrameClues() {
  return (
    <>
      <Title text="UN INDICE PAR CHIFFRE" />
      <p class="lead">Le crypteur écrit un indice pour chaque chiffre, dans l’ordre. L’indice fait penser au mot, sans le contenir.</p>
      <ol class="brief__links">
        {FIRST.clues.map((clue, index) => {
          const digit = FIRST.code[index];
          return (
            <li key={clue} style={{ "--i": index }}>
              <i>{LETTERS[index]}</i>
              <b>{digit}</b>
              <span class="brief__word">{PRACTICE_WORDS[digit - 1]}</span>
              <span class="brief__arrow" aria-hidden="true" />
              <em>
                <TypeText text={clue} delay={reducedMotion() ? 0 : 500 + index * 700} speed={70} />
              </em>
            </li>
          );
        })}
      </ol>
      <p class="brief__note">
        <PixelIcon name="lock" size={18} />
        Puis il transmet et se tait jusqu’à la révélation : pas un mot, pas une grimace. Son équipe ne voit que les trois indices.
      </p>
    </>
  );
}

function TrameDecode() {
  const [guess, setGuess] = useState<(number | null)[]>([null, null, null]);
  const [locked, setLocked] = useState(false);
  const complete = guess.every((digit) => digit !== null);
  const right = sameCode(guess as number[], SECOND.code);
  const lock = () => {
    setLocked(true);
    play("lock");
    vibrate(40);
    window.setTimeout(() => {
      play(right ? "success" : "fail");
      vibrate(right ? 60 : [60, 40, 140]);
    }, 450);
  };
  return (
    <>
      <Title text="À VOUS : DÉCODEZ" />
      <p class="lead">Manche 2. Votre crypteur vient d’émettre trois indices. Pour chacun, touchez le numéro du mot visé.</p>
      <KeywordGrid words={PRACTICE_WORDS} highlight={locked ? SECOND.code : []} />
      <GuessPicker
        clues={SECOND.clues}
        value={guess}
        onChange={(value) => {
          if (locked) return;
          setGuess(value);
        }}
        animate={false}
      />
      {!locked ? (
        <div class="lock-row">
          <CodeDigits code={guess} />
          <Button onClick={lock} disabled={!complete} sound={null} class="btn--big">
            VERROUILLER
          </Button>
        </div>
      ) : (
        <div class={`brief__verdict ${right ? "is-ok" : "is-bad"}`} role="status">
          <b>
            <PixelIcon name={right ? "check" : "cross"} size={22} />
            {right ? "COMPRIS" : "MALENTENDU"}
          </b>
          <CodeDigits code={guess} compare={SECOND.code} />
          <p>
            {right
              ? "Votre équipe a retrouvé son code : aucun jeton perdu."
              : `Le vrai code était ${SECOND.code.join("-")}. En partie, ça coûte un jeton de malentendu.`}
          </p>
          {!right && (
            <button
              type="button"
              class="linkish"
              onClick={() => {
                setLocked(false);
                setGuess([null, null, null]);
              }}
            >
              réessayer
            </button>
          )}
        </div>
      )}
    </>
  );
}

function TrameListen() {
  const [state] = useState(practiceState);
  const [column, setColumn] = useState<number | null>(null);
  const right = column === 1;
  return (
    <>
      <Title text="L’AUTRE ÉQUIPE ÉCOUTE" />
      <p class="lead">
        L’équipe d’en face ne voit jamais vos mots. Mais chaque indice révélé s’ajoute à son carnet, sous le bon numéro. Voici ce qu’elle sait de
        vous après deux manches.
      </p>
      <p class="brief__ask">
        Votre crypteur dit maintenant <b>{PROBE}</b>. {column === null ? "Touchez la colonne où l’adversaire va le ranger." : ""}
      </p>
      <Notebook
        state={state}
        team="A"
        pending={[{ clue: PROBE, position: column }]}
        armed={column === null}
        onColumn={(digit) => {
          setColumn(digit);
          play(digit === 1 ? "intercept" : "place");
          vibrate(digit === 1 ? [40, 30, 40, 30, 160] : [8, 30, 14]);
        }}
      />
      {column !== null && (
        <div class={`brief__verdict ${right ? "is-hit" : "is-bad"}`} role="status">
          <b>
            <PixelIcon name={right ? "target" : "cross"} size={22} />
            {right ? "BIEN VU" : "PAS LÀ"}
          </b>
          <p>
            {right
              ? "OCÉAN, HARPON, MOBY DICK : même colonne. Sans connaître le mot, l’adversaire peut percer votre code. C’est l’interception."
              : "Regardez la colonne 1 : OCÉAN, HARPON… MOBY DICK y va tout droit. Sans connaître le mot, l’adversaire peut percer votre code : c’est l’interception."}
          </p>
          {!right && (
            <button type="button" class="linkish" onClick={() => setColumn(null)}>
              réessayer
            </button>
          )}
        </div>
      )}
      <p class="brief__note">
        <PixelIcon name="target" size={18} />
        Les interceptions commencent à la manche 2. Rater ne coûte rien. Le carnet s’ouvre à tout moment en tirant le bandeau du haut.
      </p>
    </>
  );
}

function TrameTokens() {
  return (
    <>
      <Title text="DEUX JETONS DÉCIDENT" />
      <div class="brief__tokens">
        <div class="summary__row">
          <PixelIcon name="target" size={18} />
          <span>
            <b>INTERCEPTIONS</b>
            <small>deux réussies : victoire</small>
          </span>
          <span class="summary__pips">
            <i class="on" />
            <i class="on" />
          </span>
        </div>
        <div class="summary__row summary__row--bad">
          <PixelIcon name="cross" size={18} />
          <span>
            <b>MALENTENDUS</b>
            <small>deux ratés sur son propre code : défaite</small>
          </span>
          <span class="summary__pips">
            <i class="on" />
            <i class="on" />
          </span>
        </div>
      </div>
      <p class="lead">
        Les voyants en haut de l’écran comptent ces jetons. Au bout de huit manches sans vainqueur, on compte interceptions moins malentendus.
      </p>
      <p class="brief__motto">
        <TypeText text="Clair pour les vôtres, flou pour les autres. Tout le jeu est là." delay={reducedMotion() ? 0 : 900} speed={40} cursor />
      </p>
      <p class="brief__note">
        <PixelIcon name="antenna" size={18} />
        Pendant la partie, le terminal vous soufflera chaque étape. Vous pourrez revoir cette initiation depuis le menu ≡.
      </p>
    </>
  );
}

// ---------------------------------------------------------------------------
// Case « première partie » de la mise en place (un ou deux téléphones).

export function FirstGameToggle({ value, onChange }: { value: boolean; onChange: (value: boolean) => void }) {
  return (
    <button
      type="button"
      class={`first-toggle${value ? " is-on" : ""}`}
      aria-pressed={value}
      onClick={() => {
        play(value ? "key" : "select");
        vibrate(10);
        onChange(!value);
      }}
    >
      <span class="first-toggle__box" aria-hidden="true">
        {value ? "✓" : ""}
      </span>
      <span class="first-toggle__label">PREMIÈRE PARTIE</span>
      <small>Initiation de deux minutes, puis le terminal explique chaque étape jusqu’à la fin.</small>
    </button>
  );
}
