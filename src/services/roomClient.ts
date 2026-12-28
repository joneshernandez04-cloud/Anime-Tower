import type {
  CapitanOtakuActionPayload,
  CapitanOtakuRoundsOption,
  CapitanOtakuTargetScoreOption,
  CapitanOtakuTurnSecondsOption,
  CapitanOtakuWinMode,
  ClientRoomMessage,
  OnlineRoomChatMessage,
  OnlineRoomMode,
  OnlineRoomPreview,
  OnlineRoomState,
  OnlineTopicSelectionMode,
  RoomVisibility,
  ServerRoomMessage,
  TowerRushTowerFloors,
} from '../game/roomTypes';
import type { TowerId } from '../game/towerIds';
import type { RoulettePoolFilter } from '../game/types';

export interface RoomSessionCredentials {
  code: string;
  playerId: string;
  playerToken: string;
}

export type ServerWakeupState = 'idle' | 'waking' | 'timeout';

export interface RoomPreviewResult extends OnlineRoomPreview {
  serverWaking?: boolean;
}

export interface RoomClientListeners {
  onState: (state: OnlineRoomState, clockOffsetMs: number) => void;
  onJoined: (creds: RoomSessionCredentials, state: OnlineRoomState, clockOffsetMs: number) => void;
  onError: (message: string, code?: string) => void;
  onKicked: (reason: string) => void;
  onChatMessage?: (message: OnlineRoomChatMessage) => void;
  onChatHistory?: (messages: OnlineRoomChatMessage[]) => void;
  onVersusAnswerFeedback?: (
    feedback: Extract<ServerRoomMessage, { type: 'versus:answer-feedback' }>
  ) => void;
  onTowerRushAnswerFeedback?: (
    feedback: Extract<ServerRoomMessage, { type: 'rush:answer-feedback' }>
  ) => void;
  onCaptainActionAccepted?: (
    ack: Extract<ServerRoomMessage, { type: 'captain:action-accepted' }>
  ) => void;
  onCaptainActionRejected?: (
    err: Extract<ServerRoomMessage, { type: 'captain:action-rejected' }>
  ) => void;
  onReconnectingChange?: (reconnecting: boolean) => void;
  onWakeupStateChange?: (state: ServerWakeupState) => void;
  onTournamentState?: (state: unknown) => void;
  onTournamentMatchAssigned?: (
    assignment: Extract<ServerRoomMessage, { type: 'tournament:match-assigned' }>
  ) => void;
  onTournamentRoundAdvanced?: (
    event: Extract<ServerRoomMessage, { type: 'tournament:round-advanced' }>
  ) => void;
  onTournamentError?: (message: string, code?: string) => void;
  onDirectorySnapshot?: (
    snapshot: Extract<ServerRoomMessage, { type: 'directory:snapshot' }>
  ) => void;
  onDirectoryUpdated?: (
    update: Extract<ServerRoomMessage, { type: 'directory:updated' }>
  ) => void;
  onQuickMatchStatus?: (
    status: Extract<ServerRoomMessage, { type: 'quickmatch:status' }>
  ) => void;
}

const COLD_START_HINT_DELAY_MS = 3_000;
const COLD_START_MAX_WAIT_MS = 65_000;

function buildRoomWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/rooms`;
}

export async function fetchRoomPreview(code: string): Promise<RoomPreviewResult> {
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (normalized.length !== 6) {
    return { exists: false, code: normalized };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(normalized)}`, {
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      return { exists: false, code: normalized, serverWaking: true };
    }
    if (!res.ok) {
      return { exists: false, code: normalized };
    }
    return (await res.json()) as RoomPreviewResult;
  } catch {
    clearTimeout(timeout);
    return { exists: false, code: normalized, serverWaking: true };
  }
}

