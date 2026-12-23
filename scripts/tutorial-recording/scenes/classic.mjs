import { findValidAnswersForPrompt, normalizeText } from '../questionAnswers.mjs';

const DEFAULT_TOPIC_ID = 'naruto';

/**
 * Marks all tutorials as seen (v1) so the existing overlay never covers
 * the gameplay being recorded.
 */
export async function seedTutorialSeen(context) {
  const modes = ['classic', 'infinite', 'daily', 'versus', 'survival', 'tower-rush', 'tournament'];
  await context.addInitScript((modeList) => {
    const now = new Date().toISOString();
    for (const modeId of modeList) {
      const key = `anime-tower:mode-tutorial-seen:v1:${modeId}`;
      localStorage.setItem(key, JSON.stringify({ version: 2, outcome: 'completed', seenAt: now }));
    }
  }, modes);
}

/**
 * Installs a deterministic PRNG inside the page so MP4 and WebM runs
 * draw the exact same topic questions and timing behavior.
 */
export async function seedDeterministicRandom(context, seed = 20261219) {
  await context.addInitScript((initialSeed) => {
    let s = initialSeed >>> 0;
    Math.random = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }, seed);
}

export async function enterGuestModeAndClickPlay(page, baseUrl) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });

  const guestBtn = page.getByRole('button', { name: /modo invitado/i });
  const playBtn = page.getByRole('button', { name: /^jugar$/i }).first();

  await Promise.race([
    guestBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
    playBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
  ]);

  if (await guestBtn.isVisible().catch(() => false)) {
    await guestBtn.click();
  }

  await playBtn.waitFor({ state: 'visible', timeout: 15000 });
  await playBtn.click();
}

export async function selectTopicAndWaitForPrompt(page, topicName = 'Naruto') {
  const topicSearch = page.locator('input[placeholder*="Buscar"]').first();
  await topicSearch.waitFor({ state: 'visible', timeout: 10000 });
  await topicSearch.fill(topicName);
  await page.waitForTimeout(250);

  const card = page.getByRole('button', { name: new RegExp(topicName, 'i') }).first();
  await card.waitFor({ state: 'visible', timeout: 10000 });
  await card.click();

  const promptEl = page.getByTestId('question-prompt');
  await promptEl.waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(550);
}

export async function enterClassicNarutoFloor1(page, baseUrl) {
  await enterGuestModeAndClickPlay(page, baseUrl);
  const classicBtn = page.getByTestId('mode-classic-btn');
  await classicBtn.waitFor({ state: 'visible', timeout: 10000 });
  await classicBtn.click();
  await selectTopicAndWaitForPrompt(page, 'Naruto');
}

export async function getPromptText(page) {
  const promptEl = page.getByTestId('question-prompt');
  await promptEl.waitFor({ state: 'visible', timeout: 15000 });
  return (await promptEl.innerText()).trim();
}

export async function submitAnswer(page, answer, typingDelayMs = 65) {
  const input = page.locator('input[placeholder="Escribe tu respuesta..."]');
  await input.waitFor({ state: 'visible', timeout: 10000 });
  await input.click();
  await input.fill('');
  await input.type(answer, { delay: typingDelayMs });
  await page.waitForTimeout(200);
  await page.locator('button[type="submit"]').first().click();
}

export async function waitForFloorNumber(page, expectedFloor, timeoutMs = 12000) {
  await page.waitForFunction(
    (floor) => {
      const el = document.querySelector('[data-testid="hud-floor"]');
      if (!el) return false;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      return text.includes(String(floor));
    },
    expectedFloor,
    { timeout: timeoutMs }
  );
}

export function pickUnusedAnswer(topicId, prompt, usedSet) {
  const answers = findValidAnswersForPrompt(topicId, prompt);
  const candidate = answers.find((a) => !usedSet.has(normalizeText(a)));
  return candidate ?? answers[0] ?? '';
}

