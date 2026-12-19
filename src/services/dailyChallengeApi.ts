export type DailyChallengeAttemptStatus =
  | 'in_progress'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'abandoned';

export interface DailyChallengePublicMeta {
  challengeDate: string;
  topicId: string;
  topicName: string;
  totalFloors: number;
  floorDurationSeconds: number;
  difficulty: 'expert';
  maxCanonicalAnswersByFloor: number[];
  availability: 'available';
  contractVersion: string;
}

export interface DailyChallengePublicQuestion {
  floor: number;
  opaqueQuestionId: string;
  prompt: string;
  difficultyLabel: string;
  maxAnswersAllowed: number;
  floorStartedAt: string;
  floorEndsAt: string;
  serverNow: string;
}

export interface DailyChallengeUsedAnswerDisplay {
  floor: number;
  canonicalName: string;
}

export interface DailyChallengeFloorResultEntry {
  floor: number;
  status: 'completed' | 'timeout';
  timeMs: number;
}

export interface DailyChallengeAttemptDTO {
  attemptId: string;
  challengeDate: string;
  status: DailyChallengeAttemptStatus;
  currentFloor: number;
  floorsCompleted: number;
  totalTimeMs: number;
  remainingMs: number;
  serverNow: string;
  floorStartedAt: string;
  floorEndsAt: string;
  startedAt: string;
  finishedAt: string | null;
  usedAnswersDisplay: DailyChallengeUsedAnswerDisplay[];
  floorResults: DailyChallengeFloorResultEntry[];
}

export interface DailyChallengeTodayResponse {
  challenge: DailyChallengePublicMeta;
  serverNow: string;
  authenticated: boolean;
  attempt: DailyChallengeAttemptDTO | null;
  question: DailyChallengePublicQuestion | null;
}

export interface DailyChallengeStartResponse {
  resumed: boolean;
  challenge: DailyChallengePublicMeta;
  attempt: DailyChallengeAttemptDTO;
  question: DailyChallengePublicQuestion;
}

export type DailyChallengeAnswerVerdict =
  | 'correct'
  | 'incorrect'
  | 'duplicate'
  | 'expired'
  | 'attempt_finished'
  | 'invalid_attempt'
  | 'invalid_floor';

export interface DailyChallengeAnswerResponse {
  verdict: DailyChallengeAnswerVerdict;
  message: string;
  finished: boolean;
  acceptedAnswerName?: string;
  serverNow: string;
  attempt: DailyChallengeAttemptDTO | null;
  question: DailyChallengePublicQuestion | null;
}

export class DailyChallengeApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly attempt?: DailyChallengeAttemptDTO | null;

  constructor(
    message: string,
    status: number,
    code: string,
    attempt?: DailyChallengeAttemptDTO | null
  ) {
    super(message);
    this.name = 'DailyChallengeApiError';
    this.status = status;
    this.code = code;
    this.attempt = attempt;
  }
}

export async function fetchDailyChallengeToday(): Promise<DailyChallengeTodayResponse> {
  const res = await fetch('/api/daily-challenge/today', {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new DailyChallengeApiError(
      data.error || 'No se pudo cargar el Reto Diario.',
      res.status,
      data.code || 'REQUEST_FAILED'
    );
  }
  return data as DailyChallengeTodayResponse;
}

export async function startDailyChallengeAttempt(): Promise<DailyChallengeStartResponse> {
  const res = await fetch('/api/daily-challenge/start', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new DailyChallengeApiError(
      data.error || 'No se pudo iniciar el Reto Diario.',
      res.status,
      data.code || 'REQUEST_FAILED',
      data.attempt ?? null
    );
  }
  return data as DailyChallengeStartResponse;
}

export interface DailyChallengeRankingEntryDTO {
  rank: number;
  displayName: string;
  avatarId: string;
  floorsCompleted: number;
  totalTimeMs: number;
  status: 'completed' | 'failed' | 'timeout';
  isCurrentPlayer: boolean;
}

export type DailyChallengeMyRankingStatus =
  | 'guest'
  | 'unranked'
  | 'in_progress'
  | 'abandoned'
  | 'ranked';

export interface DailyChallengeRankingResponse {
  challengeDate: string;
  exists: boolean;
  topicId: string | null;
  topicName: string | null;
  totalParticipants: number;
  entries: DailyChallengeRankingEntryDTO[];
  myRank: number | null;
  myStatus: DailyChallengeMyRankingStatus;
  myEntry: DailyChallengeRankingEntryDTO | null;
  serverNow: string;
}

export async function fetchDailyChallengeRanking(
  date?: string
): Promise<DailyChallengeRankingResponse> {
  const query = date ? `?date=${encodeURIComponent(date)}` : '';
  const res = await fetch(`/api/daily-challenge/ranking${query}`, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new DailyChallengeApiError(
      data.error || 'No se pudo cargar el ranking diario.',
      res.status,
      data.code || 'REQUEST_FAILED'
    );
  }
  return data as DailyChallengeRankingResponse;
}

export interface DailyChallengeAbandonResponse {
  verdict:
    | 'abandoned'
    | 'already_abandoned'
    | 'expired'
    | 'attempt_finished'
    | 'invalid_attempt';
  message: string;
  finished: boolean;
  serverNow: string;
  attempt: DailyChallengeAttemptDTO | null;
}

export async function abandonDailyChallengeAttempt(
  attemptId: string
): Promise<DailyChallengeAbandonResponse> {
  const res = await fetch('/api/daily-challenge/abandon', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ attemptId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new DailyChallengeApiError(
      data.message || data.error || 'No se pudo abandonar el intento.',
      res.status,
      data.code || data.verdict || 'REQUEST_FAILED',
      data.attempt ?? null
    );
  }
  return data as DailyChallengeAbandonResponse;
}

export async function submitDailyChallengeAnswer(params: {
  attemptId: string;
  floor: number;
  answer: string;
}): Promise<DailyChallengeAnswerResponse> {
  const res = await fetch('/api/daily-challenge/answer', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      attemptId: params.attemptId,
      floor: params.floor,
      answer: params.answer,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new DailyChallengeApiError(
      data.message || data.error || 'Error al enviar la respuesta.',
      res.status,
      data.code || data.verdict || 'REQUEST_FAILED',
      data.attempt ?? null
    );
  }
  return data as DailyChallengeAnswerResponse;
}