/**
 * Stateful WebSocket client for ANIME TOWER online rooms.
 * Keeps player session tokens strictly in JS memory (never localStorage),
 * handles Render Free Tier cold-start wake-up retries cleanly during initial
 * create/join handshakes, auto-reconnects active sessions with backoff,
 * and re-syncs full authoritative room state seamlessly upon reconnect.
 */
export class OnlineRoomClient {
  private ws: WebSocket | null = null;
  private credentials: RoomSessionCredentials | null = null;
  private pendingQueue: ClientRoomMessage[] = [];
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private wakeupStartedAt: number | null = null;
  private wakeupHintTimer: ReturnType<typeof setTimeout> | null = null;
  private wakeupHardTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private wakeupState: ServerWakeupState = 'idle';
  private intentionallyClosed = false;
  private clockOffsetMs = 0;

  constructor(private readonly listeners: RoomClientListeners) {}

  public getCredentials(): RoomSessionCredentials | null {
    return this.credentials;
  }

  public adoptSession(creds: RoomSessionCredentials): void {
    this.credentials = creds;
    this.pendingQueue = [];
    this.connect();
  }

  public detachForHandoff(): void {
    this.credentials = null;
    this.pendingQueue = [];
    this.disconnect();
  }

  public connect(): void {
    this.intentionallyClosed = false;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const socket = new WebSocket(buildRoomWsUrl());
    this.ws = socket;

    socket.addEventListener('open', () => {
      if (this.ws !== socket) return;
      this.reconnectAttempts = 0;
      this.clearWakeupWatch(true);
      this.listeners.onReconnectingChange?.(false);
      this.startHeartbeat();

      // Re-attach seamlessly if reconnecting to an active room session
      if (this.credentials) {
        this.sendRaw({
          type: 'room:rejoin',
          code: this.credentials.code,
          playerId: this.credentials.playerId,
          playerToken: this.credentials.playerToken,
        });
      }

      // Flush any buffered outbound messages
      while (this.pendingQueue.length > 0 && socket.readyState === WebSocket.OPEN) {
        const next = this.pendingQueue.shift()!;
        this.sendRaw(next);
      }
    });

    socket.addEventListener('message', (event) => {
      let msg: ServerRoomMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerRoomMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'pong':
          this.clockOffsetMs = msg.serverNow - Date.now();
          break;
        case 'room:joined':
          this.clockOffsetMs = msg.state.serverNow - Date.now();
          this.credentials = {
            code: msg.code,
            playerId: msg.playerId,
            playerToken: msg.playerToken,
          };
          this.listeners.onJoined(this.credentials, msg.state, this.clockOffsetMs);
          break;
        case 'room:state':
          this.clockOffsetMs = msg.state.serverNow - Date.now();
          this.listeners.onState(msg.state, this.clockOffsetMs);
          break;
        case 'room:error':
          if (
            msg.code === 'NOT_FOUND' ||
            msg.code === 'UNAUTHORIZED' ||
            msg.code === 'ROOM_INTERRUPTED' ||
            msg.code === 'ROOM_EXPIRED'
          ) {
            this.credentials = null;
          }
          this.listeners.onError(msg.message, msg.code);
          break;
        case 'room:kicked':
          this.credentials = null;
          this.listeners.onKicked(msg.reason);
          break;
        case 'room:chat-message':
          this.listeners.onChatMessage?.(msg.message);
          break;
        case 'room:chat-history':
          this.listeners.onChatHistory?.(msg.messages);
          break;
        case 'versus:answer-feedback':
          this.listeners.onVersusAnswerFeedback?.(msg);
          break;
        case 'rush:answer-feedback':
          this.listeners.onTowerRushAnswerFeedback?.(msg);
          break;
        case 'captain:action-accepted':
          this.listeners.onCaptainActionAccepted?.(msg);
          break;
        case 'captain:action-rejected':
          this.listeners.onCaptainActionRejected?.(msg);
          break;
        case 'tournament:state':
          this.listeners.onTournamentState?.(msg.state);
          break;
        case 'tournament:match-assigned':
          this.listeners.onTournamentMatchAssigned?.(msg);
          break;
        case 'tournament:round-advanced':
          this.listeners.onTournamentRoundAdvanced?.(msg);
          break;
        case 'tournament:error':
          this.listeners.onTournamentError?.(msg.message, msg.code);
          break;
        case 'directory:snapshot':
          this.clockOffsetMs = msg.serverNow - Date.now();
          this.listeners.onDirectorySnapshot?.(msg);
          break;
        case 'directory:updated':
          this.clockOffsetMs = msg.serverNow - Date.now();
          this.listeners.onDirectoryUpdated?.(msg);
          break;
        case 'quickmatch:status':
          this.listeners.onQuickMatchStatus?.(msg);
          break;
      }
    });

