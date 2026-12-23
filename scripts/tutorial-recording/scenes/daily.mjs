import { getPromptText, submitAnswer, waitForFloorNumber } from './classic.mjs';

async function enterTitleScreenAsGuest(page, baseUrl) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  const guestBtn = page.getByRole('button', { name: /modo invitado/i });
  const dailyBtn = page.getByTestId('title-daily-challenge-btn');

  await Promise.race([
    guestBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
    dailyBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
  ]);

  if (await guestBtn.isVisible().catch(() => false)) {
    await guestBtn.click();
  }

  await dailyBtn.waitFor({ state: 'visible', timeout: 15000 });
}

async function openDailyLobbyFromTitle(page) {
  const dailyBtn = page.getByTestId('title-daily-challenge-btn');
  await dailyBtn.waitFor({ state: 'visible', timeout: 15000 });
  await dailyBtn.click();
  await page.getByTestId('daily-challenge-screen').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForTimeout(600);
}

/**
 * Registers a unique local test user in the isolated in-memory PGlite server
 * and stores its session token via the real login UI so every recording of
 * `daily-2` gets a fresh, real server-validated official attempt.
 */
async function registerAndLoginDailyTestUser(page, baseUrl) {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.slice(0, 8);
  const username = `D${suffix}`;
  const password = 'DailyDemoPassword123!';

  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) {
    throw new Error(`No se pudo registrar usuario de prueba para daily-2: HTTP ${res.status}`);
  }

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  const userInput = page.locator('input[type="text"]').first();
  const passInput = page.locator('input[type="password"]').first();
  await userInput.waitFor({ state: 'visible', timeout: 15000 });
  await userInput.fill(username);
  await passInput.fill(password);
  await page.getByRole('button', { name: /^entrar$/i }).first().click();

  await page.getByTestId('title-daily-challenge-btn').waitFor({ state: 'visible', timeout: 15000 });
  return { username };
}

export const DAILY_SCENES = {
  'daily-1': {
    id: 'daily-1',
    modeId: 'daily',
    title: 'Mismo reto para todos',
    description: 'Muestra el lobby real del Reto Diario con fecha UTC, temática, Experto y 7 pisos.',
    async prepare(page, { baseUrl }) {
      await enterTitleScreenAsGuest(page, baseUrl);
      await page.waitForTimeout(400);
    },
    async record(page, { capturePoster }) {
      await page.waitForTimeout(450);
      await openDailyLobbyFromTitle(page);
      // Scroll slightly past the fixed header date bar so the card highlights
      // topic, "7 pisos", "Experto", "30s / piso", and P1..P7 limits without foregrounding the recording date.
      await page.evaluate(() => window.scrollBy({ top: 110, behavior: 'instant' }));
      await page.waitForTimeout(1000);
      await capturePoster();
      await page.waitForTimeout(2600);
    },
  },

  'daily-2': {
    id: 'daily-2',
    modeId: 'daily',
    title: 'Un intento oficial',
    description: 'Inicia un intento oficial validado contra PGlite, muestra el reloj de 30s y acierta el piso 1.',
    async prepare(page, { baseUrl }) {
      await registerAndLoginDailyTestUser(page, baseUrl);
      await openDailyLobbyFromTitle(page);
      await page.getByTestId('daily-start-btn').waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(450);
    },
    async record(page, { capturePoster, serverMeta }) {
      const startBtn = page.getByTestId('daily-start-btn');
      await startBtn.waitFor({ state: 'visible', timeout: 10000 });
      await startBtn.click();

      // Wait for real server-validated Floor 1 question
      const promptEl = page.getByTestId('question-prompt');
      await promptEl.waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(700);

      const promptText = await getPromptText(page);
      const floor1Meta = serverMeta?.dailyAnswers?.find((q) => q.floor === 1);
      const answer = floor1Meta?.answers?.[0] ?? 'Yoichi Isagi';

      // Submit valid answer for the official Daily attempt
      await submitAnswer(page, answer, 60);

      // Capture poster on valid feedback / transition to floor 2
      await page.waitForTimeout(800);
      await capturePoster();

      await waitForFloorNumber(page, 2, 15000);
      await page.waitForTimeout(1400);
      void promptText;
    },
  },

  'daily-3': {
    id: 'daily-3',
    modeId: 'daily',
    title: 'Ranking diario',
    description: 'Muestra el panel real de ranking diario poblado desde PGlite con participantes de prueba.',
    async prepare(page, { baseUrl }) {
      await enterTitleScreenAsGuest(page, baseUrl);
      await openDailyLobbyFromTitle(page);
      const rankingEl = page.getByTestId('daily-ranking-section');
      await rankingEl.waitFor({ state: 'visible', timeout: 15000 });
      await rankingEl.scrollIntoViewIfNeeded();
      await page.waitForTimeout(600);
    },
    async record(page, { capturePoster }) {
      const rankingEl = page.getByTestId('daily-ranking-section');
      await rankingEl.scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);

      const refreshBtn = page.getByTestId('daily-ranking-refresh-btn');
      if (await refreshBtn.isVisible().catch(() => false)) {
        await refreshBtn.click();
        await page.waitForTimeout(900);
      }

      await capturePoster();
      await page.waitForTimeout(2000);
    },
  },
};
