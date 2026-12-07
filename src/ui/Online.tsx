// Partie sur deux téléphones : ouverture du canal, branchement de l’autre
// équipe, puis la partie vue depuis le téléphone de chaque équipe.

import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { PHOSPHOR, runOscilloscope } from "../fx/canvasFx";
import { play, vibrate } from "../fx/feedback";
import {
  type GameState,
  type TeamId,
  DECODE_TIMER_SECONDS,
  RuleError,
  currentRound,
  endOfRoundResult,
  interceptionAllowed,
  otherTeam,
  pendingTeams,
  sanitizeConfig,
  signalsToDecode,
} from "../game/rules";
import { cleanRoom, testLink } from "../net/link";
import { randomSeed } from "../net/localGame";
import {
  type LinkStatus,
  type OnlineSave,
  type OnlineSession,
  clearOnlineGame,
  newOnlineSave,
  useOnlineSession,
} from "../net/onlineGame";
import { Briefing, FirstGameToggle } from "./Briefing";
import { FirstGameProvider, hasPlayedBefore, markPlayed } from "./firstGame";
import { PixelIcon } from "./icons";
import { CarnetBody, CarnetPull } from "./Carnet";
import { Button, Crt, HeaderBar, LETTERS, PowerCycle, RoundSteps, TypeText, teamMark } from "./kit";
import { PauseMenu } from "./PauseMenu";
import { Qr } from "./Qr";
import { CluesScreen, DecodeScreen, GameOverScreen, HandoffScreen, RevealScreen, SummaryScreen, TiebreakScreen } from "./screens";
import { type SetupTeam, TeamFields, withAgentNames } from "./TeamFields";
import { useToast } from "./toast";

const TEAM_KEY = "signal-zero:online-team";

