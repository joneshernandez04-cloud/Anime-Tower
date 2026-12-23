import {
  createGuestOnlineContext,
  createOnlineRoom,
  joinOnlineRoom,
  pickOnlineAnswers,
  startOnlineMatch,
  submitVersusAnswer,
  surrenderVersusRound,
  waitForVersusQuestion,
} from './onlineShared.mjs';

const TOPIC_ID = 'naruto';

export const VERSUS_SCENES = {
  'versus-1': {
    id: 'versus-1',
    modeId: 'versus',
    title: 'Todos a la vez',
    description: 'Dos contextos independientes reciben exactamente la misma pregunta simultáneamente vía WebSocket.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const rival = await createGuestOnlineContext(browser, seed + 1);
      const code = await createOnlineRoom(hostPage, baseUrl, {
        mode: 'versus',
        playerName: 'Akira',
        topicId: TOPIC_ID,
      });
      await joinOnlineRoom(rival.page, baseUrl, { code, playerName: 'Renji' });
      // Wait for start button to become enabled (real proof both players joined)
      await hostPage.waitForFunction(
        () => {
          const btn = document.querySelector('[data-testid="online-start-match-btn"]');
          return btn && !btn.hasAttribute('disabled');
        },
        null,
        { timeout: 15000 }
      );
      await startOnlineMatch(hostPage);

      const [hostPrompt, rivalPrompt] = await Promise.all([
        waitForVersusQuestion(hostPage, 30000),
        waitForVersusQuestion(rival.page, 30000),
      ]);
      if (hostPrompt !== rivalPrompt) {
        console.warn(`[versus-1] Prompt mismatch: "${hostPrompt}" vs "${rivalPrompt}"`);
      }
      await hostPage.waitForTimeout(450);
      return {
        extraContexts: [rival.context],
        rivalPage: rival.page,
        hostPrompt,
        code,
      };
    },
    async record(hostPage, { capturePoster }) {
      await hostPage.waitForTimeout(1400);
      await capturePoster();
      await hostPage.waitForTimeout(3200);
    },
  },

  'versus-2': {
    id: 'versus-2',
    modeId: 'versus',
    title: 'Sella respuestas',
    description: 'El rival acierta una respuesta real y la pantalla grabada muestra el sello recibido por WebSocket.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const rival = await createGuestOnlineContext(browser, seed + 2);
      const code = await createOnlineRoom(hostPage, baseUrl, {
        mode: 'versus',
        playerName: 'Akira',
        topicId: TOPIC_ID,
      });
      await joinOnlineRoom(rival.page, baseUrl, { code, playerName: 'Renji' });
      await startOnlineMatch(hostPage);

      const hostPrompt = await waitForVersusQuestion(hostPage, 30000);
      await waitForVersusQuestion(rival.page, 30000);
      await hostPage.waitForTimeout(400);

      const answers = pickOnlineAnswers(TOPIC_ID, hostPrompt);
      return {
        extraContexts: [rival.context],
        rivalPage: rival.page,
        correctAnswer: answers[0] ?? 'Naruto Uzumaki',
        hostPrompt,
      };
    },
    async record(hostPage, { capturePoster, prepared }) {
      // Wait briefly showing active shared question on Host while Rival answers correctly
      await hostPage.waitForTimeout(600);
      await submitVersusAnswer(prepared.rivalPage, prepared.correctAnswer, 25);

      // Wait for real WebSocket broadcast showing Rival's accepted answer on Host
      // and then continue into the reveal/sealed-answers panel if the round ends.
      await hostPage.waitForTimeout(2400);
      await capturePoster();
      await hostPage.waitForTimeout(2800);
    },
  },

  'versus-3': {
    id: 'versus-3',
    modeId: 'versus',
    title: 'Muerte súbita',
    description: 'Ambos jugadores agotan el reloj real en la misma ronda (doble fallo simultáneo) y el servidor activa Muerte Súbita.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const rival = await createGuestOnlineContext(browser, seed + 3);
      const code = await createOnlineRoom(hostPage, baseUrl, {
        mode: 'versus',
        playerName: 'Akira',
        topicId: TOPIC_ID,
      });
      await joinOnlineRoom(rival.page, baseUrl, { code, playerName: 'Renji' });
      await startOnlineMatch(hostPage);

      await waitForVersusQuestion(hostPage, 30000);
      await waitForVersusQuestion(rival.page, 30000);

      // Wait out most of the REAL 30s round clock before starting the camera
      // so the clip stays short (~7s) while showing the genuine timeout -> Sudden Death.
      await hostPage.waitForFunction(
        () => {
          const text = document.body.innerText || '';
          const m = text.match(/\b([1-5])s\b/);
          return Boolean(m);
        },
        null,
        { timeout: 35000 }
      );

      return {
        extraContexts: [rival.context],
        rivalPage: rival.page,
      };
    },
    async record(hostPage, { capturePoster }) {
      // Wait for real VersusMatchEngine Sudden Death banner triggered by simultaneous timeout
      await hostPage.getByTestId('versus-sudden-death-banner').waitFor({ state: 'visible', timeout: 25000 });
      await hostPage.waitForTimeout(1400);
      await capturePoster();
      await hostPage.waitForTimeout(2200);
    },
  },
};
