import {
  createGuestOnlineContext,
  createOnlineRoom,
  forfeitSurvivalTurn,
  joinOnlineRoom,
  startOnlineMatch,
  waitForOnlineQuestion,
} from './onlineShared.mjs';

const TOPIC_ID = 'naruto';

async function getActiveOnlineInputPage(pageA, pageB, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const aEnabled = await pageA
      .getByTestId('online-answer-input')
      .evaluate((el) => el instanceof HTMLInputElement && !el.disabled)
      .catch(() => false);
    if (aEnabled) return { active: pageA, waiting: pageB, activeName: 'Host' };

    const bEnabled = await pageB
      .getByTestId('online-answer-input')
      .evaluate((el) => el instanceof HTMLInputElement && !el.disabled)
      .catch(() => false);
    if (bEnabled) return { active: pageB, waiting: pageA, activeName: 'Rival' };

    await pageA.waitForTimeout(250);
  }
  return null;
}

export const SURVIVAL_SCENES = {
  'survival-1': {
    id: 'survival-1',
    modeId: 'survival',
    title: 'Turnos y vidas',
    description: 'Sala real de Supervivencia (2 vidas): el jugador activo cede/pierde turno y baja de 2 a 1 vida vía WebSocket.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const rival = await createGuestOnlineContext(browser, seed + 11);
      const code = await createOnlineRoom(hostPage, baseUrl, {
        mode: 'survival',
        playerName: 'Akira',
        topicId: TOPIC_ID,
        initialLives: 2,
      });
      await joinOnlineRoom(rival.page, baseUrl, { code, playerName: 'Renji' });
      await startOnlineMatch(hostPage);
      await waitForOnlineQuestion(hostPage, 25000);
      await hostPage.waitForTimeout(450);

      const turn = await getActiveOnlineInputPage(hostPage, rival.page, 15000);
      return {
        extraContexts: [rival.context],
        rivalPage: rival.page,
        activePage: turn?.active ?? hostPage,
      };
    },
    async record(hostPage, { capturePoster, prepared }) {
      await hostPage.waitForTimeout(700);
      // Real forfeit triggers genuine server-side life loss (2 -> 1 life)
      await forfeitSurvivalTurn(prepared.activePage);

      await hostPage.waitForTimeout(2200);
      await capturePoster();
      await hostPage.waitForTimeout(1600);
    },
  },

  'survival-2': {
    id: 'survival-2',
    modeId: 'survival',
    title: 'Ruleta de temáticas',
    description: 'Al perder una vida en Supervivencia con modo Ruleta, el servidor gira la ruleta sincronizada y elige una nueva temática.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const rival = await createGuestOnlineContext(browser, seed + 12);
      const code = await createOnlineRoom(hostPage, baseUrl, {
        mode: 'survival',
        playerName: 'Akira',
        topicMode: 'roulette',
        initialLives: 2,
      });
      await joinOnlineRoom(rival.page, baseUrl, { code, playerName: 'Renji' });
      await startOnlineMatch(hostPage);
      await waitForOnlineQuestion(hostPage, 25000);
      await hostPage.waitForTimeout(400);

      const turn = await getActiveOnlineInputPage(hostPage, rival.page, 15000);
      return {
        extraContexts: [rival.context],
        rivalPage: rival.page,
        activePage: turn?.active ?? hostPage,
      };
    },
    async record(hostPage, { capturePoster, prepared }) {
      await hostPage.waitForTimeout(450);
      // Real forfeit triggers server-side synchronized roulette reel (3.6s)
      await forfeitSurvivalTurn(prepared.activePage);

      await hostPage.waitForTimeout(1800);
      await capturePoster();
      // Let the full 3.6s roulette reel finish revealing the next topic
      await hostPage.waitForTimeout(3400);
    },
  },

  'survival-3': {
    id: 'survival-3',
    modeId: 'survival',
    title: 'Sobrevive al final',
    description: 'Sala real con 1 vida: la eliminación del rival proclama al único superviviente en pantalla de resultados.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const rival = await createGuestOnlineContext(browser, seed + 13);
      const code = await createOnlineRoom(hostPage, baseUrl, {
        mode: 'survival',
        playerName: 'Akira',
        topicId: TOPIC_ID,
        initialLives: 1,
      });
      await joinOnlineRoom(rival.page, baseUrl, { code, playerName: 'Renji' });
      await startOnlineMatch(hostPage);
      await waitForOnlineQuestion(hostPage, 25000);
      await hostPage.waitForTimeout(450);

      const turn = await getActiveOnlineInputPage(hostPage, rival.page, 15000);
      return {
        extraContexts: [rival.context],
        rivalPage: rival.page,
        activePage: turn?.active ?? hostPage,
      };
    },
    async record(hostPage, { capturePoster, prepared }) {
      await hostPage.waitForTimeout(600);
      await forfeitSurvivalTurn(prepared.activePage);

      // Wait for real survival elimination -> Winner/Results podium
      await hostPage.waitForFunction(
        () => {
          const text = (document.body.innerText || '').toUpperCase();
          return (
            text.includes('GANADOR') ||
            text.includes('REVANCHA') ||
            text.includes('SOBREVIV') ||
            text.includes('ÚLTIMO EN PIE') ||
            text.includes('ULTIMO EN PIE')
          );
        },
        null,
        { timeout: 20000 }
      );
      await hostPage.waitForTimeout(1100);
      await capturePoster();
      await hostPage.waitForTimeout(1800);
    },
  },
};