export const CLASSIC_SCENES = {
  'classic-1': {
    id: 'classic-1',
    modeId: 'classic',
    title: 'Escala la torre',
    description: 'Responde correctamente una pregunta real y sube del piso 1 al piso 2.',
    async prepare(page, { baseUrl }) {
      await enterClassicNarutoFloor1(page, baseUrl);
    },
    async record(page, { capturePoster }) {
      const prompt = await getPromptText(page);
      const validAnswers = findValidAnswersForPrompt(DEFAULT_TOPIC_ID, prompt);
      const chosenAnswer = validAnswers[0] ?? 'Naruto Uzumaki';

      await page.waitForTimeout(550);
      await submitAnswer(page, chosenAnswer, 65);

      await page.waitForTimeout(750);
      await capturePoster();

      await waitForFloorNumber(page, 2, 12000);
      await page.waitForTimeout(1500);
    },
  },

  'classic-2': {
    id: 'classic-2',
    modeId: 'classic',
    title: 'Respuestas únicas',
    description: 'En el piso 2 intenta repetir la respuesta usada en el piso 1 para mostrar el rechazo real.',
    async prepare(page, { baseUrl }) {
      await enterClassicNarutoFloor1(page, baseUrl);
      const prompt1 = await getPromptText(page);
      const answers1 = findValidAnswersForPrompt(DEFAULT_TOPIC_ID, prompt1);
      const usedAnswer = answers1[0] ?? 'Naruto Uzumaki';

      await submitAnswer(page, usedAnswer, 15);
      await waitForFloorNumber(page, 2, 12000);
      await page.waitForTimeout(550);
      return { usedAnswer };
    },
    async record(page, { capturePoster, prepared }) {
      const usedAnswer = prepared?.usedAnswer ?? 'Naruto Uzumaki';
      await page.waitForTimeout(600);
      await submitAnswer(page, usedAnswer, 65);

      await page.waitForTimeout(750);
      await capturePoster();
      await page.waitForTimeout(1700);
    },
  },

  'classic-3': {
    id: 'classic-3',
    modeId: 'classic',
    title: 'Contra el reloj',
    description: 'En el piso 7 real, muestra el reloj activo, acierta la pregunta final y llega a la pantalla de victoria.',
    async prepare(page, { baseUrl }) {
      await enterClassicNarutoFloor1(page, baseUrl);
      const used = new Set();

      // Advance cleanly through floors 1 -> 6 using real canonical answers
      let lastPrompt = '';
      for (let floor = 1; floor <= 6; floor += 1) {
        if (lastPrompt) {
          await page.waitForFunction(
            (prev) => {
              const el = document.querySelector('[data-testid="question-prompt"]');
              return el && el.textContent && el.textContent.trim() !== prev;
            },
            lastPrompt,
            { timeout: 12000 }
          );
        }
        const prompt = await getPromptText(page);
        lastPrompt = prompt;
        const answer = pickUnusedAnswer(DEFAULT_TOPIC_ID, prompt, used);
        if (!answer) {
          throw new Error(`No se encontró respuesta canónica para piso ${floor}: "${prompt}"`);
        }
        used.add(normalizeText(answer));
        await submitAnswer(page, answer, 10);
        await waitForFloorNumber(page, floor + 1, 12000);
        await page.waitForTimeout(300);
      }

      // Wait explicitly until Floor 7's question prompt replaces Floor 6's prompt
      await page.waitForFunction(
        (prev) => {
          const el = document.querySelector('[data-testid="question-prompt"]');
          return el && el.textContent && el.textContent.trim() !== prev;
        },
        lastPrompt,
        { timeout: 12000 }
      );
      await page.waitForTimeout(450);

      const floor7Prompt = await getPromptText(page);
      const finalAnswer = pickUnusedAnswer(DEFAULT_TOPIC_ID, floor7Prompt, used);
      return { finalAnswer };
    },
    async record(page, { capturePoster, prepared }) {
      const finalAnswer = prepared?.finalAnswer;
      if (!finalAnswer) {
        throw new Error('No se encontró respuesta canónica para el piso 7.');
      }

      // Let viewer see Floor 7 and live countdown ticking
      await page.waitForTimeout(900);
      await submitAnswer(page, finalAnswer, 60);

      // Wait for real Victory / ResultsScreen transition
      await page.waitForFunction(
        () => {
          if (document.querySelector('[data-testid="results-score"]')) return true;
          const text = (document.body.innerText || '').toUpperCase();
          return (
            text.includes('TORRE CONQUISTADA') ||
            text.includes('ALCANZASTE LA CIMA') ||
            text.includes('VICTORIA') ||
            text.includes('JUGAR DE NUEVO')
          );
        },
        null,
        { timeout: 15000 }
      );
      await page.waitForTimeout(900);
      await capturePoster();
      await page.waitForTimeout(1800);
    },
  },
};
