import type { OnlineOutcomeStatus } from '../game/economyRules.ts';
import type {
  EconomyRepository,
  OnlineMatchRewardSettlementOutcome,
} from './db/economyRepository.ts';
import type {
  MatchRepository,
  RecordMatchResult,
  ServerVerifiedMatchInput,
} from './db/matchRepository.ts';
import type { DbQueryExecutor } from './db/types.ts';

export interface OnlineMatchSettlementResult {
  match: RecordMatchResult;
  rewards: OnlineMatchRewardSettlementOutcome | null;
}

/**
 * Coordinates atomic settlement of server-verified online matches
 * (Versus Online & Survival Online): persists match + participants,
 * evaluates eligibility & anti-abuse limits, credits Fragmentos de Torre,
 * and records canonical rewarded pairs within a single PostgreSQL transaction.
 */
export class OnlineMatchSettlementService {
  private readonly db: DbQueryExecutor;
  private readonly matchRepo: MatchRepository;
  private readonly economyRepo: EconomyRepository;

  constructor(
    db: DbQueryExecutor,
    matchRepo: MatchRepository,
    economyRepo: EconomyRepository
  ) {
    this.db = db;
    this.matchRepo = matchRepo;
    this.economyRepo = economyRepo;
  }

  public async settleMatch(
    input: ServerVerifiedMatchInput,
    options?: { nowMs?: number }
  ): Promise<OnlineMatchSettlementResult> {
    return this.db.withTransaction(async (tx) => {
      const match = await this.matchRepo.recordServerVerifiedMatchInTx(
        tx,
        input
      );

      if (match.duplicate) {
        return {
          match,
          rewards: null,
        };
      }

      const validRounds =
        typeof input.validRounds === 'number' && Number.isFinite(input.validRounds)
          ? Math.max(0, Math.floor(input.validRounds))
          : Math.max(0, Math.floor(Number(input.metadata?.roundNumber ?? 0)));
      const isTie =
        typeof input.isTie === 'boolean'
          ? input.isTie
          : Boolean(input.metadata?.isTie);

      const rewards = await this.economyRepo.grantOnlineMatchRewardsInTx(tx, {
        matchId: match.matchId,
        mode: input.mode,
        topicId: input.topicId,
        topicName: input.topicName,
        roomCode: input.roomCode,
        durationMs: input.durationMs,
        validRounds,
        isTie,
        participants: input.participants.map((p) => ({
          playerId: p.playerId,
          seatIndex: p.seatIndex,
          correctAnswers: p.correctAnswers,
          totalAnswers: p.totalAnswers,
          floorsCleared: p.floorReached,
          placement: p.placement,
          won: p.won,
          outcomeStatus: (p.outcomeStatus ?? 'completed') as OnlineOutcomeStatus,
        })),
        nowMs: options?.nowMs,
      });

      return {
        match,
        rewards,
      };
    });
  }
}
