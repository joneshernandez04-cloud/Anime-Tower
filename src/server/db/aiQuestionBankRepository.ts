import crypto from 'node:crypto';
import { getTopicById } from '../../game/catalog.ts';
import {
  haveNearIdenticalAnswerSet,
  isConceptuallyDuplicateQuestion,
} from '../../game/infiniteEngine.ts';
import { getDifficultyForLevel, getInfiniteTrapTier } from '../../game/scoring.ts';
import type {
  KnownAnswer,
  QuestionDifficultyTag,
  TowerQuestion,
} from '../../game/types.ts';
import { buildStableQuestionKey } from '../answerLearningService.ts';
import { computeNormalizedPromptHash } from '../questionAnalyticsService.ts';
import type { DbQueryExecutor } from './types.ts';

export type AiQuestionBankStatus = 'candidate' | 'approved' | 'rejected' | 'retired';

export const AI_QUESTION_BANK_POLICY = {
  minVerifiedExposuresForApproval: 20,
  minDistinctMatchesForApproval: 5,
  maxStoredQuestionsPerTopic: 500,
} as const;

export interface AiQuestionBankPolicy {
  minVerifiedExposuresForApproval: number;
  minDistinctMatchesForApproval: number;
  maxStoredQuestionsPerTopic: number;
}

export interface SaveAiQuestionCandidateInput {
  topicId: string;
  prompt: string;
  difficultyTag: QuestionDifficultyTag;
  minFloor: number;
  mostObviousAnswer: string;
  mostObviousCanonicalId: string;
  knownAnswers: KnownAnswer[];
  canonEvidence: Record<string, string>;
  thematicTags: string[];
  referenceNotes: string;
  modelGenerator: string;
  modelAuditor: string;
  auditSummary: string;
}

export interface AiBankQuestionEntry {
  id: string;
  topicId: string;
  prompt: string;
  promptHash: string;
  questionKey: string;
  difficultyTag: QuestionDifficultyTag;
  minFloor: number;
  mostObviousAnswer: string;
  mostObviousCanonicalId: string;
  knownAnswers: KnownAnswer[];
  canonEvidence: Record<string, string>;
  thematicTags: string[];
  referenceNotes: string;
  modelGenerator: string;
  modelAuditor: string;
  auditSummary: string;
  status: AiQuestionBankStatus;
  usageCount: number;
  verifiedExposures: number;
  verifiedMatchesCount: number;
  createdAt: string;
  updatedAt: string;
}

