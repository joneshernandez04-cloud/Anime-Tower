/**
 * Motor autoritativo, determinista y síncrono de Capitán Otaku Online.
 *
 * - Sin WebSockets, sin SQL, sin setTimeout/setInterval internos.
 * - Tiempo 100% conducido por timestamps `nowMs` suministrados por el llamador.
 * - Precisión decimal exacta vía `./capitanOtaku/decimal.ts` (BigInt 10^6, máx. 6 decimales).
 *   Prohibido convertir apuestas o respuestas a `Number` para compararlas.
 * - Idempotente por `actionId`, protegido por `turnSeq` y `scoredRoundIds`.
 * - Separa estrictamente el estado público (sin respuesta exacta antes de `round_reveal`)
 *   del estado privado exclusivo del servidor.
 */

import {
  compareScaledDecimals,
  doesBidSurvive,
  parseCanonicalDecimal,
} from './capitanOtaku/decimal.ts';
import type {
  CapitanOtakuTargetScoreOption,
  CapitanOtakuWinMode,
} from '../game/roomTypes.ts';
import {
  DEFAULT_MATCH_ROUNDS,
  toPublicCapitanOtakuQuestion,
  type CapitanOtakuPreparedQuestion,
  type CapitanOtakuPublicQuestion,
} from './capitanOtakuQuestionProvider.ts';

export const CAPITAN_OTAKU_MIN_PLAYERS = 2;
export const CAPITAN_OTAKU_MAX_PLAYERS = 4;
export const CAPITAN_OTAKU_TOTAL_ROUNDS = DEFAULT_MATCH_ROUNDS; // 7 rondas por defecto
export const CAPITAN_OTAKU_MIN_ROUNDS = 5;
export const CAPITAN_OTAKU_MAX_ROUNDS = 10;
export const CAPITAN_OTAKU_TARGET_SCORE_OPTIONS = [15, 20, 25, 30] as const;
export const CAPITAN_OTAKU_DEFAULT_TARGET_SCORE: CapitanOtakuTargetScoreOption = 20;
export const CAPITAN_OTAKU_POINTS_MODE_QUESTION_BUFFER = 30;
export const CAPITAN_OTAKU_STANDARD_TURN_MS = 15_000;
export const CAPITAN_OTAKU_OPENING_TURN_MS = 20_000;
export const CAPITAN_OTAKU_TURN_DURATION_MS = CAPITAN_OTAKU_STANDARD_TURN_MS;
export const CAPITAN_OTAKU_REVEAL_SUSPENSE_MS = 3_000;
export const CAPITAN_OTAKU_REVEAL_DURATION_MS = 10_000;

export type CapitanOtakuMatchPhase =
  | 'waiting'
  | 'round_preparing'
  | 'betting'
  | 'round_closing'
  | 'round_suspense'
  | 'round_reveal'
  | 'scoring'
  | 'next_round'
  | 'podium'
  | 'closed';

export type CapitanOtakuRoundRole =
  | 'pending'
  | 'captain'
  | 'crew'
  | 'desert'
  | 'timeout'
  | 'left';

export type CapitanOtakuRoundOutcome = 'survive' | 'sink' | 'void';

export interface CapitanOtakuInitPlayer {
  readonly id: string;
  readonly seatIndex: number;
  readonly name: string;
  readonly avatarId: string;
  readonly connected?: boolean;
}

export type CapitanOtakuPlayerAction =
  | { readonly kind: 'raiseBid'; readonly bid: string | number }
  | { readonly kind: 'joinCrew' }
  | { readonly kind: 'desert' };

export type CapitanOtakuActionErrorCode =
  | 'INVALID_PHASE'
  | 'DUPLICATE_ACTION'
  | 'PLAYER_NOT_FOUND'
  | 'PLAYER_LEFT'
  | 'STALE_TURN'
  | 'NOT_YOUR_TURN'
  | 'TURN_EXPIRED'
  | 'NEED_FIRST_CAPTAIN'
  | 'INVALID_BID'
  | 'BID_MUST_BE_HIGHER';

export type CapitanOtakuActionResult =
  | {
      readonly ok: true;
      readonly deduplicated: boolean;
      readonly actionId: string;
      readonly acceptedTurnSeq: number;
      readonly phase: CapitanOtakuMatchPhase;
      readonly currentCaptainId: string | null;
      readonly currentBidCanonical: string | null;
      readonly roundClosed: boolean;
    }
  | {
      readonly ok: false;
      readonly deduplicated: boolean;
      readonly actionId: string;
      readonly code: CapitanOtakuActionErrorCode;
      readonly message: string;
      readonly currentTurnSeq: number;
    };

export type CapitanOtakuContinueErrorCode =
  | 'INVALID_PHASE'
  | 'STALE_ROUND'
  | 'PLAYER_NOT_FOUND'
  | 'PLAYER_LEFT'
  | 'NOT_REQUIRED'
  | 'REVEAL_EXPIRED';

export type CapitanOtakuContinueResult =
  | {
      readonly ok: true;
      readonly deduplicated: boolean;
      readonly roundNumber: number;
      readonly revealGeneration: number;
      readonly consensusReached: boolean;
      readonly advanced: boolean;
      readonly phase: CapitanOtakuMatchPhase;
    }
  | {
      readonly ok: false;
      readonly code: CapitanOtakuContinueErrorCode;
      readonly message: string;
      readonly currentPhase: CapitanOtakuMatchPhase;
      readonly currentRoundNumber: number;
      readonly currentRevealGeneration: number;
    };

