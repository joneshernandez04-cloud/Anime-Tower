import crypto from 'node:crypto';
import type { DbQueryExecutor, DbTransactionClient } from './types.ts';

export type AliasCandidateStatus =
  | 'pending'
  | 'candidate'
  | 'approved'
  | 'rejected'
  | 'conflicted'
  | 'revoked';

export type LearningVerdictSource = 'gemini' | 'gemini_cache';

export const ALIAS_LEARNING_POLICY = {
  minIndependentAccountsForApproval: 3,
  minAvgConfidenceForApproval: 0.85,
  minDistinctMatchesForApproval: 2,
  minWrongAnswerConfidence: 0.65,
  maxRawAnswerLength: 140,
  maxWrongSampleLength: 100,
} as const;

export interface AnswerLearningPolicy {
  minIndependentAccountsForApproval: number;
  minAvgConfidenceForApproval: number;
  minDistinctMatchesForApproval: number;
}

export interface AliasCandidateObservationInput {
  kind: 'alias';
  topicId: string;
  canonicalId: string;
  canonicalName: string;
  aliasRaw: string;
  aliasNormalized: string;
  confidence: number;
  modelName: string;
  source: LearningVerdictSource;
  accountPlayerId: string | null;
  verifiedMatchKey: string | null;
  hasCuratedCollision: boolean;
  countDelta?: number;
}

export interface RevokeAliasCandidateResult {
  outcome: 'revoked' | 'already_revoked' | 'not_found' | 'db_unavailable';
  candidateId: string;
  previousStatus: AliasCandidateStatus | null;
  status: AliasCandidateStatus | null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface WrongAnswerObservationInput {
  kind: 'wrong';
  topicId: string;
  questionKey: string;
  wrongNormalized: string;
  sampleRaw: string;
  referenceAnswers: string[];
  confidence: number;
  modelName: string;
  source: LearningVerdictSource;
  countDelta?: number;
}

export type LearningObservationInput =
  | AliasCandidateObservationInput
  | WrongAnswerObservationInput;

export interface AliasCandidateRecord {
  id: string;
  topicId: string;
  canonicalId: string;
  canonicalName: string;
  aliasRaw: string;
  aliasNormalized: string;
  status: AliasCandidateStatus;
  observationCount: number;
  distinctAccountsCount: number;
  distinctMatchesCount: number;
  avgConfidence: number;
  lastConfidence: number;
  lastModel: string;
  lastSource: LearningVerdictSource;
  firstSeenAt: string;
  lastSeenAt: string;
  approvedAt: string | null;
  revokedAt: string | null;
}

export interface QuestionWrongAnswerRecord {
  id: string;
  topicId: string;
  questionKey: string;
  wrongNormalized: string;
  sampleRaw: string;
  referenceAnswers: string[];
  observationCount: number;
  lastConfidence: number;
  lastModel: string;
  lastSource: LearningVerdictSource;
  firstSeenAt: string;
  lastSeenAt: string;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export class AnswerLearningRepository {
  private readonly db: DbQueryExecutor;
  private readonly policy: AnswerLearningPolicy;

  constructor(db: DbQueryExecutor, policy: Partial<AnswerLearningPolicy> = {}) {
    this.db = db;
    this.policy = {
      minIndependentAccountsForApproval:
        policy.minIndependentAccountsForApproval ??
        ALIAS_LEARNING_POLICY.minIndependentAccountsForApproval,
      minAvgConfidenceForApproval:
        policy.minAvgConfidenceForApproval ??
        ALIAS_LEARNING_POLICY.minAvgConfidenceForApproval,
      minDistinctMatchesForApproval:
        policy.minDistinctMatchesForApproval ??
        ALIAS_LEARNING_POLICY.minDistinctMatchesForApproval,
    };
  }

  public async persistBatch(items: readonly LearningObservationInput[]): Promise<void> {
    if (items.length === 0 || !this.db.isConfigured()) {
      return;
    }

    const sortedItems = [...items].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind.localeCompare(b.kind);
      if (a.topicId !== b.topicId) return a.topicId.localeCompare(b.topicId);
      if (a.kind === 'alias' && b.kind === 'alias') {
        const aliasCmp = a.aliasNormalized.localeCompare(b.aliasNormalized);
        return aliasCmp !== 0 ? aliasCmp : a.canonicalId.localeCompare(b.canonicalId);
      }
      if (a.kind === 'wrong' && b.kind === 'wrong') {
        const qCmp = a.questionKey.localeCompare(b.questionKey);
        return qCmp !== 0 ? qCmp : a.wrongNormalized.localeCompare(b.wrongNormalized);
      }
      return 0;
    });

