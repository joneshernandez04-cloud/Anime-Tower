import 'dotenv/config';
import { DailyChallengeRepository } from '../dailyChallengeRepository.ts';
import {
  DEFAULT_DAILY_HORIZON_DAYS,
  prepareDailyChallengeHorizon,
} from '../dailyChallengeScheduler.ts';
import { createDatabaseFromEnv } from './pool.ts';

async function main() {
  const db = createDatabaseFromEnv();
  if (!db.isConfigured()) {
    console.error('[ANIME TOWER] DATABASE_URL no configurada. Abortando preparación de retos diarios.');
    process.exitCode = 1;
    return;
  }

  try {
    const repo = new DailyChallengeRepository(db);
    const horizonArg = Number(process.env.DAILY_CHALLENGE_HORIZON_DAYS);
    const horizonDays =
      Number.isInteger(horizonArg) && horizonArg >= 1 && horizonArg <= 30
        ? horizonArg
        : DEFAULT_DAILY_HORIZON_DAYS;

    const report = await prepareDailyChallengeHorizon({ repo, horizonDays });
    console.log(
      JSON.stringify({
        event: 'daily_challenge_horizon_prepared',
        baseDateUtc: report.baseDateUtc,
        horizonDays: report.horizonDays,
        createdCount: report.createdDates.length,
        existingCount: report.existingDates.length,
        failedCount: report.failedDates.length,
        createdDates: report.createdDates,
      })
    );
    if (report.failedDates.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}

void main();
