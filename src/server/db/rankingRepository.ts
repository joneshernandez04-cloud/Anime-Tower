import type {
  CompetitiveRankingEntry,
  DbQueryExecutor,
  MatchMode,
} from './types.ts';

interface RankingQueryRow {
  player_id: string;
  username: string;
  display_name: string;
  best_score: string | number;
  wins: string | number;
  matches_played: string | number;
  correct_answers: string | number;
  total_answers: string | number;
  best_streak: string | number;
}

export interface RankingQueryOptions {
  scope: 'global' | 'mode' | 'topic';
  mode?: MatchMode;
  topicId?: string;
  limit?: number;
  offset?: number;
}

/**
 * Competitive leaderboard repository.
 *
 * INTEGRITY GUARANTEE:
 * Every ranking query strictly filters `m.verification_source = 'server_verified'`
 * and `m.status = 'completed'`. Unverified single-player reports (`unverified_client`)
 * and imported localStorage progress (`local_import`) are structurally excluded
 * at the SQL level and can never contaminate competitive rankings.
 */
export class RankingRepository {
  private readonly db: DbQueryExecutor;

  constructor(db: DbQueryExecutor) {
    this.db = db;
  }

  public async getRankings(
    options: RankingQueryOptions
  ): Promise<{ entries: CompetitiveRankingEntry[]; scope: RankingQueryOptions['scope'] }> {
    const limit = Math.max(1, Math.min(50, Math.floor(options.limit ?? 20)));
    const offset = Math.max(0, Math.floor(options.offset ?? 0));

    const whereClauses = [
      `m.verification_source = 'server_verified'`,
      `m.status = 'completed'`,
      `mp.player_id IS NOT NULL`,
    ];
    const params: unknown[] = [];

    if (options.scope === 'mode' && options.mode) {
      params.push(options.mode);
      whereClauses.push(`m.mode = $${params.length}`);
    }
    if (options.scope === 'topic' && options.topicId) {
      params.push(options.topicId);
      whereClauses.push(`m.topic_id = $${params.length}`);
    }

    const queryParams = [...params, limit, offset];
    const whereSql = whereClauses.join(' AND ');

    const result = await this.db.query<RankingQueryRow>(
      `
      SELECT
        p.id AS player_id,
        p.username,
        p.display_name,
        MAX(mp.score) AS best_score,
        SUM(CASE WHEN mp.won THEN 1 ELSE 0 END) AS wins,
        COUNT(*) AS matches_played,
        SUM(mp.correct_answers) AS correct_answers,
        SUM(mp.total_answers) AS total_answers,
        MAX(mp.max_streak) AS best_streak
      FROM match_participants mp
      INNER JOIN matches m ON m.id = mp.match_id
      INNER JOIN players p ON p.id = mp.player_id
      WHERE ${whereSql}
      GROUP BY p.id, p.username, p.display_name
      ORDER BY
        MAX(mp.score) DESC,
        SUM(CASE WHEN mp.won THEN 1 ELSE 0 END) DESC,
        CASE
          WHEN SUM(mp.total_answers) > 0
          THEN (SUM(mp.correct_answers)::numeric / SUM(mp.total_answers)::numeric)
          ELSE 0
        END DESC,
        MAX(mp.max_streak) DESC,
        COUNT(*) DESC,
        p.id ASC
      LIMIT $${queryParams.length - 1}
      OFFSET $${queryParams.length}
      `,
      queryParams
    );

    const entries: CompetitiveRankingEntry[] = result.rows.map((row, idx) => {
      const correct = Number(row.correct_answers ?? 0);
      const total = Number(row.total_answers ?? 0);
      return {
        rank: offset + idx + 1,
        playerId: row.player_id,
        username: row.username,
        displayName: row.display_name,
        bestScore: Number(row.best_score ?? 0),
        wins: Number(row.wins ?? 0),
        matchesPlayed: Number(row.matches_played ?? 0),
        accuracyPct: total > 0 ? Math.min(100, Math.round((correct / total) * 100)) : 0,
        bestStreak: Number(row.best_streak ?? 0),
        verificationSource: 'server_verified',
      };
    });

    return { entries, scope: options.scope };
  }
}
