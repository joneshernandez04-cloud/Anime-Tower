import 'dotenv/config';
import { logServerError } from '../security/safeLogger.ts';
import { runMigrations } from './migrator.ts';
import { createDatabaseFromEnv } from './pool.ts';

async function main(): Promise<void> {
  const db = createDatabaseFromEnv();
  if (!db.isConfigured()) {
    console.error(
      '[ANIME TOWER] DATABASE_URL no está configurada. Define DATABASE_URL antes de ejecutar db:migrate.'
    );
    process.exitCode = 1;
    return;
  }

  try {
    const summary = await runMigrations(db);
    console.log(
      `[ANIME TOWER] Migraciones completadas: ${summary.applied.length} aplicadas, ${summary.skipped.length} omitidas (${summary.totalAvailable} totales).`
    );
    if (summary.applied.length > 0) {
      console.log(`[ANIME TOWER] Aplicadas: ${summary.applied.join(', ')}`);
    }
  } catch (error) {
    logServerError('Error ejecutando migraciones PostgreSQL', error);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}

void main();