export interface CapitanOtakuPlayerPublicState {
  readonly id: string;
  readonly seatIndex: number;
  readonly name: string;
  readonly avatarId: string;
  readonly connected: boolean;
  readonly leftMatch: boolean;
  readonly score: number;
  readonly captainRounds: number;
  readonly roundRole: CapitanOtakuRoundRole;
  readonly lastBidCanonical: string | null;
  readonly placement: number | null;
}

export interface CapitanOtakuRoundRevealPublicState {
  readonly roundNumber: number;
  readonly outcome: CapitanOtakuRoundOutcome;
  readonly exactAnswerCanonical: string;
  readonly explanation: string;
  readonly sourceUrl: string;
  readonly captainId: string | null;
  readonly bidCanonical: string | null;
  readonly pointsDeltaByPlayerId: Readonly<Record<string, number>>;
  readonly rolesByPlayerId: Readonly<Record<string, CapitanOtakuRoundRole>>;
  readonly captainRoundAwardedToPlayerId: string | null;
}

export interface CapitanOtakuPodiumEntry {
  readonly placement: number;
  readonly id: string;
  readonly name: string;
  readonly avatarId: string;
  readonly score: number;
  readonly captainRounds: number;
}

export interface CapitanOtakuPublicState {
  readonly matchId: string;
  readonly phase: CapitanOtakuMatchPhase;
  readonly roundNumber: number;
  readonly totalRounds: number;
  readonly winMode: CapitanOtakuWinMode;
  readonly targetScore: CapitanOtakuTargetScoreOption | null;
  readonly currentQuestion: CapitanOtakuPublicQuestion | null;
  readonly currentBidCanonical: string | null;
  readonly currentCaptainId: string | null;
  readonly turnOrderPlayerIds: readonly string[];
  readonly turnPlayerId: string | null;
  readonly turnSeq: number;
  readonly turnStartedAtMs: number | null;
  readonly turnDurationMs: number;
  readonly turnEndsAtMs: number | null;
  readonly players: readonly CapitanOtakuPlayerPublicState[];
  readonly reveal: CapitanOtakuRoundRevealPublicState | null;
  readonly revealGeneration: number;
  readonly suspenseEndsAtMs: number | null;
  readonly revealStartedAtMs: number | null;
  readonly revealEndsAtMs: number | null;
  readonly revealRequiredPlayerIds: readonly string[];
  readonly revealContinuePlayerIds: readonly string[];
  readonly podium: readonly CapitanOtakuPodiumEntry[];
  readonly isTie: boolean;
  readonly winnerIds: readonly string[];
}

export interface CapitanOtakuCompletedRoundRecord {
  readonly roundNumber: number;
  readonly questionId: string;
  readonly outcome: CapitanOtakuRoundOutcome;
  readonly exactAnswerCanonical: string;
  readonly bidCanonical: string | null;
  readonly captainId: string | null;
  readonly captainRoundAwardedToPlayerId: string | null;
  readonly pointsDeltaByPlayerId: Readonly<Record<string, number>>;
  readonly rolesByPlayerId: Readonly<Record<string, CapitanOtakuRoundRole>>;
}

export interface CapitanOtakuServerSnapshot {
  readonly matchId: string;
  readonly phase: CapitanOtakuMatchPhase;
  readonly roundNumber: number;
  readonly totalRounds: number;
  readonly winMode: CapitanOtakuWinMode;
  readonly targetScore: CapitanOtakuTargetScoreOption | null;
  readonly currentQuestion: CapitanOtakuPreparedQuestion | null;
  readonly currentBidCanonical: string | null;
  readonly currentBidScaled: bigint | null;
  readonly currentCaptainId: string | null;
  readonly turnSeq: number;
  readonly turnStartedAtMs: number | null;
  readonly turnDurationMs: number;
  readonly turnEndsAtMs: number | null;
  readonly roundHistory: readonly CapitanOtakuCompletedRoundRecord[];
  readonly processedActionCount: number;
  readonly scoredRounds: readonly number[];
  readonly revealGeneration: number;
  readonly suspenseEndsAtMs: number | null;
  readonly revealStartedAtMs: number | null;
  readonly revealEndsAtMs: number | null;
  readonly revealRequiredPlayerIds: readonly string[];
  readonly revealContinuePlayerIds: readonly string[];
  readonly podium: readonly CapitanOtakuPodiumEntry[];
}

interface InternalPlayerState {
  readonly id: string;
  readonly seatIndex: number;
  readonly name: string;
  readonly avatarId: string;
  connected: boolean;
  leftMatch: boolean;
  score: number;
  captainRounds: number;
  roundRole: CapitanOtakuRoundRole;
  lastBidCanonical: string | null;
  placement: number | null;
}

export interface CapitanOtakuMatchEngineOptions {
  readonly matchId: string;
  readonly players: readonly CapitanOtakuInitPlayer[];
  readonly questions: readonly CapitanOtakuPreparedQuestion[];
  readonly totalRounds?: number;
  readonly winMode?: CapitanOtakuWinMode;
  readonly targetScore?: CapitanOtakuTargetScoreOption | null;
  readonly turnDurationMs?: number;
  readonly openingTurnDurationMs?: number;
  readonly revealDurationMs?: number;
  readonly revealSuspenseDurationMs?: number;
}

function deepFreezeRecord<T extends Record<string, unknown>>(obj: T): Readonly<T> {
  return Object.freeze({ ...obj });
}

export class CapitanOtakuMatchEngine {
  public readonly matchId: string;
  public readonly totalRounds: number;
  public readonly winMode: CapitanOtakuWinMode;
  public readonly targetScore: CapitanOtakuTargetScoreOption | null;
  public readonly turnDurationMs: number;
  public readonly openingTurnDurationMs: number;
  public readonly revealDurationMs: number;
  public readonly revealSuspenseDurationMs: number;