    await this.db.withTransaction(async (tx) => {
      for (const item of sortedItems) {
        await tx.query('SAVEPOINT sp_learning_item');
        try {
          if (item.kind === 'alias') {
            await this.recordAliasObservationInTx(tx, item);
          } else {
            await this.recordWrongAnswerInTx(tx, item);
          }
          await tx.query('RELEASE SAVEPOINT sp_learning_item');
        } catch (err) {
          await tx.query('ROLLBACK TO SAVEPOINT sp_learning_item');
          await tx.query('RELEASE SAVEPOINT sp_learning_item');
          const pgCode = (err as { code?: string })?.code;
          if (pgCode === '23503' || pgCode === '23514' || pgCode === '22P02') {
            // Non-transient constraint violation on a single item: isolate and skip without poisoning the batch
            continue;
          }
          throw err;
        }
      }
    });
  }

  private async recordAliasObservationInTx(
    tx: DbTransactionClient,
    input: AliasCandidateObservationInput
  ): Promise<void> {
    const countDelta = Math.max(1, Math.floor(input.countDelta ?? 1));
    const safeConfidence = Math.max(0, Math.min(1, Number(input.confidence || 0)));
    const confidenceDelta = safeConfidence * countDelta;
    const initialStatus: AliasCandidateStatus = input.hasCuratedCollision
      ? 'conflicted'
      : 'pending';
    const candidateId = crypto.randomUUID();

    const upserted = await tx.query<{
      id: string;
      status: AliasCandidateStatus;
      observation_count: number;
      avg_confidence: number;
    }>(
      `
      INSERT INTO alias_candidates (
        id, topic_id, canonical_id, canonical_name, alias_raw, alias_normalized,
        status, observation_count, distinct_accounts_count, distinct_matches_count,
        confidence_sum, avg_confidence, last_confidence, last_model, last_source,
        first_seen_at, last_seen_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, 0, $9, $10, $10, $11, $12, NOW(), NOW())
      ON CONFLICT (topic_id, alias_normalized, canonical_id) DO UPDATE SET
        canonical_name = EXCLUDED.canonical_name,
        alias_raw = EXCLUDED.alias_raw,
        observation_count = alias_candidates.observation_count + EXCLUDED.observation_count,
        confidence_sum = alias_candidates.confidence_sum + EXCLUDED.confidence_sum,
        avg_confidence = (alias_candidates.confidence_sum + EXCLUDED.confidence_sum)
          / GREATEST(1, alias_candidates.observation_count + EXCLUDED.observation_count),
        last_confidence = EXCLUDED.last_confidence,
        last_model = EXCLUDED.last_model,
        last_source = EXCLUDED.last_source,
        last_seen_at = NOW()
      RETURNING id, status, observation_count, avg_confidence
      `,
      [
        candidateId,
        input.topicId.slice(0, 80),
        input.canonicalId.slice(0, 120),
        input.canonicalName.slice(0, 140),
        input.aliasRaw.slice(0, 140),
        input.aliasNormalized.slice(0, 140),
        initialStatus,
        countDelta,
        confidenceDelta,
        safeConfidence,
        input.modelName.slice(0, 80),
        input.source,
      ]
    );

    const row = upserted.rows[0];
    if (!row) return;

    if (input.accountPlayerId) {
      await tx.query(
        `
        INSERT INTO alias_evidence_accounts (
          candidate_id, player_id, verified_match_key, confidence, model_name, source
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (candidate_id, player_id) DO NOTHING
        `,
        [
          row.id,
          input.accountPlayerId,
          input.verifiedMatchKey ? input.verifiedMatchKey.slice(0, 160) : null,
          safeConfidence,
          input.modelName.slice(0, 80),
          input.source,
        ]
      );
    }

    const countsRes = await tx.query<{
      accounts_count: number;
      matches_count: number;
      avg_verified_confidence: number;
    }>(
      `
      SELECT
        COUNT(*)::int AS accounts_count,
        COUNT(DISTINCT verified_match_key) FILTER (WHERE verified_match_key IS NOT NULL)::int AS matches_count,
        COALESCE(AVG(confidence), 0)::float AS avg_verified_confidence
      FROM alias_evidence_accounts
      WHERE candidate_id = $1
      `,
      [row.id]
    );

    const distinctAccounts = Number(countsRes.rows[0]?.accounts_count ?? 0);
    const distinctMatches = Number(countsRes.rows[0]?.matches_count ?? 0);
    const avgVerifiedConfidence = Number(countsRes.rows[0]?.avg_verified_confidence ?? 0);

    // Check if any OTHER canonical entity in the same topic claims this normalized alias
    const conflictCheck = await tx.query<{ cnt: number }>(
      `
      SELECT COUNT(*)::int AS cnt
      FROM alias_candidates
      WHERE topic_id = $1
        AND alias_normalized = $2
        AND canonical_id <> $3
        AND status NOT IN ('rejected', 'revoked')
      `,
      [input.topicId.slice(0, 80), input.aliasNormalized.slice(0, 140), input.canonicalId.slice(0, 120)]
    );

    const hasCrossEntityConflict = Number(conflictCheck.rows[0]?.cnt ?? 0) > 0;
    const isConflicted = input.hasCuratedCollision || hasCrossEntityConflict;

    if (hasCrossEntityConflict) {
      await tx.query(
        `
        UPDATE alias_candidates
        SET status = 'conflicted'
        WHERE topic_id = $1
          AND alias_normalized = $2
          AND canonical_id <> $3
          AND status IN ('pending', 'candidate')
        `,
        [input.topicId.slice(0, 80), input.aliasNormalized.slice(0, 140), input.canonicalId.slice(0, 120)]
      );
    }

    let nextStatus: AliasCandidateStatus = row.status;
    if (row.status === 'pending' || row.status === 'candidate') {
      if (isConflicted) {
        nextStatus = 'conflicted';
      } else if (
        distinctAccounts >= this.policy.minIndependentAccountsForApproval &&
        avgVerifiedConfidence >= this.policy.minAvgConfidenceForApproval &&
        distinctMatches >= this.policy.minDistinctMatchesForApproval
      ) {
        nextStatus = 'approved';
      } else if (distinctAccounts >= 1 || Number(row.observation_count) >= 2) {
        nextStatus = 'candidate';
      } else {
        nextStatus = 'pending';
      }
    }

    await tx.query(
      `
      UPDATE alias_candidates
      SET
        distinct_accounts_count = $2,
        distinct_matches_count = $3,
        status = $4,
        approved_at = CASE
          WHEN $4 = 'approved' AND approved_at IS NULL THEN NOW()
          ELSE approved_at
        END
      WHERE id = $1
      `,
      [row.id, distinctAccounts, distinctMatches, nextStatus]
    );
  }

