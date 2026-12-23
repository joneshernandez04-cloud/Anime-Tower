import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

let cachedBank = null;

/**
 * Loads real canonical answers from the local TypeScript question bank using `tsx`
 * without modifying app source code or adding dependencies.
 */
export function loadQuestionBankForTopic(topicId) {
  if (!cachedBank) {
    cachedBank = new Map();
  }
  if (cachedBank.has(topicId)) {
    return cachedBank.get(topicId);
  }

  const inlineScript = `
    import { getCuratedQuestionCatalogForTopic } from './src/game/questionBank.ts';
    const questions = getCuratedQuestionCatalogForTopic(${JSON.stringify(topicId)});
    const out = questions.map((q) => ({
      id: q.id,
      level: q.level,
      prompt: q.prompt,
      canonicalAnswers: (q.knownAnswers ?? []).map((g) => g.canonicalName ?? g.aliases?.[0] ?? '').filter(Boolean),
    }));
    console.log('__BANK_JSON__' + JSON.stringify(out));
  `;

  const tsxCli = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const raw = execFileSync(process.execPath, [tsxCli, '-e', inlineScript], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const marker = '__BANK_JSON__';
  const idx = raw.lastIndexOf(marker);
  if (idx === -1) {
    throw new Error(`No se pudo leer el banco de preguntas para el tema "${topicId}"`);
  }
  const parsed = JSON.parse(raw.slice(idx + marker.length).trim());
  cachedBank.set(topicId, parsed);
  return parsed;
}

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let allTopicsCache = null;

/**
 * Loads curated canonical answers for ALL registered bank topics once.
 */
export function loadAllTopicsQuestionBank() {
  if (allTopicsCache) return allTopicsCache;

  const inlineScript = `
    import { getCuratedQuestionCatalogForTopic, getRegisteredBankTopicIds } from './src/game/questionBank.ts';
    const out = [];
    for (const topicId of getRegisteredBankTopicIds()) {
      for (const q of getCuratedQuestionCatalogForTopic(topicId)) {
        out.push({
          topicId,
          level: q.level,
          prompt: q.prompt,
          canonicalAnswers: (q.knownAnswers ?? []).map((g) => g.canonicalName ?? g.aliases?.[0] ?? '').filter(Boolean),
        });
      }
    }
    console.log('__ALL_BANK_JSON__' + JSON.stringify(out));
  `;

  const tsxCli = path.join(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const raw = execFileSync(process.execPath, [tsxCli, '-e', inlineScript], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 25 * 1024 * 1024,
  });

  const marker = '__ALL_BANK_JSON__';
  const idx = raw.lastIndexOf(marker);
  if (idx === -1) {
    throw new Error('No se pudo leer el banco completo de preguntas.');
  }
  allTopicsCache = JSON.parse(raw.slice(idx + marker.length).trim());
  return allTopicsCache;
}

export function findValidAnswersAcrossAllTopics(promptText) {
  const bank = loadAllTopicsQuestionBank();
  const normPrompt = normalizeText(promptText);
  const exact = bank.find((q) => normalizeText(q.prompt) === normPrompt);
  if (exact && exact.canonicalAnswers.length > 0) {
    return exact.canonicalAnswers;
  }
  const partial = bank.find(
    (q) =>
      normPrompt.length >= 12 &&
      (normalizeText(q.prompt).includes(normPrompt) ||
        normPrompt.includes(normalizeText(q.prompt)))
  );
  return partial?.canonicalAnswers ?? [];
}

/**
 * Finds valid canonical display answers matching the displayed question prompt.
 */
export function findValidAnswersForPrompt(topicId, promptText) {
  const bank = loadQuestionBankForTopic(topicId);
  const normPrompt = normalizeText(promptText);
  const exact = bank.find((q) => normalizeText(q.prompt) === normPrompt);
  if (exact && exact.canonicalAnswers.length > 0) {
    return exact.canonicalAnswers;
  }
  const partial = bank.find(
    (q) =>
      normalizeText(q.prompt).includes(normPrompt) ||
      normPrompt.includes(normalizeText(q.prompt))
  );
  return partial?.canonicalAnswers ?? [];
}