  private readonly playersById = new Map<string, InternalPlayerState>();
  private readonly seatOrderPlayers: InternalPlayerState[] = [];
  private readonly questions: readonly CapitanOtakuPreparedQuestion[];

  private phase: CapitanOtakuMatchPhase = 'waiting';
  private suspenseEndsAtMs: number | null = null;
  private pendingRoundOutcome: CapitanOtakuRoundOutcome | null = null;
  private roundNumber = 0;
  private currentQuestion: CapitanOtakuPreparedQuestion | null = null;
  private currentTurnOrder: InternalPlayerState[] = [];
  private currentTurnIdx = -1;
  private turnSeq = 0;
  private currentTurnStartedAtMs: number | null = null;
  private currentTurnDurationMs: number = CAPITAN_OTAKU_STANDARD_TURN_MS;
  private turnEndsAtMs: number | null = null;
  private openingTurnUsed = false;

  private currentBidCanonical: string | null = null;
  private currentBidScaled: bigint | null = null;
  private currentCaptainId: string | null = null;

  private reveal: CapitanOtakuRoundRevealPublicState | null = null;
  private revealGeneration = 0;
  private revealStartedAtMs: number | null = null;
  private revealEndsAtMs: number | null = null;
  private revealRequiredPlayerIds: string[] = [];
  private readonly revealContinuePlayerIds = new Set<string>();
  private readonly roundHistory: CapitanOtakuCompletedRoundRecord[] = [];
  private readonly scoredRoundNumbers = new Set<number>();
  private readonly actionResults = new Map<string, CapitanOtakuActionResult>();
  private podium: CapitanOtakuPodiumEntry[] = [];
  private winnerIds: string[] = [];
  private isTie = false;

  constructor(options: CapitanOtakuMatchEngineOptions) {
    if (!options.matchId || !options.matchId.trim()) {
      throw new Error('INVALID_MATCH_ID');
    }
    if (
      !Array.isArray(options.players) ||
      options.players.length < CAPITAN_OTAKU_MIN_PLAYERS ||
      options.players.length > CAPITAN_OTAKU_MAX_PLAYERS
    ) {
      throw new Error(
        `INVALID_PLAYER_COUNT: Se requieren entre ${CAPITAN_OTAKU_MIN_PLAYERS} y ${CAPITAN_OTAKU_MAX_PLAYERS} participantes.`
      );
    }

    const winMode: CapitanOtakuWinMode =
      options.winMode === 'points' ? 'points' : 'rounds';
    const rawTargetScore = options.targetScore ?? CAPITAN_OTAKU_DEFAULT_TARGET_SCORE;
    const targetScore: CapitanOtakuTargetScoreOption | null =
      winMode === 'points'
        ? (CAPITAN_OTAKU_TARGET_SCORE_OPTIONS as readonly number[]).includes(rawTargetScore)
          ? (rawTargetScore as CapitanOtakuTargetScoreOption)
          : (() => {
              throw new Error(
                `INVALID_TARGET_SCORE: Debe ser uno de ${CAPITAN_OTAKU_TARGET_SCORE_OPTIONS.join(', ')}.`
              );
            })()
        : null;

    if (!Array.isArray(options.questions) || options.questions.length === 0) {
      throw new Error('INSUFFICIENT_QUESTIONS: Se requiere al menos 1 pregunta congelada.');
    }

    let totalRounds: number;
    if (winMode === 'points') {
      totalRounds =
        options.totalRounds !== undefined && Number.isInteger(options.totalRounds) && options.totalRounds > 0
          ? Math.min(options.totalRounds, options.questions.length)
          : options.questions.length;
    } else {
      totalRounds = options.totalRounds ?? CAPITAN_OTAKU_TOTAL_ROUNDS;
      if (
        !Number.isInteger(totalRounds) ||
        totalRounds < CAPITAN_OTAKU_MIN_ROUNDS ||
        totalRounds > CAPITAN_OTAKU_MAX_ROUNDS
      ) {
        throw new Error(
          `INVALID_TOTAL_ROUNDS: Debe ser un entero entre ${CAPITAN_OTAKU_MIN_ROUNDS} y ${CAPITAN_OTAKU_MAX_ROUNDS}.`
        );
      }
      if (options.questions.length < totalRounds) {
        throw new Error(`INSUFFICIENT_QUESTIONS: Se requieren al menos ${totalRounds} preguntas congeladas.`);
      }
    }

    const seenIds = new Set<string>();
    const sorted = [...options.players].sort((a, b) => a.seatIndex - b.seatIndex);
    for (const p of sorted) {
      if (!p.id || seenIds.has(p.id)) {
        throw new Error(`DUPLICATE_OR_INVALID_PLAYER_ID: ${p.id}`);
      }
      seenIds.add(p.id);
      const internal: InternalPlayerState = {
        id: p.id,
        seatIndex: p.seatIndex,
        name: p.name,
        avatarId: p.avatarId,
        connected: p.connected !== false,
        leftMatch: false,
        score: 0,
        captainRounds: 0,
        roundRole: 'pending',
        lastBidCanonical: null,
        placement: null,
      };
      this.playersById.set(internal.id, internal);
      this.seatOrderPlayers.push(internal);
    }

    this.matchId = options.matchId.trim();
    this.totalRounds = totalRounds;
    this.winMode = winMode;
    this.targetScore = targetScore;
    this.turnDurationMs = options.turnDurationMs ?? CAPITAN_OTAKU_STANDARD_TURN_MS;
    this.openingTurnDurationMs =
      options.openingTurnDurationMs ?? CAPITAN_OTAKU_OPENING_TURN_MS;
    this.revealDurationMs =
      options.revealDurationMs ?? CAPITAN_OTAKU_REVEAL_DURATION_MS;
    this.revealSuspenseDurationMs = Math.max(
      0,
      options.revealSuspenseDurationMs ?? 0
    );
    this.currentTurnDurationMs = this.turnDurationMs;
    // Congelar referencia inmutable a la secuencia de preguntas entregada por el proveedor
    this.questions = Object.freeze(options.questions.slice(0, totalRounds).map((q) => Object.freeze({ ...q })));
  }

