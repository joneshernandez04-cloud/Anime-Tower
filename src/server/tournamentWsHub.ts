import crypto from 'node:crypto';
import type { ClientRoomMessage } from '../game/roomTypes.ts';
import { buildInfiniteSeedQuestions } from '../game/questionBank.ts';
import type { RoomManager, RoomSocketLike } from './roomManager.ts';
import {
  TournamentCoordinator,
  type TournamentCoordinatorEvent,
  type TournamentMatchRuntime,
  type TournamentQuestionPreparer,
} from './tournamentCoordinator.ts';
import {
  TournamentRepository,
  TournamentRepositoryError,
  type AuthenticatedParticipantIdentity,
  type PublicTournamentStateDTO,
} from './tournamentRepository.ts';

export interface TournamentWsHubOptions {
  repo: TournamentRepository;
  roomManager: RoomManager;
  questionPreparer?: TournamentQuestionPreparer;
  onWarn?: (message: string) => void;
}

function sendJson(socket: RoomSocketLike, payload: unknown): void {
  if (socket.readyState !== 1) return;
  try {
    socket.send(JSON.stringify(payload));
  } catch {
    // ignore broken socket writes
  }
}

function defaultQuestionPreparer(): TournamentQuestionPreparer {
  return async ({ tournamentId, topicId, roundNumber }) => {
    const { seedQuestions } = buildInfiniteSeedQuestions(topicId, []);
    const roundSeed = crypto
      .createHash('sha256')
      .update(`${tournamentId}:${topicId}:r${roundNumber}`)
      .digest('hex')
      .slice(0, 32);
    return {
      questions: seedQuestions.map((q) => structuredClone(q)),
      providerVersion: 'local-seed-v1',
      roundSeed,
    };
  };
}

/**
 * Coordinates independent WebSocket subscriptions for Online Tournaments without
 * altering RoomManager.socketMembership or leaking private Versus engine state.
 */
export class TournamentWsHub {
  public readonly repo: TournamentRepository;
  public readonly coordinator: TournamentCoordinator;
  private readonly roomManager: RoomManager;

  /** Independent subscription maps (never coupled to RoomManager.socketMembership). */
  private readonly socketToTournaments = new Map<RoomSocketLike, Set<string>>();
  private readonly tournamentToSockets = new Map<string, Set<RoomSocketLike>>();
  private readonly socketToAccountId = new Map<RoomSocketLike, string>();
  private readonly accountIdToSockets = new Map<string, Set<RoomSocketLike>>();

  constructor(options: TournamentWsHubOptions) {
    this.repo = options.repo;
    this.roomManager = options.roomManager;

    const runtime: TournamentMatchRuntime = {
      reserveMatchRoom: async (ctx) => {
        const res = this.roomManager.reserveTournamentMatchRoom({
          tournamentId: ctx.tournamentId,
          matchId: ctx.matchId,
          roundNumber: ctx.roundNumber,
          allowedPlayerIds: ctx.allowedPlayerIds,
          topicId: ctx.topicId,
          towerId: ctx.towerId,
          preloadedQuestions: ctx.preloadedQuestions,
          roundSeed: ctx.roundSeed,
          onMatchFinished: (result) => {
            void this.coordinator.handleMatchFinished({
              tournamentId: result.tournamentId,
              matchId: result.matchId,
              isTie: result.isTie,
              winnerPlayerId: result.winnerAccountPlayerId,
              loserPlayerId: result.loserAccountPlayerId,
              finishReason: result.finishReason,
            });
          },
        });
        return { roomCode: res.roomCode };
      },
      startMatchesSimultaneously: async (params) => {
        return this.roomManager.startTournamentMatchesSimultaneously(params);
      },
      releaseMatchRoom: async (params) => {
        this.roomManager.releaseTournamentMatchRoom({
          tournamentId: params.tournamentId,
          matchId: params.matchId,
          roomCode: params.roomCode,
        });
      },
      hasLiveMatch: (matchId) => this.roomManager.hasLiveTournamentMatch(matchId),
    };

    this.coordinator = new TournamentCoordinator({
      repo: this.repo,
      runtime,
      questionPreparer: options.questionPreparer ?? defaultQuestionPreparer(),
      onEvent: (event) => this.handleCoordinatorEvent(event),
      onWarn: options.onWarn,
    });
  }