    socket.addEventListener('close', () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.stopHeartbeat();
      if (this.intentionallyClosed) {
        return;
      }
      if (this.credentials) {
        this.scheduleReconnect();
        return;
      }
      if (this.pendingQueue.length > 0) {
        if (
          this.wakeupStartedAt !== null &&
          Date.now() - this.wakeupStartedAt >= COLD_START_MAX_WAIT_MS
        ) {
          this.handleWakeupTimeout();
          return;
        }
        this.scheduleReconnect();
      }
    });

    socket.addEventListener('error', () => {
      // 'close' event will follow and handle exponential backoff reconnection
    });
  }

  public createRoom(params: {
    mode: OnlineRoomMode;
    visibility?: RoomVisibility;
    playerName: string;
    avatarId?: string;
    topicMode?: OnlineTopicSelectionMode;
    selectedTopicId?: string;
    selectedTowerId?: TowerId;
    towerFloors?: TowerRushTowerFloors;
    captainWinMode?: CapitanOtakuWinMode;
    captainRounds?: CapitanOtakuRoundsOption;
    captainTargetScore?: CapitanOtakuTargetScoreOption;
    captainTurnSeconds?: CapitanOtakuTurnSecondsOption;
    poolFilter?: RoulettePoolFilter;
    initialLives?: number;
  }): void {
    this.credentials = null;
    this.pendingQueue = [];
    this.send({ type: 'room:create', ...params });
  }

  public joinRoom(code: string, playerName: string, avatarId?: string): void {
    this.credentials = null;
    this.pendingQueue = [];
    this.send({ type: 'room:join', code, playerName, ...(avatarId ? { avatarId } : {}) });
  }

  public selectAvatar(avatarId: string): void {
    if (!this.credentials) return;
    this.send({ type: 'room:select-avatar', ...this.credentials, avatarId });
  }

  public cancelPendingConnect(): void {
    this.pendingQueue = [];
    this.reconnectAttempts = 0;
    this.clearWakeupWatch(true);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (!this.credentials && this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      const socket = this.ws;
      this.ws = null;
      try {
        socket.close(1000, 'Connect cancelled');
      } catch {
        // ignore
      }
    }
  }

  public updateSettings(params: {
    mode?: OnlineRoomMode;
    topicMode?: OnlineTopicSelectionMode;
    selectedTopicId?: string;
    selectedTowerId?: TowerId;
    towerFloors?: TowerRushTowerFloors;
    captainWinMode?: CapitanOtakuWinMode;
    captainRounds?: CapitanOtakuRoundsOption;
    captainTargetScore?: CapitanOtakuTargetScoreOption;
    captainTurnSeconds?: CapitanOtakuTurnSecondsOption;
    poolFilter?: RoulettePoolFilter;
    initialLives?: number;
  }): void {
    if (!this.credentials) return;
    this.send({
      type: 'room:update-settings',
      ...this.credentials,
      ...params,
    });
  }

  public sendChatMessage(text: string): void {
    if (!this.credentials) return;
    this.send({
      type: 'room:chat',
      ...this.credentials,
      text,
    });
  }

  public kickPlayer(targetPlayerId: string): void {
    if (!this.credentials) return;
    this.send({
      type: 'room:kick',
      ...this.credentials,
      targetPlayerId,
    });
  }

  public startMatch(): void {
    if (!this.credentials) return;
    this.send({ type: 'room:start', ...this.credentials });
  }

  public submitAnswer(answer: string): void {
    if (!this.credentials) return;
    this.send({ type: 'room:submit-answer', ...this.credentials, answer });
  }

  public forfeitTurn(): void {
    if (!this.credentials) return;
    this.send({ type: 'room:forfeit', ...this.credentials });
  }

  public rematch(): void {
    if (!this.credentials) return;
    this.send({ type: 'room:rematch', ...this.credentials });
  }

  public submitVersusAnswer(roundId: number, answer: string): void {
    if (!this.credentials) return;
    this.send({
      type: 'versus:submit-answer',
      ...this.credentials,
      roundId,
      answer,
    });
  }

  public spectateLeaveVersus(): void {
    if (!this.credentials) return;
    this.sendRaw({ type: 'versus:spectate-leave', ...this.credentials });
    this.credentials = null;
    this.pendingQueue = [];
    this.clearWakeupWatch(true);
  }

  public voteVersusRematch(accept: boolean): void {
    if (!this.credentials) return;
    this.send({
      type: 'versus:rematch-vote',
      ...this.credentials,
      accept,
    });
  }

  public createTournament(params: {
    topicId: string;
    towerId?: string;
    maxPlayers: 4 | 8 | 16;
  }): void {
    this.send({
      type: 'tournament:create',
      topicId: params.topicId,
      ...(params.towerId ? { towerId: params.towerId } : {}),
      maxPlayers: params.maxPlayers,
    });
  }

  public joinTournament(code: string): void {
    this.send({
      type: 'tournament:join',
      code: code.trim().toUpperCase(),
    });
  }

  public leaveTournament(tournamentId: string): void {
    this.send({
      type: 'tournament:leave',
      tournamentId,
    });
  }

  public startTournament(tournamentId: string): void {
    this.send({
      type: 'tournament:start',
      tournamentId,
    });
  }

  public spectateTournament(code: string): void {
    this.send({
      type: 'tournament:spectate',
      code: code.trim().toUpperCase(),
    });
  }

  public syncTournament(tournamentId: string): void {
    this.send({
      type: 'tournament:sync',
      tournamentId,
    });
  }

  public subscribeDirectory(mode: OnlineRoomMode): void {
    this.send({
      type: 'directory:subscribe',
      mode,
    });
  }

  public unsubscribeDirectory(mode?: OnlineRoomMode): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.sendRaw(
      mode !== undefined
        ? { type: 'directory:unsubscribe', mode }
        : { type: 'directory:unsubscribe' }
    );
  }

  public requestQuickMatch(params: {
    mode: OnlineRoomMode;
    playerName: string;
    avatarId?: string;
  }): void {
    this.send({
      type: 'quickmatch:join',
      ...params,
    });
  }

  public cancelQuickMatch(): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.sendRaw({ type: 'quickmatch:cancel' });
  }

  public submitTowerRushAnswer(floor: number, answer: string): void {
    if (!this.credentials) return;
    this.send({
      type: 'rush:submit-answer',
      ...this.credentials,
      floor,
      answer,
    });
  }

  public voteTowerRushRematch(accept: boolean): void {
    if (!this.credentials) return;
    this.send({
      type: 'rush:rematch-vote',
      ...this.credentials,
      accept,
    });
  }

  public sendCaptainAction(
    turnSeq: number,
    action: CapitanOtakuActionPayload,
    actionId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  ): void {
    if (!this.credentials) return;
    this.send({
      type: 'captain:action',
      ...this.credentials,
      actionId,
      turnSeq,
      action,
    });
  }

  public syncCaptainState(): void {
    if (!this.credentials) return;
    this.send({
      type: 'captain:sync',
      ...this.credentials,
    });
  }

  public sendCaptainContinue(roundNumber: number): void {
    if (!this.credentials) return;
    this.send({
      type: 'captain:continue',
      ...this.credentials,
      roundNumber,
    });
  }

  public returnToLobby(): void {
    if (!this.credentials) return;
    this.send({ type: 'room:return-lobby', ...this.credentials });
  }

  public leaveRoom(): void {
    if (this.credentials && this.ws?.readyState === WebSocket.OPEN) {
      this.sendRaw({ type: 'room:leave', ...this.credentials });
    }
    this.credentials = null;
    this.pendingQueue = [];
    this.clearWakeupWatch(true);
  }

  public disconnect(): void {
    this.intentionallyClosed = true;
    this.leaveRoom();
    this.stopHeartbeat();
    this.clearWakeupWatch(true);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client left');
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private send(msg: ClientRoomMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw(msg);
      return;
    }
    this.pendingQueue.push(msg);
    if (!this.credentials) {
      this.startWakeupWatch();
    }
    this.connect();
  }

  private sendRaw(msg: ClientRoomMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(msg));
    } catch {
      // ignore
    }
  }

  private setWakeupState(next: ServerWakeupState): void {
    if (this.wakeupState === next) return;
    this.wakeupState = next;
    this.listeners.onWakeupStateChange?.(next);
  }

  private startWakeupWatch(): void {
    if (this.wakeupStartedAt === null) {
      this.wakeupStartedAt = Date.now();
    }
    if (!this.wakeupHintTimer) {
      this.wakeupHintTimer = setTimeout(() => {
        this.wakeupHintTimer = null;
        if (!this.intentionallyClosed && !this.credentials && this.pendingQueue.length > 0) {
          this.setWakeupState('waking');
        }
      }, COLD_START_HINT_DELAY_MS);
    }
    if (!this.wakeupHardTimeoutTimer) {
      this.wakeupHardTimeoutTimer = setTimeout(() => {
        this.wakeupHardTimeoutTimer = null;
        if (!this.intentionallyClosed && !this.credentials && this.pendingQueue.length > 0) {
          this.handleWakeupTimeout();
        }
      }, COLD_START_MAX_WAIT_MS);
    }
  }

  private clearWakeupWatch(resetState = true): void {
    this.wakeupStartedAt = null;
    if (this.wakeupHintTimer) {
      clearTimeout(this.wakeupHintTimer);
      this.wakeupHintTimer = null;
    }
    if (this.wakeupHardTimeoutTimer) {
      clearTimeout(this.wakeupHardTimeoutTimer);
      this.wakeupHardTimeoutTimer = null;
    }
    if (resetState) {
      this.setWakeupState('idle');
    }
  }

  private handleWakeupTimeout(): void {
    this.pendingQueue = [];
    this.reconnectAttempts = 0;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (!this.credentials && this.ws) {
      const socket = this.ws;
      this.ws = null;
      try {
        socket.close(1000, 'Wakeup timeout');
      } catch {
        // ignore
      }
    }
    this.clearWakeupWatch(false);
    this.setWakeupState('timeout');
    this.listeners.onError(
      'El servidor online tardó demasiado en despertar. Inténtalo de nuevo en unos segundos.',
      'WAKEUP_TIMEOUT'
    );
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.sendRaw({ type: 'ping' });
      }
    }, 20_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    this.reconnectAttempts += 1;

    const isActiveSession = Boolean(this.credentials);
    if (isActiveSession) {
      this.listeners.onReconnectingChange?.(true);
    }

    const delayMs = isActiveSession
      ? Math.min(8000, 1000 * Math.pow(2, this.reconnectAttempts - 1))
      : Math.min(4000, 1500 + (this.reconnectAttempts - 1) * 500);

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionallyClosed && (this.credentials || this.pendingQueue.length > 0)) {
        this.connect();
      }
    }, delayMs);
  }
}