  private async recordWrongAnswerInTx(
    tx: DbTransactionClient,
    input: WrongAnswerObservationInput
  ): Promise<void> {
    const countDelta = Math.max(1, Math.floor(input.countDelta ?? 1));
    const safeConfidence = Math.max(0, Math.min(1, Number(input.confidence || 0)));
    const refsJson = JSON.stringify(
      input.referenceAnswers
        .map((r) => String(r).trim().slice(0, 120))
        .filter(Boolean)
        .slice(0, 6)
    );

    await tx.query(
      `
      INSERT INTO question_wrong_answers (
        id, topic_id, question_key, wrong_normalized, sample_raw,
        reference_answers, observation_count, last_confidence,
        last_model, last_source, first_seen_at, last_seen_at
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, NOW(), NOW())
      ON CONFLICT (topic_id, question_key, wrong_normalized) DO UPDATE SET
        sample_raw = EXCLUDED.sample_raw,
        reference_answers = EXCLUDED.reference_answers,
        observation_count = question_wrong_answers.observation_count + EXCLUDED.observation_count,
        last_confidence = EXCLUDED.last_confidence,
        last_model = EXCLUDED.last_model,
        last_source = EXCLUDED.last_source,
        last_seen_at = NOW()
      `,
      [
        crypto.randomUUID(),
        input.topicId.slice(0, 80),
        input.questionKey.slice(0, 64),
        input.wrongNormalized.slice(0, 140),
        input.sampleRaw.slice(0, 100),
        refsJson,
        countDelta,
        safeConfidence,
        input.modelName.slice(0, 80),
        input.source,
      ]
    );
  }