  public dispose(): void {
    this.coordinator.stop();
    this.socketToTournaments.clear();
    this.tournamentToSockets.clear();
    this.socketToAccountId.clear();
    this.accountIdToSockets.clear();
  }

  public subscribe(
    socket: RoomSocketLike,
    tournamentId: string,
    accountPlayerId?: string | null
  ): void {
    let tSet = this.socketToTournaments.get(socket);
    if (!tSet) {
      tSet = new Set();
      this.socketToTournaments.set(socket, tSet);
    }
    tSet.add(tournamentId);

    let sSet = this.tournamentToSockets.get(tournamentId);
    if (!sSet) {
      sSet = new Set();
      this.tournamentToSockets.set(tournamentId, sSet);
    }
    sSet.add(socket);

    if (accountPlayerId) {
      this.socketToAccountId.set(socket, accountPlayerId);
      let accSockets = this.accountIdToSockets.get(accountPlayerId);
      if (!accSockets) {
        accSockets = new Set();
        this.accountIdToSockets.set(accountPlayerId, accSockets);
      }
      accSockets.add(socket);
    }
  }

  public unsubscribe(socket: RoomSocketLike, tournamentId: string): void {
    const tSet = this.socketToTournaments.get(socket);
    if (tSet) {
      tSet.delete(tournamentId);
      if (tSet.size === 0) {
        this.socketToTournaments.delete(socket);
      }
    }
    const sSet = this.tournamentToSockets.get(tournamentId);
    if (sSet) {
      sSet.delete(socket);
      if (sSet.size === 0) {
        this.tournamentToSockets.delete(tournamentId);
      }
    }
  }

  public cleanupSocket(socket: RoomSocketLike): void {
    const tSet = this.socketToTournaments.get(socket);
    if (tSet) {
      for (const tournamentId of tSet) {
        const sSet = this.tournamentToSockets.get(tournamentId);
        if (sSet) {
          sSet.delete(socket);
          if (sSet.size === 0) {
            this.tournamentToSockets.delete(tournamentId);
          }
        }
      }
      this.socketToTournaments.delete(socket);
    }

    const accountId = this.socketToAccountId.get(socket);
    if (accountId) {
      const accSockets = this.accountIdToSockets.get(accountId);
      if (accSockets) {
        accSockets.delete(socket);
        if (accSockets.size === 0) {
          this.accountIdToSockets.delete(accountId);
        }
      }
      this.socketToAccountId.delete(socket);
    }
  }

  public getSubscriberCount(tournamentId: string): number {
    return this.tournamentToSockets.get(tournamentId)?.size ?? 0;
  }

  public broadcastState(tournamentId: string, state: PublicTournamentStateDTO): void {
    const sockets = this.tournamentToSockets.get(tournamentId);
    if (!sockets || sockets.size === 0) return;
    const payload = { type: 'tournament:state', state };
    for (const sock of sockets) {
      sendJson(sock, payload);
    }
  }

  private handleCoordinatorEvent(event: TournamentCoordinatorEvent): void {
    switch (event.type) {
      case 'round_prepared':
        this.broadcastState(event.tournamentId, event.state);
        if (event.roundNumber > 1) {
          const sockets = this.tournamentToSockets.get(event.tournamentId);
          if (sockets) {
            const payload = {
              type: 'tournament:round-advanced',
              tournamentId: event.tournamentId,
              roundNumber: event.roundNumber,
            };
            for (const sock of sockets) sendJson(sock, payload);
          }
        }
        break;
      case 'match_assigned': {
        // Strictly private to the 2 assigned players (NEVER broadcast to spectators)
        const payload = {
          type: 'tournament:match-assigned',
          tournamentId: event.tournamentId,
          matchId: event.matchId,
          roundNumber: event.roundNumber,
          roomCode: event.roomCode,
        };
        for (const playerId of event.allowedPlayerIds) {
          const playerSockets = this.accountIdToSockets.get(playerId);
          if (!playerSockets) continue;
          for (const sock of playerSockets) {
            if (this.socketToTournaments.get(sock)?.has(event.tournamentId)) {
              sendJson(sock, payload);
            }
          }
        }
        break;
      }
      case 'match_resolved':
      case 'tournament_completed':
      case 'tournament_cancelled':
        this.broadcastState(event.tournamentId, event.state);
        break;
      case 'round_started':
      case 'match_suspended':
        break;
    }
  }

