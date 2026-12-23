import { normalizeText } from '../questionAnswers.mjs';
import {
  enterGuestModeAndClickPlay,
  getPromptText,
  pickUnusedAnswer,
  selectTopicAndWaitForPrompt,
  submitAnswer,
  waitForFloorNumber,
} from './classic.mjs';

const DEFAULT_TOPIC_ID = 'naruto';

async function enterInfiniteNarutoFloor1(page, baseUrl) {
  await enterGuestModeAndClickPlay(page, baseUrl);
  const infBtn = page.getByTestId('mode-infinite-btn');
  await infBtn.waitFor({ state: 'visible', timeout: 10000 });
  await infBtn.click();
  await selectTopicAndWaitForPrompt(page, 'Naruto');
}

async function advanceInfiniteFloors(page, startFloor, targetFloor, used) {
  for (let floor = startFloor; floor < targetFloor; floor += 1) {
    const prompt = await getPromptText(page);
    const answer = pickUnusedAnswer(DEFAULT_TOPIC_ID, prompt, used);
    if (!answer) {
      throw new Error(`No se encontró respuesta canónica en Infinito piso ${floor}: "${prompt}"`);
    }
    used.add(normalizeText(answer));
    await submitAnswer(page, answer, 10);
    await waitForFloorNumber(page, floor + 1, 12000);
    await page.waitForTimeout(250);
  }
}

export const INFINITE_SCENES = {
  'infinite-1': {
    id: 'infinite-1',
    modeId: 'infinite',
    title: 'Sin cima final',
    description: 'Avanza en Modo Infinito mostrando la numeración sin límite de 7 pisos.',
    async prepare(page, { baseUrl }) {
      await enterInfiniteNarutoFloor1(page, baseUrl);
      const used = new Set();
      await advanceInfiniteFloors(page, 1, 4, used);
      const prompt = await getPromptText(page);
      const answer = pickUnusedAnswer(DEFAULT_TOPIC_ID, prompt, used);
      await page.waitForTimeout(450);
      return { answer };
    },
    async record(page, { capturePoster, prepared }) {
      await page.waitForTimeout(700);
      await submitAnswer(page, prepared.answer, 60);

      await waitForFloorNumber(page, 5, 12000);
      await page.waitForTimeout(750);
      await capturePoster();
      await page.waitForTimeout(1400);
    },
  },

  'infinite-2': {
    id: 'infinite-2',
    modeId: 'infinite',
    title: 'Respuestas selladas',
    description: 'Con una respuesta ya sellada en Infinito, intenta repetirla para mostrar el bloqueo real.',
    async prepare(page, { baseUrl }) {
      await enterInfiniteNarutoFloor1(page, baseUrl);
      const used = new Set();
      const prompt1 = await getPromptText(page);
      const usedAnswer = pickUnusedAnswer(DEFAULT_TOPIC_ID, prompt1, used);
      used.add(normalizeText(usedAnswer));

      await submitAnswer(page, usedAnswer, 15);
      await waitForFloorNumber(page, 2, 12000);
      await page.waitForTimeout(500);
      return { usedAnswer };
    },
    async record(page, { capturePoster, prepared }) {
      await page.waitForTimeout(600);
      await submitAnswer(page, prepared.usedAnswer, 65);

      await page.waitForTimeout(750);
      await capturePoster();
      await page.waitForTimeout(1700);
    },
  },

  'infinite-3': {
    id: 'infinite-3',
    modeId: 'infinite',
    title: 'Supera tu récord',
    description: 'Finaliza una escalada Infinita real mediante rendición y muestra el récord guardado.',
    async prepare(page, { baseUrl }) {
      await enterInfiniteNarutoFloor1(page, baseUrl);
      const used = new Set();
      await advanceInfiniteFloors(page, 1, 3, used);
      await page.waitForTimeout(500);
    },
    async record(page, { capturePoster }) {
      await page.waitForTimeout(700);

      const surrenderBtn = page.getByTestId('classic-surrender-btn');
      await surrenderBtn.waitFor({ state: 'visible', timeout: 10000 });
      await surrenderBtn.click();

      const confirmBtn = page.getByTestId('classic-surrender-confirm-btn');
      await confirmBtn.waitFor({ state: 'visible', timeout: 10000 });
      await page.waitForTimeout(450);
      await confirmBtn.click();

      await page.waitForFunction(
        () => {
          const text = (document.body.innerText || '').toUpperCase();
          return (
            text.includes('RÉCORD') ||
            text.includes('RECORD') ||
            text.includes('MEJOR') ||
            text.includes('JUGAR DE NUEVO') ||
            text.includes('FIN DE LA ESCALADA')
          );
        },
        null,
        { timeout: 15000 }
      );
      await page.waitForTimeout(850);
      await capturePoster();
      await page.waitForTimeout(1700);
    },
  },
};