  public getPhase(): CapitanOtakuMatchPhase {
    return this.phase;
  }

  /**
   * Inicia la primera ronda (desde `waiting`) o avanza a la siguiente (desde `scoring`/`next_round`).
   */
  public startNextRound(nowMs: number): CapitanOtakuMatchPhase {
    if (this.phase === 'closed' || this.phase === 'podium') {
      return this.phase;
    }
    if (
      this.phase !== 'waiting' &&
      this.phase !== 'scoring' &&
      this.phase !== 'next_round'
    ) {
      throw new Error(`CANNOT_START_ROUND_FROM_PHASE: ${this.phase}`);
    }

    if (this.hasReachedWinCondition()) {
      this.finalizeMatch();
      return this.phase;
    }

    // Fase intermedia explícita: preparación
    this.phase = 'round_preparing';
    this.roundNumber += 1;
    this.currentQuestion = this.questions[this.roundNumber - 1];
    this.currentBidCanonical = null;
    this.currentBidScaled = null;
    this.currentCaptainId = null;
    this.reveal = null;
    this.clearRevealContinuationState();

    // Rotación +1 por ronda según el orden de asientos
    const count = this.seatOrderPlayers.length;
    const offset = (this.roundNumber - 1) % count;
    this.currentTurnOrder = [];
    for (let i = 0; i < count; i++) {
      const player = this.seatOrderPlayers[(offset + i) % count];
      player.roundRole = player.leftMatch ? 'left' : 'pending';
      player.lastBidCanonical = null;
      this.currentTurnOrder.push(player);
    }

    // Buscar primer participante elegible para iniciar las apuestas
    this.openingTurnUsed = false;
    const firstIdx = this.findNextEligibleIndex(-1);
    if (firstIdx.kind !== 'NEXT_TURN') {
      this.resolveCurrentRound('void', nowMs);
      return this.phase;
    }

    this.phase = 'betting';
    this.currentTurnIdx = firstIdx.idx;
    this.turnSeq += 1;
    // El primer turno efectivo de cada ronda recibe 20s (+5s para leer la pregunta)
    this.openingTurnUsed = true;
    this.currentTurnStartedAtMs = nowMs;
    this.currentTurnDurationMs = this.openingTurnDurationMs;
    this.turnEndsAtMs = nowMs + this.currentTurnDurationMs;
    return this.phase;
  }

  /**
   * Procesa de forma síncrona, atómica e idempotente la acción de un participante.
   */
  public submitAction(params: {
    readonly playerId: string;
    readonly actionId: string;
    readonly turnSeq: number;
    readonly action: CapitanOtakuPlayerAction;
    readonly nowMs: number;
  }): CapitanOtakuActionResult {
    const { playerId, actionId, turnSeq, action, nowMs } = params;

    // 1. Idempotencia estricta por actionId (no re-ejecuta)
    const existing = this.actionResults.get(actionId);
    if (existing) {
      return Object.freeze({ ...existing, deduplicated: true });
    }

    const reject = (
      code: CapitanOtakuActionErrorCode,
      message: string
    ): CapitanOtakuActionResult => {
      const result: CapitanOtakuActionResult = Object.freeze({
        ok: false,
        deduplicated: false,
        actionId,
        code,
        message,
        currentTurnSeq: this.turnSeq,
      });
      this.actionResults.set(actionId, result);
      return result;
    };

    // 2. Fase válida
    if (this.phase !== 'betting') {
      return reject('INVALID_PHASE', `No se aceptan acciones en la fase ${this.phase}.`);
    }

    // 3. Existencia y estado de abandono del participante
    const player = this.playersById.get(playerId);
    if (!player) {
      return reject('PLAYER_NOT_FOUND', 'Participante no encontrado en la partida.');
    }
    if (player.leftMatch || player.roundRole === 'left') {
      return reject('PLAYER_LEFT', 'Un participante que abandonó no puede actuar.');
    }

    // 4. Turno vigente y secuencia
    if (turnSeq !== this.turnSeq) {
      return reject('STALE_TURN', 'La acción pertenece a un turno anterior.');
    }

    const activePlayer = this.currentTurnOrder[this.currentTurnIdx];
    if (!activePlayer || activePlayer.id !== playerId) {
      return reject('NOT_YOUR_TURN', 'No es tu turno.');
    }

    // 5. Expiración estricta (>= turnEndsAtMs)
    if (this.turnEndsAtMs !== null && nowMs >= this.turnEndsAtMs) {
      return reject('TURN_EXPIRED', 'El tiempo del turno ya expiró.');
    }

    // 6. Aplicar acción válida
    if (action.kind === 'raiseBid') {
      const parsed = parseCanonicalDecimal(action.bid);
      if (!parsed.ok) {
        return reject('INVALID_BID', `Apuesta inválida: ${parsed.reason}.`);
      }
      if (this.currentBidScaled !== null) {
        const cmp = compareScaledDecimals(parsed.value.scaled, this.currentBidScaled);
        if (cmp < 0) {
          return reject(
            'BID_MUST_BE_HIGHER',
            'Tu apuesta no puede ser inferior a la apuesta vigente.'
          );
        }
        if (cmp === 0) {
          // Regla actualizada: igualar la apuesta del Capitán convierte al jugador en Tripulante
          // sin cambiar currentCaptainId, currentBid ni la ubicación del sombrero.
          player.roundRole = 'crew';
          player.lastBidCanonical = parsed.value.canonical;
        } else {
          // Apuesta estrictamente superior: nuevo Capitán; el anterior vuelve a pending
          if (this.currentCaptainId !== null && this.currentCaptainId !== player.id) {
            const prevCaptain = this.playersById.get(this.currentCaptainId);
            if (prevCaptain && !prevCaptain.leftMatch) {
              prevCaptain.roundRole = 'pending';
            }
          }
          player.roundRole = 'captain';
          player.lastBidCanonical = parsed.value.canonical;
          this.currentCaptainId = player.id;
          this.currentBidCanonical = parsed.value.canonical;
          this.currentBidScaled = parsed.value.scaled;
        }
      } else {
        // Primera apuesta válida de la ronda: establece el primer Capitán
        player.roundRole = 'captain';
        player.lastBidCanonical = parsed.value.canonical;
        this.currentCaptainId = player.id;
        this.currentBidCanonical = parsed.value.canonical;
        this.currentBidScaled = parsed.value.scaled;
      }
    } else if (action.kind === 'joinCrew' || action.kind === 'desert') {
      if (this.currentCaptainId === null) {
        return reject(
          'NEED_FIRST_CAPTAIN',
          'El primer participante sin Capitán debe realizar una apuesta.'
        );
      }
      player.roundRole = action.kind === 'joinCrew' ? 'crew' : 'desert';
    } else {
      return reject('INVALID_BID', 'Acción no reconocida.');
    }

    const acceptedTurnSeq = this.turnSeq;
    const roundClosed = this.advanceAfterTurnOrClose(nowMs);

    const okResult: CapitanOtakuActionResult = Object.freeze({
      ok: true,
      deduplicated: false,
      actionId,
      acceptedTurnSeq,
      phase: this.phase,
      currentCaptainId: this.currentCaptainId,
      currentBidCanonical: this.currentBidCanonical,
      roundClosed,
    });
    this.actionResults.set(actionId, okResult);
    return okResult;
  }