  public async handleMessage(
    msg: ClientRoomMessage,
    socket: RoomSocketLike,
    identity: AuthenticatedParticipantIdentity | null
  ): Promise<boolean> {
    try {
      switch (msg.type) {
        case 'tournament:create': {
          if (!identity) {
            sendJson(socket, {
              type: 'tournament:error',
              code: 'UNAUTHORIZED',
              message: 'Debes iniciar sesión para crear un torneo.',
            });
            return true;
          }
          const state = await this.repo.createTournament({
            host: identity,
            topicId: msg.topicId,
            towerId: msg.towerId ?? null,
            maxPlayers: msg.maxPlayers,
          });
          this.subscribe(socket, state.id, identity.playerId);
          sendJson(socket, { type: 'tournament:state', state });
          return true;
        }
        case 'tournament:join': {
          if (!identity) {
            sendJson(socket, {
              type: 'tournament:error',
              code: 'UNAUTHORIZED',
              message: 'Debes iniciar sesión para inscribirte en un torneo.',
            });
            return true;
          }
          const { state } = await this.repo.joinTournament({
            code: msg.code,
            player: identity,
          });
          this.subscribe(socket, state.id, identity.playerId);
          this.broadcastState(state.id, state);
          sendJson(socket, { type: 'tournament:state', state });
          return true;
        }
        case 'tournament:leave': {
          if (!identity) {
            sendJson(socket, {
              type: 'tournament:error',
              code: 'UNAUTHORIZED',
              message: 'Debes iniciar sesión para salir del torneo.',
            });
            return true;
          }
          const { state } = await this.repo.leaveTournament({
            tournamentId: msg.tournamentId,
            playerId: identity.playerId,
          });
          this.unsubscribe(socket, msg.tournamentId);
          this.broadcastState(state.id, state);
          return true;
        }
        case 'tournament:start': {
          if (!identity) {
            sendJson(socket, {
              type: 'tournament:error',
              code: 'UNAUTHORIZED',
              message: 'Debes iniciar sesión para iniciar el torneo.',
            });
            return true;
          }
          const state = await this.coordinator.startTournament({
            tournamentId: msg.tournamentId,
            requesterPlayerId: identity.playerId,
          });
          this.broadcastState(state.id, state);
          return true;
        }
        case 'tournament:spectate': {
          const state = await this.repo.getTournamentByCode(msg.code);
          if (!state) {
            sendJson(socket, {
              type: 'tournament:error',
              code: 'TOURNAMENT_NOT_FOUND',
              message: 'Torneo no encontrado.',
            });
            return true;
          }
          this.subscribe(socket, state.id, identity?.playerId ?? null);
          sendJson(socket, { type: 'tournament:state', state });
          return true;
        }
        case 'tournament:sync': {
          const state = await this.repo.getPublicTournamentState(msg.tournamentId);
          if (!state) {
            sendJson(socket, {
              type: 'tournament:error',
              code: 'TOURNAMENT_NOT_FOUND',
              message: 'Torneo no encontrado.',
            });
            return true;
          }
          this.subscribe(socket, state.id, identity?.playerId ?? null);
          sendJson(socket, { type: 'tournament:state', state });

          // Re-send active match assignment on reload/reconnect ONLY to the authorized authenticated seat
          if (identity && state.status === 'in_progress') {
            const activeMatches = await this.repo.listActiveOrCheckInMatches(
              state.id,
              state.currentRound
            );
            const myMatch = activeMatches.find(
              (m) =>
                Boolean(m.roomCode) &&
                (m.slotAPlayerId === identity.playerId ||
                  m.slotBPlayerId === identity.playerId)
            );
            if (myMatch && myMatch.roomCode) {
              sendJson(socket, {
                type: 'tournament:match-assigned',
                tournamentId: state.id,
                matchId: myMatch.id,
                roundNumber: myMatch.roundNumber,
                roomCode: myMatch.roomCode,
              });
            }
          }
          return true;
        }
        default:
          return false;
      }
    } catch (err) {
      if (err instanceof TournamentRepositoryError) {
        sendJson(socket, {
          type: 'tournament:error',
          code: err.code,
          message: err.message,
        });
      } else {
        sendJson(socket, {
          type: 'tournament:error',
          code: 'INTERNAL_ERROR',
          message: 'Error al procesar la solicitud de torneo.',
        });
      }
      return true;
    }
  }
}
