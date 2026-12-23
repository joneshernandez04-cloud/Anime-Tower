import { findValidAnswersAcrossAllTopics, normalizeText } from '../questionAnswers.mjs';
import {
  createGuestOnlineContext,
  createOnlineRoom,
  joinOnlineRoom,
  startOnlineMatch,
} from './onlineShared.mjs';

async function waitForTowerRushQuestion(page, timeoutMs = 30000) {
  const promptEl = page.getByTestId('tower-rush-question-prompt');
  await promptEl.waitFor({ state: 'visible', timeout: timeoutMs });
  return (await promptEl.innerText()).trim();
}

async function waitForTowerRushPromptChange(page, prevPrompt, timeoutMs = 15000) {
  await page.waitForFunction(
    (prev) => {
      const el = document.querySelector('[data-testid="tower-rush-question-prompt"]');
      return Boolean(el && el.textContent && el.textContent.trim() !== prev);
    },
    prevPrompt,
    { timeout: timeoutMs }
  );
  return waitForTowerRushQuestion(page, 5000);
}

async function submitTowerRushAnswer(page, answer, typingDelayMs = 40) {
  const input = page.getByTestId('tower-rush-answer-input');
  await input.waitFor({ state: 'visible', timeout: 15000 });
  await input.click();
  await input.fill('');
  await input.type(answer, { delay: typingDelayMs });
  await page.waitForTimeout(140);
  await page.getByTestId('tower-rush-submit-btn').click();
}

function pickUnusedCrossTopic(prompt, usedSet = new Set()) {
  const answers = findValidAnswersAcrossAllTopics(prompt);
  return answers.find((a) => !usedSet.has(normalizeText(a))) ?? answers[0] ?? '';
}

async function createTowerRushDuel(hostPage, { baseUrl, browser, seed }) {
  const rival = await createGuestOnlineContext(browser, seed + 21);
  const code = await createOnlineRoom(hostPage, baseUrl, {
    mode: 'tower-rush',
    playerName: 'Akira',
    topicId: 'naruto',
  });
  await joinOnlineRoom(rival.page, baseUrl, { code, playerName: 'Renji' });
  await startOnlineMatch(hostPage);

  const [hostPrompt, rivalPrompt] = await Promise.all([
    waitForTowerRushQuestion(hostPage, 35000),
    waitForTowerRushQuestion(rival.page, 35000),
  ]);
  if (hostPrompt !== rivalPrompt) {
    console.warn(`[tower-rush] Prompt mismatch: "${hostPrompt}" vs "${rivalPrompt}"`);
  }
  await hostPage.waitForTimeout(400);
  return { rival, hostPrompt, code };
}