function toIso(value: Date | string | null | undefined): string {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function reconstructTowerQuestionFromBank(
  entry: AiBankQuestionEntry,
  targetLevel: number
): TowerQuestion {
  const topic = getTopicById(entry.topicId);
  return {
    id: `${entry.topicId}-inf-bank-${targetLevel}-${entry.id.slice(0, 8)}`,
    level: targetLevel,
    topicId: entry.topicId,
    topicName: topic?.name ?? entry.topicId,
    difficulty: getDifficultyForLevel(targetLevel),
    difficultyTag: entry.difficultyTag,
    thematicTags: entry.thematicTags,
    trapTier: getInfiniteTrapTier(targetLevel),
    prompt: entry.prompt,
    mostObviousAnswer: entry.mostObviousAnswer,
    mostObviousCanonicalId: entry.mostObviousCanonicalId,
    obviousAnswers: [
      entry.mostObviousAnswer,
      ...entry.knownAnswers
        .filter((k) => k.canonicalId !== entry.mostObviousCanonicalId)
        .slice(0, 2)
        .map((k) => k.canonicalName),
    ],
    knownAnswers: entry.knownAnswers,
    closedCanonicalPool: true,
    referenceNotes: entry.referenceNotes,
  };
}

export class AiQuestionBankRepository {
  private readonly db: DbQueryExecutor;
  private readonly policy: AiQuestionBankPolicy;

  constructor(db: DbQueryExecutor, policy: Partial<AiQuestionBankPolicy> = {}) {
    this.db = db;
    this.policy = {
      minVerifiedExposuresForApproval:
        policy.minVerifiedExposuresForApproval ??
        AI_QUESTION_BANK_POLICY.minVerifiedExposuresForApproval,
      minDistinctMatchesForApproval:
        policy.minDistinctMatchesForApproval ??
        AI_QUESTION_BANK_POLICY.minDistinctMatchesForApproval,
      maxStoredQuestionsPerTopic:
        policy.maxStoredQuestionsPerTopic ??
        AI_QUESTION_BANK_POLICY.maxStoredQuestionsPerTopic,
    };
  }

  public async saveCandidateQuestion(
    input: SaveAiQuestionCandidateInput
  ): Promise<{ inserted: boolean; id?: string; reason?: string }> {
    if (!this.db.isConfigured()) {
      return { inserted: false, reason: 'DB_DISABLED' };
    }

    const promptHash = computeNormalizedPromptHash(input.prompt);
    const questionKey = buildStableQuestionKey(input.topicId, input.prompt);
    const safeMinFloor = Math.max(8, Math.min(200, Math.floor(input.minFloor)));

    // Check existing active/candidate questions in this topic for conceptual or answer-set duplicates
    const existingRes = await this.db.query<{
      id: string;
      prompt: string;
      prompt_hash: string;
      known_answers: KnownAnswer[];
    }>(
      `
      SELECT id, prompt, prompt_hash, known_answers
      FROM ai_generated_questions
      WHERE topic_id = $1 AND status IN ('candidate', 'approved')
      LIMIT $2
      `,
      [input.topicId, this.policy.maxStoredQuestionsPerTopic]
    );

    if (existingRes.rows.length >= this.policy.maxStoredQuestionsPerTopic) {
      return { inserted: false, reason: 'TOPIC_CAP_REACHED' };
    }

    if (existingRes.rows.some((r) => r.prompt_hash === promptHash)) {
      return { inserted: false, reason: 'EXACT_DUPLICATE' };
    }

    const existingAsTower = existingRes.rows.map((r) => ({
      prompt: r.prompt,
      knownAnswers: Array.isArray(r.known_answers) ? r.known_answers : [],
    }));
    const candidateAsTower = {
      prompt: input.prompt,
      knownAnswers: input.knownAnswers,
    };

    if (
      existingAsTower.length > 0 &&
      (isConceptuallyDuplicateQuestion(candidateAsTower, existingAsTower) ||
        existingAsTower.some((prev) =>
          haveNearIdenticalAnswerSet(input.knownAnswers, prev.knownAnswers)
        ))
    ) {
      return { inserted: false, reason: 'CONCEPTUAL_DUPLICATE' };
    }

    const id = crypto.randomUUID();
    const res = await this.db.query<{ id: string }>(
      `
      INSERT INTO ai_generated_questions (
        id, topic_id, prompt, prompt_hash, question_key,
        difficulty_tag, min_floor, most_obvious_answer, most_obvious_canonical_id,
        known_answers, canon_evidence, thematic_tags, reference_notes,
        model_generator, model_auditor, audit_summary, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12::jsonb, $13, $14, $15, $16, 'candidate')
      ON CONFLICT (topic_id, prompt_hash) DO NOTHING
      RETURNING id
      `,
      [
        id,
        input.topicId.slice(0, 80),
        input.prompt.slice(0, 400),
        promptHash,
        questionKey,
        input.difficultyTag,
        safeMinFloor,
        input.mostObviousAnswer.slice(0, 140),
        input.mostObviousCanonicalId.slice(0, 120),
        JSON.stringify(input.knownAnswers),
        JSON.stringify(input.canonEvidence),
        JSON.stringify(input.thematicTags.slice(0, 6)),
        input.referenceNotes.slice(0, 320),
        input.modelGenerator.slice(0, 80),
        input.modelAuditor.slice(0, 80),
        input.auditSummary.slice(0, 320),
      ]
    );

    if (res.rows.length === 0) {
      return { inserted: false, reason: 'EXACT_DUPLICATE' };
    }

    return { inserted: true, id: res.rows[0].id };
  }

  public async recordUsageAndEvaluatePromotion(params: {
    topicId: string;
    questionKey: string;
    verifiedMatchObserved: boolean;
  }): Promise<{ status: AiQuestionBankStatus; promoted: boolean } | null> {
    if (!this.db.isConfigured()) return null;

    // Query T4.3 verified exposures if question_performance_stats exists (tolerate 42P01)
    let totalVerifiedExposures = 0;
    try {
      const perfRes = await this.db.query<{ total_exp: number }>(
        `
        SELECT COALESCE(SUM(GREATEST(exposures_count, attempts_count)), 0)::int AS total_exp
        FROM question_performance_stats
        WHERE topic_id = $1 AND question_key = $2 AND trust_level = 'server_verified'
        `,
        [params.topicId, params.questionKey]
      );
      totalVerifiedExposures = Number(perfRes.rows[0]?.total_exp ?? 0);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== '42P01') throw err;
    }

    const matchDelta = params.verifiedMatchObserved ? 1 : 0;
    const res = await this.db.query<{
      id: string;
      status: AiQuestionBankStatus;
      verified_exposures: number;
      verified_matches_count: number;
    }>(
      `
      UPDATE ai_generated_questions
      SET
        usage_count = usage_count + 1,
        verified_matches_count = verified_matches_count + $3,
        verified_exposures = GREATEST(verified_exposures, $4),
        last_served_at = NOW(),
        updated_at = NOW()
      WHERE topic_id = $1 AND question_key = $2 AND status IN ('candidate', 'approved')
      RETURNING id, status, verified_exposures, verified_matches_count
      `,
      [params.topicId, params.questionKey, matchDelta, totalVerifiedExposures]
    );

    const row = res.rows[0];
    if (!row) return null;

    if (
      row.status === 'candidate' &&
      Number(row.verified_exposures) >= this.policy.minVerifiedExposuresForApproval &&
      Number(row.verified_matches_count) >= this.policy.minDistinctMatchesForApproval
    ) {
      await this.db.query(
        `
        UPDATE ai_generated_questions
        SET status = 'approved', approved_at = COALESCE(approved_at, NOW()), updated_at = NOW()
        WHERE id = $1 AND status = 'candidate'
        `,
        [row.id]
      );
      return { status: 'approved', promoted: true };
    }

    return { status: row.status, promoted: false };
  }

  public async updateQuestionStatus(
    id: string,
    status: AiQuestionBankStatus
  ): Promise<boolean> {
    if (!this.db.isConfigured()) return false;
    const res = await this.db.query(
      `
      UPDATE ai_generated_questions
      SET
        status = $2,
        approved_at = CASE WHEN $2 = 'approved' THEN COALESCE(approved_at, NOW()) ELSE approved_at END,
        retired_at = CASE WHEN $2 = 'retired' THEN COALESCE(retired_at, NOW()) ELSE retired_at END,
        updated_at = NOW()
      WHERE id = $1
      `,
      [id, status]
    );
    return res.rowCount > 0;
  }

  public async listBankQuestions(options: {
    topicId?: string;
    statuses?: AiQuestionBankStatus[];
    limit?: number;
  } = {}): Promise<AiBankQuestionEntry[]> {
    if (!this.db.isConfigured()) return [];

    const statuses = options.statuses ?? ['approved', 'candidate'];
    const safeLimit = Math.max(1, Math.min(10_000, Math.floor(options.limit ?? 5_000)));
    const params: unknown[] = [statuses];
    let topicFilter = '';
    if (options.topicId) {
      params.push(options.topicId);
      topicFilter = `AND topic_id = $${params.length}`;
    }
    params.push(safeLimit);

    const res = await this.db.query<{
      id: string;
      topic_id: string;
      prompt: string;
      prompt_hash: string;
      question_key: string;
      difficulty_tag: QuestionDifficultyTag;
      min_floor: number;
      most_obvious_answer: string;
      most_obvious_canonical_id: string;
      known_answers: KnownAnswer[];
      canon_evidence: Record<string, string>;
      thematic_tags: string[];
      reference_notes: string;
      model_generator: string;
      model_auditor: string;
      audit_summary: string;
      status: AiQuestionBankStatus;
      usage_count: number;
      verified_exposures: number;
      verified_matches_count: number;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `
      SELECT *
      FROM ai_generated_questions
      WHERE status = ANY($1::text[])
        ${topicFilter}
      ORDER BY
        CASE WHEN status = 'approved' THEN 0 ELSE 1 END ASC,
        usage_count ASC,
        created_at ASC
      LIMIT $${params.length}
      `,
      params
    );

    return res.rows.map((r) => ({
      id: r.id,
      topicId: r.topic_id,
      prompt: r.prompt,
      promptHash: r.prompt_hash,
      questionKey: r.question_key,
      difficultyTag: r.difficulty_tag,
      minFloor: Number(r.min_floor),
      mostObviousAnswer: r.most_obvious_answer,
      mostObviousCanonicalId: r.most_obvious_canonical_id,
      knownAnswers: Array.isArray(r.known_answers) ? r.known_answers : [],
      canonEvidence: r.canon_evidence ?? {},
      thematicTags: Array.isArray(r.thematic_tags) ? r.thematic_tags : [],
      referenceNotes: r.reference_notes,
      modelGenerator: r.model_generator,
      modelAuditor: r.model_auditor,
      auditSummary: r.audit_summary,
      status: r.status,
      usageCount: Number(r.usage_count),
      verifiedExposures: Number(r.verified_exposures),
      verifiedMatchesCount: Number(r.verified_matches_count),
      createdAt: toIso(r.created_at),
      updatedAt: toIso(r.updated_at),
    }));
  }
}