  /**
   * Comprueba y aplica timeout del turno actual si corresponde.
   * Es completamente idempotente frente a llamadas repetidas o `turnSeq` obsoletos.
   */
  public handleTimeout(params: {
    readonly expectedTurnSeq: number;
    readonly nowMs: number;
  }): boolean {
    if (this.phase !== 'betting') return false;
    if (params.expectedTurnSeq !== this.turnSeq) return false;
    if (this.turnEndsAtMs === null || params.nowMs < this.turnEndsAtMs) return false;

    const currentPlayer = this.currentTurnOrder[this.currentTurnIdx];
    if (!currentPlayer) return false;

    // Regla Lote 5 (Ciclo #4):
    // - Si NO existe Capitán/apuesta aún: el timeout registra apuesta numérica válida `0` y toma la capitanía.
    // - Si YA existe Capitán/apuesta vigente: pasa automáticamente a `desert` (salto + salvavidas amarillo).
    if (!currentPlayer.leftMatch && currentPlayer.roundRole === 'pending') {
      if (this.currentCaptainId === null) {
        currentPlayer.roundRole = 'captain';
        currentPlayer.lastBidCanonical = '0';
        this.currentCaptainId = currentPlayer.id;
        this.currentBidCanonical = '0';
        this.currentBidScaled = 0n;
      } else {
        currentPlayer.roundRole = 'desert';
      }
    }

    this.advanceAfterTurnOrClose(params.nowMs);
    return true;
  }

  /**
   * Actualiza estado de conexión temporal sin eliminar ni invalidar la apuesta del Capitán.
   */
  public setPlayerConnection(playerId: string, connected: boolean): boolean {
    const player = this.playersById.get(playerId);
    if (!player || player.leftMatch) return false;
    player.connected = connected;
    return true;
  }

  /**
   * Marca abandono definitivo (`left`).
   * - Nunca bloquea la ronda.
   * - Si el Capitán vigente abandona, su apuesta deja de ser válida y la ronda se anula (`void`).
   */
  public markPlayerLeft(playerId: string, nowMs: number): boolean {
    const player = this.playersById.get(playerId);
    if (!player || player.leftMatch) return false;

    player.connected = false;
    player.leftMatch = true;
    const wasCaptain = this.currentCaptainId === playerId;
    const wasActiveTurn =
      this.phase === 'betting' &&
      this.currentTurnOrder[this.currentTurnIdx]?.id === playerId;

    player.roundRole = 'left';

    if (this.phase === 'betting') {
      if (wasCaptain) {
        this.currentCaptainId = null;
        this.currentBidCanonical = null;
        this.currentBidScaled = null;
        this.resolveCurrentRound('void', nowMs);
        return true;
      }

      if (wasActiveTurn) {
        this.advanceAfterTurnOrClose(nowMs);
        return true;
      }
    } else if (this.phase === 'round_reveal') {
      // Abandono explícito durante revelación: retirar del conjunto requerido.
      // Si los restantes ya confirmaron consenso, avanzar inmediatamente.
      this.revealRequiredPlayerIds = this.revealRequiredPlayerIds.filter((id) => id !== playerId);
      this.revealContinuePlayerIds.delete(playerId);
      if (this.revealRequiredPlayerIds.length === 0 || this.hasRevealConsensus()) {
        this.advanceAfterReveal();
      }
      return true;
    }

    return true;
  }