export const TOWER_RUSH_SCENES = {
  'rush-1': {
    id: 'rush-1',
    modeId: 'tower-rush',
    title: 'Sé el más rápido',
    description: 'Dos jugadores reciben la misma pregunta en Tower Rush; Akira acierta y se adelanta mientras Renji permanece en el piso 1.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const { rival, hostPrompt } = await createTowerRushDuel(hostPage, {
        baseUrl,
        browser,
        seed,
      });
      const answer = pickUnusedCrossTopic(hostPrompt);
      if (!answer) {
        throw new Error(`No se encontró respuesta canónica para Tower Rush: "${hostPrompt}"`);
      }
      return {
        extraContexts: [rival.context],
        rivalPage: rival.page,
        hostPrompt,
        answer,
      };
    },
    async record(hostPage, { capturePoster, prepared }) {
      await hostPage.waitForTimeout(600);
      await submitTowerRushAnswer(hostPage, prepared.answer, 45);
      await waitForTowerRushPromptChange(hostPage, prepared.hostPrompt, 15000);
      await hostPage.waitForTimeout(900);
      await capturePoster();
      await hostPage.waitForTimeout(1600);
    },
  },

  'rush-2': {
    id: 'rush-2',
    modeId: 'tower-rush',
    title: 'Reintentos libres',
    description: 'Un error en Tower Rush no elimina al jugador: muestra feedback, permanece en el mismo piso y luego acierta.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const { rival, hostPrompt } = await createTowerRushDuel(hostPage, {
        baseUrl,
        browser,
        seed: seed + 100,
      });
      const answer = pickUnusedCrossTopic(hostPrompt);
      if (!answer) {
        throw new Error(`No se encontró respuesta canónica para Tower Rush rush-2: "${hostPrompt}"`);
      }
      return {
        extraContexts: [rival.context],
        rivalPage: rival.page,
        hostPrompt,
        answer,
      };
    },
    async record(hostPage, { capturePoster, prepared }) {
      await hostPage.waitForTimeout(500);
      // 1) Wrong answer -> real error feedback, still on Floor 1
      await submitTowerRushAnswer(hostPage, 'RespuestaIncorrectaDemo', 35);
      await hostPage.getByTestId('tower-rush-feedback').waitFor({ state: 'visible', timeout: 10000 });
      await hostPage.waitForTimeout(900);
      await capturePoster();

      // 2) Correct answer right after -> genuine advance to Floor 2
      await hostPage.waitForTimeout(450);
      await submitTowerRushAnswer(hostPage, prepared.answer, 40);
      await waitForTowerRushPromptChange(hostPage, prepared.hostPrompt, 15000);
      await hostPage.waitForTimeout(1400);
    },
  },

  'rush-3': {
    id: 'rush-3',
    modeId: 'tower-rush',
    title: 'Completa la torre',
    description: 'Prepara una carrera real hasta el último piso y graba el acierto final que proclama al ganador en el podio de Tower Rush.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const { rival, hostPrompt } = await createTowerRushDuel(hostPage, {
        baseUrl,
        browser,
        seed: seed + 200,
      });
      const used = new Set();
      let currentPrompt = hostPrompt;

      // Determine real total floors from indicator (default 7, could be 5/7/10)
      const indicatorText = await hostPage.getByTestId('tower-rush-floor-indicator').innerText();
      const match = /\/\s*(\d+)/.exec(indicatorText);
      const totalFloors = match ? Number(match[1]) : 7;

      // Advance Host cleanly through floors 1..(totalFloors - 1) using real canonical answers
      for (let floor = 1; floor < totalFloors; floor += 1) {
        const answer = pickUnusedCrossTopic(currentPrompt, used);
        if (!answer) {
          throw new Error(`No se encontró respuesta canónica en Tower Rush piso ${floor}: "${currentPrompt}"`);
        }
        used.add(normalizeText(answer));
        await submitTowerRushAnswer(hostPage, answer, 10);
        currentPrompt = await waitForTowerRushPromptChange(hostPage, currentPrompt, 15000);
        await hostPage.waitForTimeout(200);
      }

      // Advance Rival slightly so the race looks genuinely competitive
      const rivalPrompt1 = await waitForTowerRushQuestion(rival.page, 5000);
      const rivalAns1 = pickUnusedCrossTopic(rivalPrompt1, new Set());
      if (rivalAns1) {
        await submitTowerRushAnswer(rival.page, rivalAns1, 10).catch(() => {});
      }

      const finalAnswer = pickUnusedCrossTopic(currentPrompt, used);
      if (!finalAnswer) {
        throw new Error(`No se encontró respuesta canónica en Tower Rush piso final: "${currentPrompt}"`);
      }
      await hostPage.waitForTimeout(450);

      return {
        extraContexts: [rival.context],
        rivalPage: rival.page,
        finalAnswer,
      };
    },
    async record(hostPage, { capturePoster, prepared }) {
      await hostPage.waitForTimeout(700);
      await submitTowerRushAnswer(hostPage, prepared.finalAnswer, 55);

      await hostPage.getByTestId('tower-rush-podium-view').waitFor({ state: 'visible', timeout: 20000 });
      await hostPage.waitForTimeout(1200);
      await capturePoster();
      await hostPage.waitForTimeout(1800);
    },
  },
};