function loadTeam(): SetupTeam {
  try {
    const raw = localStorage.getItem(TEAM_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* Valeurs par défaut. */
  }
  return { name: "", players: ["", ""] };
}

/** Adresse que l’appareil photo de l’autre téléphone ouvre directement. */
export function joinUrl(room: string): string {
  const url = new URL(location.href);
  url.search = "";
  url.hash = "";
  url.searchParams.set("salle", room);
  const test = testLink();
  if (test) url.searchParams.set("liaison", test);
  return url.href;
}

// ---------------------------------------------------------------------------
// Préparation : ouvrir un canal ou s’y brancher

type Mode = "choose" | "host" | "join";

export function OnlineSetup({ room, onBack, onReady }: { room?: string; onBack: () => void; onReady: (save: OnlineSave) => void }) {
  const [mode, setMode] = useState<Mode>(room ? "join" : "choose");
  const [code, setCode] = useState(room ?? "");
  const [team, setTeam] = useState(loadTeam);
  // Chaque équipe choisit pour elle : l’initiation se joue sur son téléphone.
  const [firstGame, setFirstGame] = useState(() => !hasPlayedBefore());
  const [toastNode, toast] = useToast();
  const tint: TeamId = mode === "join" ? "B" : "A";

  const go = () => {
    const name = team.name.trim() || (mode === "host" ? "AMBRE" : "VERT");
    try {
      const config = sanitizeConfig({ name, players: withAgentNames(team).players }, name);
      if (mode === "join" && code.length !== 4) throw new RuleError("Le code du canal fait quatre lettres.");
      try {
        localStorage.setItem(TEAM_KEY, JSON.stringify(team));
      } catch {
        /* Non bloquant. */
      }
      play("send");
      onReady(newOnlineSave(mode === "host" ? "host" : "guest", config, mode === "join" ? code : undefined, firstGame));
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
      play("error");
      toast(error.message);
    }
  };

  if (mode === "choose") {
    return (
      <div class="screen screen--center online-choose">
        <p class="prompt">&gt; DEUX TÉLÉPHONES</p>
        <p class="lead">Un téléphone par équipe. L’un ouvre un canal, l’autre s’y branche avec le code ou le QR code.</p>
        <nav class="menu__list">
          <Button onClick={() => setMode("host")}>
            ▶ OUVRIR UN CANAL
            <small>Ton équipe joue {teamMark("A")} ambre et lance la partie</small>
          </Button>
          <Button variant="ghost" onClick={() => setMode("join")}>
            ▶ SE BRANCHER SUR UN CANAL
            <small>Ton équipe joue {teamMark("B")} vert</small>
          </Button>
          <Button variant="ghost" onClick={onBack}>
            ◀ RETOUR
          </Button>
        </nav>
      </div>
    );
  }

  return (
    <div class="screen setup" data-tint={tint}>
      <p class="prompt">&gt; {mode === "host" ? "OUVRIR UN CANAL" : "SE BRANCHER"}</p>
      {mode === "join" && (
        <label class="field channel-field">
          <span>CODE DU CANAL</span>
          <input
            id="channel-code"
            class="channel-input"
            value={code}
            maxLength={4}
            autocomplete="off"
            autocapitalize="characters"
            spellcheck={false}
            placeholder="····"
            onInput={(event) => setCode(cleanRoom((event.currentTarget as HTMLInputElement).value))}
          />
        </label>
      )}
      <p class="hint">Ton équipe, sur ce téléphone. Au moins deux joueurs, prénoms facultatifs ; le crypteur change à chaque manche, dans l’ordre de la liste.</p>
      <div class="setup__teams setup__teams--one">
        <TeamFields
          team={tint}
          value={team}
          onChange={(patch) => setTeam({ ...team, ...patch })}
        />
      </div>
      <FirstGameToggle value={firstGame} onChange={setFirstGame} />
      <div class="actions">
        <Button variant="ghost" onClick={() => (room ? onBack() : setMode("choose"))}>
          ◀ RETOUR
        </Button>
        <Button onClick={go} class="btn--big" sound={null}>
          {mode === "host" ? "OUVRIR ▶" : "SE BRANCHER ▶"}
        </Button>
      </div>
      {toastNode}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Témoin de liaison (en-tête)

const STATUS_LABEL: Record<LinkStatus, string> = {
  connecting: "RECHERCHE",
  waiting: "EN ÉCOUTE",
  online: "LIAISON",
  lost: "COUPÉE",
  missing: "INTROUVABLE",
  full: "OCCUPÉ",
};

function LinkLed({ status }: { status: LinkStatus }) {
  return (
    <span class={`link-led is-${status}`} role="status" aria-label={`Liaison : ${STATUS_LABEL[status].toLowerCase()}`}>
      <i />
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Son et vibration quand l’autre téléphone répond, ou qu’on le perd. */
function useLinkFeedback(status: LinkStatus) {
  const previous = useRef(status);
  useEffect(() => {
    const before = previous.current;
    previous.current = status;
    if (status === "online" && before !== "online") {
      play("modem");
      vibrate([30, 60, 30]);
    } else if (status === "lost" && before === "online") {
      play("cut");
      vibrate(120);
    }
  }, [status]);
}

// ---------------------------------------------------------------------------
// Salle d’attente

function Lobby({ session, onLeave, onBriefing }: { session: OnlineSession; onLeave: () => void; onBriefing: () => void }) {
  const { save, status } = session;
  const host = save.role === "host";
  const ready = host && status === "online" && !!save.opponent;
  const url = joinUrl(save.room);

  let line: string;
  if (status === "full") line = "Une autre équipe occupe déjà ce canal.";
  else if (status === "missing") line = `Aucun téléphone n’émet sur le canal ${save.room}. Vérifie le code.`;
  else if (status === "connecting") line = host ? "Ouverture du canal…" : "Recherche de la porteuse…";
  else if (status === "waiting") line = "En écoute. Branche le téléphone de l’équipe adverse.";
  else if (status === "lost") line = "Liaison perdue, on la rétablit…";
  else if (host) line = "Liaison établie. Lance la partie quand tout le monde est prêt.";
  else line = `Liaison établie. L’équipe ${save.opponent?.name.toUpperCase() ?? "hôte"} lance la partie.`;

  const opponentTeam = otherTeam(save.team);

  // Liaison qui ne vient pas : on explique quoi essayer au lieu d’attendre en silence.
  const [slow, setSlow] = useState(false);
  const searching = status !== "online" && status !== "full";
  const [, setTick] = useState(0);
  useEffect(() => {
    setSlow(false);
    if (!searching) return;
    const id = window.setTimeout(() => setSlow(true), 15000);
    // Le diagnostic se met à jour chaque seconde tant qu’on attend.
    const refresh = window.setInterval(() => setTick((n) => n + 1), 1000);
    return () => {
      clearTimeout(id);
      clearInterval(refresh);
    };
  }, [searching]);

  return (
    <div class="screen lobby">
      <Scope team={save.team} calm={status !== "online"} />
      <div class="lobby__head">
        <span class="eyebrow">CANAL</span>
        <p class="lobby__code" aria-label={`Canal ${save.room.split("").join(" ")}`}>
          {save.room.split("").map((letter, index) => (
            <b key={`${save.room}-${index}`} style={{ "--i": index }}>
              {letter}
            </b>
          ))}
        </p>
        <p class={`lobby__line is-${status}`}>
          <i />
          {line}
        </p>
        {slow && searching && !host && (
          <p class="hint lobby__slow" role="status">
            La liaison tarde. Vérifie que l’autre téléphone affiche bien le canal {save.room} et garde son écran allumé. Si ça bloque
            encore, mettez les deux téléphones sur le même Wi-Fi.
          </p>
        )}
        {slow && searching && <p class="lobby__diag">{session.diagnostic()}</p>}
      </div>
      {host && status !== "online" && (
        <div class="lobby__qr">
          <Qr text={url} label={`QR code pour rejoindre le canal ${save.room}`} />
          <p class="hint">
            Sur l’autre téléphone : vise ce QR code avec l’appareil photo, ou ouvre le jeu et choisis « se brancher » avec le code{" "}
            <b>{save.room}</b>.
          </p>
        </div>
      )}
      <div class="lobby__teams">
        <LobbyTeam team={save.team} name={save.me.name} players={save.me.players} you />
        <span class="lobby__versus" aria-hidden="true">
          ⇄
        </span>
        {save.opponent && status === "online" ? (
          <LobbyTeam team={opponentTeam} name={save.opponent.name} players={save.opponent.players} />
        ) : (
          <div class="lobby__team is-empty" data-tint={opponentTeam}>
            <span class="lobby__name">{teamMark(opponentTeam)} · · ·</span>
            <span class="hint">en attente</span>
          </div>
        )}
      </div>
      {save.firstGame && (
        <button type="button" class="first-toggle is-on lobby__brief" onClick={onBriefing}>
          <span class="first-toggle__box" aria-hidden="true">
            ▶
          </span>
          <span class="first-toggle__label">{save.briefed ? "REVOIR L’INITIATION" : "INITIATION · EN ATTENDANT"}</span>
          <small>Deux minutes pour apprendre à jouer pendant que l’autre téléphone se branche.</small>
        </button>
      )}
      <div class="lobby__timer">
        {host ? (
          <button type="button" class="linkish" onClick={() => session.setTimer(!save.timer)}>
            ⧗ SABLIERS (2:30 POUR ÉCRIRE, PUIS 30 S) : {save.timer ? "ACTIVÉS" : "COUPÉS"}
          </button>
        ) : (
          <span class="hint">⧗ Sabliers (2:30 pour écrire, puis 30 s) : {save.timer ? "activés" : "coupés"}</span>
        )}
      </div>
      <div class="actions">
        <Button variant="ghost" onClick={onLeave}>
          ◀ QUITTER
        </Button>
        {host && (
          <Button onClick={() => session.start()} class="btn--big" disabled={!ready} sound="send">
            LANCER LA PARTIE ▶
          </Button>
        )}
      </div>
    </div>
  );
}

function LobbyTeam({ team, name, players, you = false }: { team: TeamId; name: string; players: string[]; you?: boolean }) {
  return (
    <div class="lobby__team" data-tint={team}>
      <span class="eyebrow">{you ? "CE TÉLÉPHONE" : "EN FACE"}</span>
      <span class="lobby__name">
        {teamMark(team)} <TypeText text={name.toUpperCase()} speed={50} />
      </span>
      <span class="hint">{players.join(" · ")}</span>
    </div>
  );
}

/** Trace d’oscilloscope en fond : calme en écoute, vive une fois branché. */
function Scope({ team, calm }: { team: TeamId; calm: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(canvas.offsetWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.offsetHeight * dpr));
    return runOscilloscope(canvas, PHOSPHOR[team], 0.5);
  }, [team]);
  return <canvas class={`lobby__scope${calm ? " is-calm" : ""}`} ref={canvasRef} aria-hidden="true" />;
}

// ---------------------------------------------------------------------------
// Écoute : ce téléphone attend l’équipe d’en face

// ---------------------------------------------------------------------------
// Frappe en direct : pendant que le crypteur d’en face écrit, on entend ses
// touches et on voit ses trois indices se remplir de blocs, sans les lettres.

function useRemoteTyping(session: OnlineSession) {
  const [typing, setTyping] = useState(session.remoteTyping);
  useEffect(() => session.subscribeTyping(() => setTyping(session.remoteTyping)), [session]);
  return typing;
}

function LiveTyping({ state, team, session }: { state: GameState; team: TeamId; session: OnlineSession }) {
  const round = currentRound(state);
  const other = otherTeam(team);
  const typing = useRemoteTyping(session);
  const live = typing?.round === round.number ? typing : null;
  const previous = useRef<number[]>([0, 0, 0]);
  const [row, setRow] = useState(0);

  useEffect(() => {
    if (!live) return;
    const before = previous.current;
    const changed = live.lengths.findIndex((length, index) => length !== before[index]);
    previous.current = live.lengths;
    if (changed >= 0) setRow(changed);
    play("farKey");
  }, [live?.strokes]);

  // Message déjà parti : plus rien à écouter.
  if (round.transmissions[other].clues) return null;
  const encryptor = round.transmissions[other].encryptor;
  const lengths = live?.lengths ?? [0, 0, 0];
  return (
    <div class="typing" data-tint={other} aria-label={`${encryptor} écrit ses indices`}>
      <p class="typing__head">
        <span>
          {teamMark(other)} {encryptor.toUpperCase()}
        </span>
        <small>{live ? "frappe en cours" : "réfléchit…"}</small>
        {live && <i key={live.strokes} class="typing__blip" aria-hidden="true" />}
      </p>
      {lengths.map((length, index) => (
        <p key={index} class={`typing__line${live && index === row ? " is-now" : ""}`}>
          <b>{LETTERS[index]}</b>
          <span>{"▮".repeat(Math.min(length, 18))}</span>
        </p>
      ))}
    </div>
  );
}

function ListenScreen({ state, team, session }: { state: GameState; team: TeamId; session: OnlineSession }) {
  const round = currentRound(state);
  const other = otherTeam(team);
  const otherName = state.teams[other].name.toUpperCase();
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(canvas.offsetWidth * dpr));
    canvas.height = Math.max(1, Math.round(canvas.offsetHeight * dpr));
    // La trace de l’autre équipe passe sur notre écran : on l’écoute.
    return runOscilloscope(canvas, PHOSPHOR[other], 0.3);
  }, [other]);

  let title: string;
  let sub: string;
  let note: string;
  if (state.phase === "clues") {
    title = "MESSAGE PARTI";
    sub = `l’équipe ${otherName} chiffre le sien`;
    note = "Posez le téléphone au milieu de l’équipe : vous décoderez ensemble.";
  } else if (state.phase === "decode" && state.settings.simultaneous) {
    title = "RÉPONSES VERROUILLÉES";
    sub = `l’équipe ${otherName} finit de décoder`;
    note = "Les deux révélations suivront d’affilée.";
  } else if (state.phase === "decode" && state.active === team) {
    title = "EN ÉCOUTE";
    sub = `l’équipe ${otherName} tente d’intercepter votre signal`;
    note = `${round.transmissions[team].encryptor} garde le silence jusqu’à la révélation.`;
  } else if (state.phase === "decode") {
    title = "EN ÉCOUTE";
    sub = `l’équipe ${otherName} décode son propre signal`;
    note = interceptionAllowed(state) ? "Votre interception est verrouillée." : "Pas d’interception pendant la première manche.";
  } else {
    title = "EN ÉCOUTE";
    sub = `l’équipe ${otherName} cherche vos quatre mots`;
    note = "Dernière chance de départager les équipes.";
  }

  // Dès la manche 2, l’attente sert à quelque chose : le carnet adverse est
  // posé sur l’écran, avec nos hypothèses, pour préparer l’interception.
  const desk = round.number > 1 && (state.phase === "clues" || (state.phase === "decode" && !!state.settings.simultaneous));
  if (desk) {
    return (
      <div class="screen listen listen--desk" data-tint={team}>
        <div class="listen__strip" data-tint={other}>
          <canvas class="handoff__trace" ref={canvasRef} aria-hidden="true" />
          <div class="listen__strip-ui">
            <span class="handoff__read" aria-hidden="true">
              <span>CH2 · {title}</span>
              <span class="handoff__live">● {teamMark(other)} {otherName}</span>
            </span>
            <p class="listen__sub">
              <TypeText text={sub.toUpperCase()} speed={30} cursor />
            </p>
          </div>
        </div>
        {state.phase === "clues" && <LiveTyping state={state} team={team} session={session} />}
        <p class="listen__lead">
          {state.phase === "clues" ? "> PRÉPAREZ L’INTERCEPTION · notez une hypothèse sous chaque numéro" : "> RELISEZ LE CARNET · les révélations arrivent"}
        </p>
        <div class="listen__carnet">
          <CarnetBody state={state} viewer={team} />
        </div>
      </div>
    );
  }

  return (
    <div class="screen handoff listen" data-tint={other}>
      <canvas class="handoff__trace" ref={canvasRef} aria-hidden="true" />
      <span class="handoff__grat" aria-hidden="true" />
      <div class="handoff__ui">
        <div class="handoff__read" aria-hidden="true">
          <span>CH2 · RÉCEPTION</span>
          <span class="handoff__live">● {teamMark(other)} {otherName}</span>
        </div>
        <div class="handoff__who">
          <span class="eyebrow">{title}</span>
          <h1 class="listen__title">
            <TypeText text={sub.toUpperCase()} speed={30} cursor />
          </h1>
        </div>
        {state.phase === "clues" && <LiveTyping state={state} team={team} session={session} />}
        <p class="handoff__warn" data-tint={team}>
          <PixelIcon name="eye" size={18} />
          {note}
        </p>
      </div>
    </div>
  );
}

const formatClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

// ---------------------------------------------------------------------------
// Pression : l’autre équipe a fini, le compte à rebours tourne sur les deux
// téléphones. La barre est à la couleur de l’équipe qui attend.

function Pressure({ state, me }: { state: GameState; me: TeamId }) {
  const deadline = state.phase === "clues" ? state.clueDeadline : state.phase === "decode" ? state.decodeDeadline ?? null : null;
  const pending = pendingTeams(state);
  const pressured = pending.includes(me);
  // Temps d’écriture : les deux crypteurs écrivent encore, personne n’a fini.
  const writing = state.phase === "clues" && pending.length === 2;
  const total = (writing ? state.settings.writeSeconds ?? 0 : state.phase === "clues" ? state.settings.timerSeconds : DECODE_TIMER_SECONDS) * 1000;
  const [now, setNow] = useState(Date.now());
  const lastSecond = useRef<number | null>(null);

  useEffect(() => {
    if (!deadline) return;
    lastSecond.current = null;
    if (pressured && !writing) {
      play("alarm");
      vibrate([60, 40, 60, 40, 200]);
    }
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [deadline]);

  const left = deadline ? Math.max(0, deadline - now) : 0;
  const seconds = Math.ceil(left / 1000);
  // Les dix dernières secondes s’égrènent, au son et sous les doigts.
  useEffect(() => {
    if (!deadline || !pressured || seconds > 10 || seconds === lastSecond.current) return;
    lastSecond.current = seconds;
    if (seconds > 0) {
      play("tick");
      vibrate(12);
    }
  }, [seconds]);

  if (!deadline || state.phase === "over") return null;
  if (writing) {
    return (
      <div
        class={`pressure is-writing${seconds <= 10 ? " is-urgent is-pressured" : ""}`}
        data-tint={me}
        role="timer"
        aria-live={seconds <= 10 ? "assertive" : "off"}
        style={{ "--p": total ? Math.min(1, left / total) : 0 }}
      >
        <span class="pressure__bar" aria-hidden="true" />
        <span class="pressure__label">
          TEMPS D’ÉCRITURE
          <small>les deux crypteurs transmettent avant la fin</small>
        </span>
        <b class="pressure__time">{formatClock(seconds)}</b>
      </div>
    );
  }
  const done = otherTeam(me);
  const finished = pressured ? done : me;
  const otherName = state.teams[done].name.toUpperCase();
  const what = state.phase === "clues" ? "a transmis" : "a fini de décoder";
  const label = pressured ? `${teamMark(done)} ${otherName} ${what.toUpperCase()}` : state.phase === "clues" ? "MESSAGE PARTI" : "RÉPONSES VERROUILLÉES";
  const sub = pressured ? (state.phase === "clues" ? "transmets avant la fin" : "verrouillez avant la fin") : `${teamMark(done)} ${otherName} a encore`;
  return (
    <div
      class={`pressure${pressured ? " is-pressured" : ""}${seconds <= 10 ? " is-urgent" : ""}`}
      data-tint={finished}
      role="timer"
      aria-live={seconds <= 10 ? "assertive" : "off"}
      style={{ "--p": total ? Math.min(1, left / total) : 0 }}
    >
      <span class="pressure__bar" aria-hidden="true" />
      <span class="pressure__label">
        {label}
        <small>{sub}</small>
      </span>
      <b class="pressure__time">{formatClock(seconds)}</b>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Double clé : pour quitter une révélation ou le bilan, chaque équipe tourne
// sa clé sur son téléphone. Personne ne fait sauter l’écran de l’autre.

function KeyGate({ state, me, label, onTurn }: { state: GameState; me: TeamId; label: ComponentChildren; onTurn: () => void }) {
  const other = otherTeam(me);
  const mine = !!state.ready?.[me];
  const theirs = !!state.ready?.[other];
  const otherName = `${teamMark(other)} ${state.teams[other].name.toUpperCase()}`;
  const before = useRef(theirs);
  // L’autre équipe vient de tourner sa clé : un déclic dans la main.
  useEffect(() => {
    if (theirs && !before.current) {
      play("lock");
      vibrate([20, 40, 20]);
    }
    before.current = theirs;
  }, [theirs]);

  return (
    <div class={`keygate${mine ? " is-mine" : ""}${theirs ? " is-theirs" : ""}`}>
      <div class="keygate__slots" aria-hidden="true">
        {(["A", "B"] as TeamId[]).map((team) => (
          <span key={team} class={`keygate__slot${state.ready?.[team] ? " is-on" : ""}`} data-tint={team}>
            <i class="keygate__lock">
              <b />
            </i>
            <span>
              {teamMark(team)} {state.teams[team].name.toUpperCase()}
              <small>{state.ready?.[team] ? "CLÉ TOURNÉE" : "EN ATTENTE"}</small>
            </span>
          </span>
        ))}
      </div>
      <Button
        class="btn--big keygate__btn"
        sound="lock"
        disabled={mine}
        onClick={() => {
          vibrate([30, 50, 30]);
          onTurn();
        }}
      >
        {mine ? (
          <>
            CLÉ TOURNÉE
            <small>on attend la clé de l’équipe {otherName}</small>
          </>
        ) : (
          <>
            {label}
            <small>{theirs ? `l’équipe ${otherName} a tourné la sienne` : "tournez votre clé : on passe quand les deux équipes l’ont fait"}</small>
          </>
        )}
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Partie en cours

export function OnlineGame({ initial, onExit }: { initial: OnlineSave; onExit: () => void }) {
  const session = useOnlineSession(initial);
  const { save, status } = session;
  const [toastNode, toast] = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [summary, setSummary] = useState<number | null>(null);
  // Initiation ouverte depuis la salle d’attente ou le menu de la partie.
  const [replay, setReplay] = useState(false);
  useLinkFeedback(status);
  // Fin de partie : ce téléphone a servi. Revanche (lancée d’un côté ou de
  // l’autre) : ce n’est plus une première partie.
  const lastPhase = useRef(save.state?.phase);
  useEffect(() => {
    const phase = save.state?.phase;
    if (phase === "over") markPlayed();
    else if (lastPhase.current === "over" && save.firstGame) session.setFirstGame({ firstGame: false });
    lastPhase.current = phase;
  }, [save.state?.phase]);

  // Refus de l’hôte (rare : les deux téléphones ont agi en même temps).
  useEffect(() => {
    if (session.notice) {
      toast(session.notice);
      session.clearNotice();
    }
  });

  const leave = () => {
    clearOnlineGame();
    onExit();
  };

  const state = save.state;
  const me = save.team;

  // Première partie : l’initiation passe avant la première manche, si elle
  // n’a pas déjà été vue dans la salle d’attente.
  const mustBrief = !!save.firstGame && !save.briefed && !!state && state.rounds.length === 1 && state.phase === "clues";
  if (replay || mustBrief) {
    return (
      <Crt tint={me}>
        <div class="app-frame">
          <PowerCycle id="briefing">
            <Briefing
              mode="two"
              replay={replay && !!state}
              onDone={() => {
                setReplay(false);
                session.setFirstGame({ briefed: true });
              }}
            />
          </PowerCycle>
        </div>
      </Crt>
    );
  }

  if (!state) {
    return (
      <Crt tint={me}>
        <div class="app-frame">
          <div class="hud-row hud-row--lobby">
            <LinkLed status={status} />
          </div>
          <PowerCycle id="lobby">
            <Lobby session={session} onLeave={leave} onBriefing={() => setReplay(true)} />
          </PowerCycle>
          {toastNode}
        </div>
      </Crt>
    );
  }

  const round = currentRound(state);
  const myTurn = pendingTeams(state).includes(me);
  // Les deux signaux de la manche se décodent d’affilée, à notre rythme.
  const signal = signalsToDecode(state, me)[0];
  const transmission = round.transmissions[me];
  const task = `clues:${round.number}:${transmission.code.join("")}`;
  const handoff = state.phase === "clues" && myTurn && save.holder !== task;
  const showSummary = summary === round.number && state.phase === "reveal";

  const mine = state.teams[me];
  const theirs = state.teams[otherTeam(me)];
  const tension =
    state.phase === "over"
      ? 0
      : mine.miscommunications >= 1 || theirs.interceptions >= 1
        ? 2
        : round.number >= state.settings.maxRounds - 1 || mine.interceptions >= 1
          ? 1
          : 0;

  const dispatch = session.dispatch;
  const continueReveal = () => dispatch({ type: "continue", round: round.number, active: state.active, team: me });
  const endsGame = state.phase === "reveal" && state.active === "B" && endOfRoundResult(state) !== null;
  const revealLabel = state.active === "A" ? "SIGNAL SUIVANT ▶" : endsGame ? "RÉSULTAT FINAL ▶" : "BILAN DE LA MANCHE ▶";

  const screenId = [state.seed, state.phase, round.number, state.active, signal ?? "-", myTurn ? "play" : "wait", handoff ? "handoff" : "", showSummary ? "summary" : ""].join(":");
  const fit = !showSummary && (handoff || state.phase === "clues" || (!myTurn && (state.phase === "decode" || state.phase === "tiebreak")));

  let content;
  if (showSummary) {
    content = (
      <SummaryScreen
        state={state}
        onContinue={continueReveal}
        action={<KeyGate state={state} me={me} label={`MANCHE ${round.number + 1} ▶`} onTurn={continueReveal} />}
      />
    );
  } else if (handoff) {
    content = <HandoffScreen state={state} team={me} onReady={() => session.setHolder(task)} />;
  } else if (myTurn && state.phase === "clues") {
    content = <CluesScreen state={state} team={me} dispatch={dispatch} toast={toast} onType={(lengths) => session.sendTyping(round.number, lengths)} />;
  } else if (myTurn && state.phase === "decode") {
    content = <DecodeScreen key={signal} state={state} team={me} dispatch={dispatch} toast={toast} announce signal={signal} />;
  } else if (myTurn && state.phase === "tiebreak") {
    content = <TiebreakScreen state={state} team={me} dispatch={dispatch} toast={toast} />;
  } else if (state.phase === "reveal") {
    content = (
      <RevealScreen
        state={state}
        continueLabel={revealLabel}
        onContinue={continueReveal}
        action={
          // Le bilan s’ouvre sur ce téléphone sans attendre l’autre : la clé
          // se tourne en bas du bilan.
          state.active === "B" && !endsGame && !state.ready?.[me] ? (
            <Button class="btn--big" onClick={() => setSummary(round.number)}>
              {revealLabel}
            </Button>
          ) : (
            <KeyGate state={state} me={me} label={revealLabel} onTurn={continueReveal} />
          )
        }
      />
    );
  } else if (state.phase === "over") {
    content = <GameOverScreen state={state} onRematch={() => dispatch({ type: "rematch", seed: randomSeed() })} onMenu={leave} />;
  } else {
    content = <ListenScreen state={state} team={me} session={session} />;
  }

  return (
    <FirstGameProvider value={{ on: !!save.firstGame, end: () => session.setFirstGame({ firstGame: false }) }}>
    <Crt tint={me} tension={tension}>
      <div class={`app-frame app-frame--game${fit ? " is-fit" : ""}`}>
        <div class="hud-row">
          <CarnetPull state={state} viewer={me}>
            <HeaderBar state={state} label={state.phase === "tiebreak" ? "DÉPARTAGE" : undefined} focus={me} />
          </CarnetPull>
          <div class="hud-side">
            <button type="button" class="menu-btn" aria-label="Menu" onClick={() => setMenuOpen(true)}>
              ≡
            </button>
            <LinkLed status={status} />
          </div>
        </div>
        {status !== "online" && (
          <p class="link-banner" role="alert">
            LIAISON PERDUE AVEC L’AUTRE TÉLÉPHONE · RECONNEXION…
          </p>
        )}
        {state.phase !== "over" && state.phase !== "tiebreak" && !showSummary && <RoundSteps state={state} viewer={me} />}
        <Pressure state={state} me={me} />
        <PowerCycle id={screenId} offOn={handoff}>
          {content}
        </PowerCycle>
        {toastNode}
        {menuOpen && (
          <PauseMenu
            onClose={() => setMenuOpen(false)}
            onQuit={onExit}
            note={`Partie sauvegardée sur ce téléphone (canal ${save.room}) : tu pourras la reprendre depuis le menu.`}
            onBriefing={() => {
              setMenuOpen(false);
              setReplay(true);
            }}
          />
        )}
      </div>
    </Crt>
    </FirstGameProvider>
  );
}