  /**
   * Registra de forma atómica e idempotente la confirmación de "Continuar" en `round_reveal`.
   * Cuando todos los participantes requeridos confirman, avanza inmediatamente a `next_round` o `podium`.
   */
  public confirmContinue(params: {
    readonly playerId: string;
    readonly roundNumber: number;
    readonly nowMs: number;
  }): CapitanOtakuContinueResult {
    const reject = (
      code: CapitanOtakuContinueErrorCode,
      message: string
    ): CapitanOtakuContinueResult =>
      Object.freeze({
        ok: false,
        code,
        message,
        currentPhase: this.phase,
        currentRoundNumber: this.roundNumber,
        currentRevealGeneration: this.revealGeneration,
      });

    if (this.phase !== 'round_reveal') {
      return reject('INVALID_PHASE', `No se puede continuar en la fase ${this.phase}.`);
    }
    if (params.roundNumber !== this.roundNumber) {
      return reject('STALE_ROUND', 'La confirmación pertenece a una ronda anterior.');
    }

    const player = this.playersById.get(params.playerId);
    if (!player) {
      return reject('PLAYER_NOT_FOUND', 'Participante no encontrado en la partida.');
    }
    if (player.leftMatch || player.roundRole === 'left') {
      return reject('PLAYER_LEFT', 'Un participante que abandonó no puede continuar.');
    }
    if (!this.revealRequiredPlayerIds.includes(params.playerId)) {
      return reject('NOT_REQUIRED', 'El participante no forma parte del grupo requerido.');
    }
    if (this.revealEndsAtMs !== null && params.nowMs >= this.revealEndsAtMs) {
      return reject('REVEAL_EXPIRED', 'El tiempo para confirmar ya expiró.');
    }

    const roundNumber = this.roundNumber;
    const revealGeneration = this.revealGeneration;
    if (this.revealContinuePlayerIds.has(params.playerId)) {
      return Object.freeze({
        ok: true,
        deduplicated: true,
        roundNumber,
        revealGeneration,
        consensusReached: this.hasRevealConsensus(),
        advanced: false,
        phase: this.phase,
      });
    }

    this.revealContinuePlayerIds.add(params.playerId);
    const consensusReached = this.hasRevealConsensus();
    let advanced = false;
    if (consensusReached) {
      this.advanceAfterReveal();
      advanced = true;
    }

    return Object.freeze({
      ok: true,
      deduplicated: false,
      roundNumber,
      revealGeneration,
      consensusReached,
      advanced,
      phase: this.phase,
    });
  }

  /**
   * Avance automático e idempotente cuando vence el deadline de 10s en `round_reveal`.
   * Nunca penaliza a quien no confirmó.
   */
  public handleRevealTimeout(params: {
    readonly expectedRoundNumber: number;
    readonly expectedRevealGeneration?: number;
    readonly nowMs: number;
  }): boolean {
    if (this.phase !== 'round_reveal') return false;
    if (params.expectedRoundNumber !== this.roundNumber) return false;
    if (
      params.expectedRevealGeneration !== undefined &&
      params.expectedRevealGeneration !== this.revealGeneration
    ) {
      return false;
    }
    if (this.revealEndsAtMs === null || params.nowMs < this.revealEndsAtMs) return false;

    this.advanceAfterReveal();
    return true;
  }

  private hasRevealConsensus(): boolean {
    if (this.revealRequiredPlayerIds.length === 0) return false;
    return this.revealRequiredPlayerIds.every((id) => this.revealContinuePlayerIds.has(id));
  }

  /**
   * Avance automático desde el suspenso de 3s hacia `round_reveal`.
   * Aquí recién se consolidan las puntuaciones y se inician los 10s completos de revelación.
   */
  public finishRevealSuspense(params: {
    readonly expectedRoundNumber: number;
    readonly nowMs: number;
  }): boolean {
    if (this.phase !== 'round_suspense') return false;
    if (params.expectedRoundNumber !== this.roundNumber) return false;
    if (this.suspenseEndsAtMs === null || params.nowMs < this.suspenseEndsAtMs) return false;

    const outcome = this.pendingRoundOutcome ?? 'void';
    this.suspenseEndsAtMs = null;
    this.pendingRoundOutcome = null;
    this.resolveCurrentRound(outcome, params.nowMs);
    return true;
  }

  private clearRevealContinuationState(): void {
    this.suspenseEndsAtMs = null;
    this.pendingRoundOutcome = null;
    this.revealStartedAtMs = null;
    this.revealEndsAtMs = null;
    this.revealRequiredPlayerIds = [];
    this.revealContinuePlayerIds.clear();
  }

  private hasReachedWinCondition(): boolean {
    if (this.winMode === 'points' && this.targetScore !== null) {
      if (this.seatOrderPlayers.some((p) => p.score >= this.targetScore!)) {
        return true;
      }
      return this.roundNumber >= this.questions.length;
    }
    return this.roundNumber >= this.totalRounds;
  }

  /**
   * Transición explícita tras mostrar la revelación hacia `next_round` o `podium`.
   */
  public advanceAfterReveal(): CapitanOtakuMatchPhase {
    if (this.phase !== 'round_reveal' && this.phase !== 'scoring') {
      return this.phase;
    }
    this.clearRevealContinuationState();
    if (this.hasReachedWinCondition()) {
      this.finalizeMatch();
      return this.phase;
    }
    this.phase = 'next_round';
    return this.phase;
  }

  public closeMatch(): void {
    this.phase = 'closed';
  }

  private findNextEligibleIndex(
    fromIdx: number
  ):
    | { readonly kind: 'NEXT_TURN'; readonly idx: number }
    | { readonly kind: 'RETURN_TO_CAPTAIN'; readonly idx: number }
    | { readonly kind: 'NO_ELIGIBLE_LEFT' } {
    const len = this.currentTurnOrder.length;
    for (let step = 1; step <= len; step++) {
      const idx = (fromIdx + step) % len;
      const candidate = this.currentTurnOrder[idx];
      if (!candidate) continue;
      if (candidate.id === this.currentCaptainId) {
        return { kind: 'RETURN_TO_CAPTAIN', idx };
      }
      if (!candidate.leftMatch && candidate.roundRole === 'pending') {
        return { kind: 'NEXT_TURN', idx };
      }
    }
    return { kind: 'NO_ELIGIBLE_LEFT' };
  }