  public async listAliasCandidates(
    topicId?: string
  ): Promise<AliasCandidateRecord[]> {
    const res = topicId
      ? await this.db.query<{
          id: string;
          topic_id: string;
          canonical_id: string;
          canonical_name: string;
          alias_raw: string;
          alias_normalized: string;
          status: AliasCandidateStatus;
          observation_count: number;
          distinct_accounts_count: number;
          distinct_matches_count: number;
          avg_confidence: number;
          last_confidence: number;
          last_model: string;
          last_source: LearningVerdictSource;
          first_seen_at: Date | string;
          last_seen_at: Date | string;
          approved_at: Date | string | null;
          revoked_at: Date | string | null;
        }>(
          `
          SELECT * FROM alias_candidates
          WHERE topic_id = $1
          ORDER BY last_seen_at DESC
          `,
          [topicId]
        )
      : await this.db.query<{
          id: string;
          topic_id: string;
          canonical_id: string;
          canonical_name: string;
          alias_raw: string;
          alias_normalized: string;
          status: AliasCandidateStatus;
          observation_count: number;
          distinct_accounts_count: number;
          distinct_matches_count: number;
          avg_confidence: number;
          last_confidence: number;
          last_model: string;
          last_source: LearningVerdictSource;
          first_seen_at: Date | string;
          last_seen_at: Date | string;
          approved_at: Date | string | null;
          revoked_at: Date | string | null;
        }>(
          `
          SELECT * FROM alias_candidates
          ORDER BY last_seen_at DESC
          `
        );

    return res.rows.map((r) => ({
      id: r.id,
      topicId: r.topic_id,
      canonicalId: r.canonical_id,
      canonicalName: r.canonical_name,
      aliasRaw: r.alias_raw,
      aliasNormalized: r.alias_normalized,
      status: r.status,
      observationCount: Number(r.observation_count),
      distinctAccountsCount: Number(r.distinct_accounts_count),
      distinctMatchesCount: Number(r.distinct_matches_count),
      avgConfidence: Number(r.avg_confidence),
      lastConfidence: Number(r.last_confidence),
      lastModel: r.last_model,
      lastSource: r.last_source,
      firstSeenAt: toIso(r.first_seen_at) ?? '',
      lastSeenAt: toIso(r.last_seen_at) ?? '',
      approvedAt: toIso(r.approved_at),
      revokedAt: toIso(r.revoked_at),
    }));
  }