  private advanceAfterTurnOrClose(nowMs: number): boolean {
    const next = this.findNextEligibleIndex(this.currentTurnIdx);
    if (next.kind === 'RETURN_TO_CAPTAIN' || next.kind === 'NO_ELIGIBLE_LEFT') {
      this.closeBettingAndResolve(nowMs);
      return true;
    }

    this.currentTurnIdx = next.idx;
    this.turnSeq += 1;
    // Turnos posteriores (incluido ex-Capitán que vuelve a pending) reciben 15s estándar
    this.openingTurnUsed = true;
    this.currentTurnStartedAtMs = nowMs;
    this.currentTurnDurationMs = this.turnDurationMs;
    this.turnEndsAtMs = nowMs + this.currentTurnDurationMs;
    return false;
  }

  private closeBettingAndResolve(nowMs: number): void {
    this.phase = 'round_closing';
    this.currentTurnStartedAtMs = null;
    this.turnEndsAtMs = null;

    const outcome: CapitanOtakuRoundOutcome =
      this.currentCaptainId === null ||
      this.currentBidScaled === null ||
      this.currentQuestion === null
        ? 'void'
        : doesBidSurvive(
            this.currentBidScaled,
            this.currentQuestion.exactAnswerScaled
          )
          ? 'survive'
          : 'sink';

    if (this.revealSuspenseDurationMs > 0) {
      this.phase = 'round_suspense';
      this.pendingRoundOutcome = outcome;
      this.suspenseEndsAtMs = nowMs + this.revealSuspenseDurationMs;
      return;
    }

    this.resolveCurrentRound(outcome, nowMs);
  }

  /**
   * Calcula y consolida puntuaciones de forma estrictamente idempotente por `roundNumber`.
   * Respeta puntuaciones negativas (SIN Math.max(0, score)).
   */
  public resolveCurrentRound(
    outcome: CapitanOtakuRoundOutcome,
    nowMs: number = Date.now()
  ): CapitanOtakuRoundRevealPublicState {
    if (this.scoredRoundNumbers.has(this.roundNumber) && this.reveal) {
      return this.reveal;
    }

    const question = this.currentQuestion;
    if (!question) {
      throw new Error('NO_ACTIVE_QUESTION');
    }

    const pointsDelta: Record<string, number> = {};
    const rolesSnapshot: Record<string, CapitanOtakuRoundRole> = {};
    let captainRoundAwardedToPlayerId: string | null = null;

    for (const p of this.seatOrderPlayers) {
      rolesSnapshot[p.id] = p.roundRole;
      let delta = 0;

      if (outcome !== 'void') {
        if (outcome === 'survive') {
          if (p.id === this.currentCaptainId) delta = 4;
          else if (p.roundRole === 'crew') delta = 2;
        } else if (outcome === 'sink') {
          if (p.id === this.currentCaptainId) delta = -1;
          else if (p.roundRole === 'desert') delta = 2;
        }
      }

      pointsDelta[p.id] = delta;
      // NUNCA acotar a 0: la penalización -1 del Capitán debe conservarse
      p.score += delta;
    }

    if (outcome !== 'void' && this.currentCaptainId !== null) {
      const captain = this.playersById.get(this.currentCaptainId);
      if (captain) {
        captain.captainRounds += 1;
        captainRoundAwardedToPlayerId = captain.id;
      }
    }

    this.scoredRoundNumbers.add(this.roundNumber);
    this.phase = 'round_reveal';
    this.currentTurnStartedAtMs = null;
    this.turnEndsAtMs = null;
    this.revealGeneration += 1;
    this.revealStartedAtMs = nowMs;
    this.revealEndsAtMs = nowMs + this.revealDurationMs;
    this.revealRequiredPlayerIds = this.seatOrderPlayers
      .filter((p) => !p.leftMatch)
      .map((p) => p.id);
    this.revealContinuePlayerIds.clear();

    const revealState: CapitanOtakuRoundRevealPublicState = Object.freeze({
      roundNumber: this.roundNumber,
      outcome,
      exactAnswerCanonical: question.exactAnswerCanonical,
      explanation: question.explanation,
      sourceUrl: question.sourceUrl,
      captainId: outcome === 'void' ? null : this.currentCaptainId,
      bidCanonical: outcome === 'void' ? null : this.currentBidCanonical,
      pointsDeltaByPlayerId: deepFreezeRecord(pointsDelta),
      rolesByPlayerId: deepFreezeRecord(rolesSnapshot),
      captainRoundAwardedToPlayerId,
    });

    this.reveal = revealState;
    this.roundHistory.push(
      Object.freeze({
        roundNumber: this.roundNumber,
        questionId: question.questionId,
        outcome,
        exactAnswerCanonical: question.exactAnswerCanonical,
        bidCanonical: outcome === 'void' ? null : this.currentBidCanonical,
        captainId: outcome === 'void' ? null : this.currentCaptainId,
        captainRoundAwardedToPlayerId,
        pointsDeltaByPlayerId: deepFreezeRecord(pointsDelta),
        rolesByPlayerId: deepFreezeRecord(rolesSnapshot),
      })
    );

    return revealState;
  }

  private finalizeMatch(): void {
    const sorted = [...this.seatOrderPlayers].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.captainRounds - a.captainRounds;
    });

    const podiumEntries: CapitanOtakuPodiumEntry[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      let placement = i + 1;
      if (i > 0) {
        const prev = sorted[i - 1];
        if (prev.score === p.score && prev.captainRounds === p.captainRounds) {
          placement = podiumEntries[i - 1].placement;
        }
      }
      p.placement = placement;
      podiumEntries.push(
        Object.freeze({
          placement,
          id: p.id,
          name: p.name,
          avatarId: p.avatarId,
          score: p.score,
          captainRounds: p.captainRounds,
        })
      );
    }

    this.podium = podiumEntries;
    this.winnerIds = podiumEntries.filter((e) => e.placement === 1).map((e) => e.id);
    this.isTie = this.winnerIds.length > 1;
    this.phase = 'podium';
    this.currentTurnStartedAtMs = null;
    this.turnEndsAtMs = null;
  }

  /**
   * Proyección pública segura para enviar a los clientes.
   * Nunca incluye `exactAnswer`, `explanation` ni `sourceUrl` antes de `round_reveal`.
   */
  public getPublicState(): CapitanOtakuPublicState {
    const turnPlayer =
      this.phase === 'betting' && this.currentTurnIdx >= 0
        ? this.currentTurnOrder[this.currentTurnIdx]?.id ?? null
        : null;

    const exposeReveal =
      this.phase === 'round_reveal' ||
      this.phase === 'scoring' ||
      this.phase === 'next_round' ||
      this.phase === 'podium' ||
      this.phase === 'closed';

    return Object.freeze({
      matchId: this.matchId,
      phase: this.phase,
      roundNumber: this.roundNumber,
      totalRounds: this.totalRounds,
      winMode: this.winMode,
      targetScore: this.targetScore,
      currentQuestion: this.currentQuestion
        ? toPublicCapitanOtakuQuestion(this.currentQuestion)
        : null,
      currentBidCanonical: this.currentBidCanonical,
      currentCaptainId: this.currentCaptainId,
      turnOrderPlayerIds: Object.freeze(this.currentTurnOrder.map((p) => p.id)),
      turnPlayerId: turnPlayer,
      turnSeq: this.turnSeq,
      turnStartedAtMs: this.phase === 'betting' ? this.currentTurnStartedAtMs : null,
      turnDurationMs: this.currentTurnDurationMs,
      turnEndsAtMs: this.turnEndsAtMs,
      players: Object.freeze(
        this.seatOrderPlayers.map((p) =>
          Object.freeze({
            id: p.id,
            seatIndex: p.seatIndex,
            name: p.name,
            avatarId: p.avatarId,
            connected: p.connected,
            leftMatch: p.leftMatch,
            score: p.score,
            captainRounds: p.captainRounds,
            roundRole: p.roundRole,
            lastBidCanonical: p.lastBidCanonical,
            placement: p.placement,
          })
        )
      ),
      reveal: exposeReveal && this.reveal ? Object.freeze({
        ...this.reveal,
        pointsDeltaByPlayerId: deepFreezeRecord({ ...this.reveal.pointsDeltaByPlayerId }),
        rolesByPlayerId: deepFreezeRecord({ ...this.reveal.rolesByPlayerId }),
      }) : null,
      revealGeneration: this.revealGeneration,
      suspenseEndsAtMs: this.phase === 'round_suspense' ? this.suspenseEndsAtMs : null,
      revealStartedAtMs: this.phase === 'round_reveal' ? this.revealStartedAtMs : null,
      revealEndsAtMs: this.phase === 'round_reveal' ? this.revealEndsAtMs : null,
      revealRequiredPlayerIds: Object.freeze(
        this.phase === 'round_reveal' ? [...this.revealRequiredPlayerIds] : []
      ),
      revealContinuePlayerIds: Object.freeze(
        this.phase === 'round_reveal' ? Array.from(this.revealContinuePlayerIds) : []
      ),
      podium: Object.freeze(this.podium.map((e) => Object.freeze({ ...e }))),
      isTie: this.isTie,
      winnerIds: Object.freeze([...this.winnerIds]),
    });
  }

  /**
   * Instantánea exclusiva del servidor (para persistencia/auditoría futura).
   */
  public getServerSnapshot(): CapitanOtakuServerSnapshot {
    return Object.freeze({
      matchId: this.matchId,
      phase: this.phase,
      roundNumber: this.roundNumber,
      totalRounds: this.totalRounds,
      winMode: this.winMode,
      targetScore: this.targetScore,
      currentQuestion: this.currentQuestion ? Object.freeze({ ...this.currentQuestion }) : null,
      currentBidCanonical: this.currentBidCanonical,
      currentBidScaled: this.currentBidScaled,
      currentCaptainId: this.currentCaptainId,
      turnSeq: this.turnSeq,
      turnStartedAtMs: this.currentTurnStartedAtMs,
      turnDurationMs: this.currentTurnDurationMs,
      turnEndsAtMs: this.turnEndsAtMs,
      roundHistory: Object.freeze(this.roundHistory.map((r) => Object.freeze({ ...r }))),
      processedActionCount: this.actionResults.size,
      scoredRounds: Object.freeze(Array.from(this.scoredRoundNumbers)),
      revealGeneration: this.revealGeneration,
      suspenseEndsAtMs: this.suspenseEndsAtMs,
      revealStartedAtMs: this.revealStartedAtMs,
      revealEndsAtMs: this.revealEndsAtMs,
      revealRequiredPlayerIds: Object.freeze([...this.revealRequiredPlayerIds]),
      revealContinuePlayerIds: Object.freeze(Array.from(this.revealContinuePlayerIds)),
      podium: Object.freeze(this.podium.map((e) => Object.freeze({ ...e }))),
    });
  }
}