  public async listWrongAnswers(
    topicId: string,
    questionKey?: string
  ): Promise<QuestionWrongAnswerRecord[]> {
    const res = questionKey
      ? await this.db.query<{
          id: string;
          topic_id: string;
          question_key: string;
          wrong_normalized: string;
          sample_raw: string;
          reference_answers: string[];
          observation_count: number;
          last_confidence: number;
          last_model: string;
          last_source: LearningVerdictSource;
          first_seen_at: Date | string;
          last_seen_at: Date | string;
        }>(
          `
          SELECT * FROM question_wrong_answers
          WHERE topic_id = $1 AND question_key = $2
          ORDER BY observation_count DESC, last_seen_at DESC
          `,
          [topicId, questionKey]
        )
      : await this.db.query<{
          id: string;
          topic_id: string;
          question_key: string;
          wrong_normalized: string;
          sample_raw: string;
          reference_answers: string[];
          observation_count: number;
          last_confidence: number;
          last_model: string;
          last_source: LearningVerdictSource;
          first_seen_at: Date | string;
          last_seen_at: Date | string;
        }>(
          `
          SELECT * FROM question_wrong_answers
          WHERE topic_id = $1
          ORDER BY observation_count DESC, last_seen_at DESC
          `,
          [topicId]
        );

    return res.rows.map((r) => ({
      id: r.id,
      topicId: r.topic_id,
      questionKey: r.question_key,
      wrongNormalized: r.wrong_normalized,
      sampleRaw: r.sample_raw,
      referenceAnswers: Array.isArray(r.reference_answers) ? r.reference_answers : [],
      observationCount: Number(r.observation_count),
      lastConfidence: Number(r.last_confidence),
      lastModel: r.last_model,
      lastSource: r.last_source,
      firstSeenAt: toIso(r.first_seen_at) ?? '',
      lastSeenAt: toIso(r.last_seen_at) ?? '',
    }));
  }

  public async listApprovedAliasesForIndex(
    limit = 10_000
  ): Promise<Array<{ topicId: string; canonicalId: string; aliasNormalized: string }>> {
    const safeLimit = Math.max(1, Math.min(50_000, Math.floor(limit)));
    const res = await this.db.query<{
      topic_id: string;
      canonical_id: string;
      alias_normalized: string;
    }>(
      `
      SELECT topic_id, canonical_id, alias_normalized
      FROM alias_candidates
      WHERE status = 'approved'
      ORDER BY distinct_accounts_count DESC, approved_at DESC
      LIMIT $1
      `,
      [safeLimit]
    );
    return res.rows.map((r) => ({
      topicId: r.topic_id,
      canonicalId: r.canonical_id,
      aliasNormalized: r.alias_normalized,
    }));
  }

  /**
   * Server-only programmatic revocation of an alias candidate by ID.
   * Preserves historical evidence in alias_evidence_accounts and prevents future
   * re-approval or participation in ApprovedAliasIndex.
   */
  public async revokeAliasCandidate(
    candidateId: string
  ): Promise<RevokeAliasCandidateResult> {
    const trimmedId = typeof candidateId === 'string' ? candidateId.trim() : '';
    if (!UUID_REGEX.test(trimmedId)) {
      return {
        outcome: 'not_found',
        candidateId: trimmedId,
        previousStatus: null,
        status: null,
      };
    }
    if (!this.db.isConfigured()) {
      return {
        outcome: 'db_unavailable',
        candidateId: trimmedId,
        previousStatus: null,
        status: null,
      };
    }

    return this.db.withTransaction(async (tx) => {
      const existing = await tx.query<{ id: string; status: AliasCandidateStatus }>(
        `
        SELECT id, status
        FROM alias_candidates
        WHERE id = $1
        FOR UPDATE
        `,
        [trimmedId]
      );
      const row = existing.rows[0];
      if (!row) {
        return {
          outcome: 'not_found',
          candidateId: trimmedId,
          previousStatus: null,
          status: null,
        };
      }
      if (row.status === 'revoked') {
        return {
          outcome: 'already_revoked',
          candidateId: trimmedId,
          previousStatus: 'revoked',
          status: 'revoked',
        };
      }

      await tx.query(
        `
        UPDATE alias_candidates
        SET status = 'revoked',
            revoked_at = COALESCE(revoked_at, NOW())
        WHERE id = $1
        `,
        [trimmedId]
      );

      return {
        outcome: 'revoked',
        candidateId: trimmedId,
        previousStatus: row.status,
        status: 'revoked',
      };
    });
  }
}
