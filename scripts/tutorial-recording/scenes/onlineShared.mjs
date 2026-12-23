import { findValidAnswersForPrompt, normalizeText } from '../questionAnswers.mjs';
import { seedDeterministicRandom, seedTutorialSeen } from './classic.mjs';

export async function createGuestOnlineContext(browser, seed = 20261219) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
  });
  await seedTutorialSeen(context);
  await seedDeterministicRandom(context, seed);
  const page = await context.newPage();
  return { context, page };
}

export async function openOnlineHub(page, baseUrl) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });

  const guestBtn = page.getByRole('button', { name: /modo invitado/i });
  const onlineBtn = page.getByTestId('title-online-room-btn');

  await Promise.race([
    guestBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
    onlineBtn.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
  ]);

  if (await guestBtn.isVisible().catch(() => false)) {
    await guestBtn.click();
  }

  await onlineBtn.waitFor({ state: 'visible', timeout: 15000 });
  await onlineBtn.click();
  await page.getByTestId('online-mode-versus-btn').waitFor({ state: 'visible', timeout: 15000 });
}

export async function createOnlineRoom(page, baseUrl, { mode = 'versus', playerName = 'Akira', topicId = 'naruto', topicMode = 'fixed', initialLives = 2 }) {
  await openOnlineHub(page, baseUrl);

  const modeBtnTestId =
    mode === 'survival'
      ? 'online-mode-survival-btn'
      : mode === 'tower-rush'
        ? 'online-mode-tower-rush-btn'
        : 'online-mode-versus-btn';
  await page.getByTestId(modeBtnTestId).click();

  const nameInput = page.getByTestId('online-create-name-input');
  await nameInput.waitFor({ state: 'visible', timeout: 10000 });
  await nameInput.fill(playerName);

  await page.getByTestId('online-create-submit-btn').click();

  const codeEl = page.getByTestId('online-lobby-code');
  await codeEl.waitFor({ state: 'visible', timeout: 15000 });
  const code = (await codeEl.innerText()).trim().replace(/\s+/g, '');

  // Configure topic mode in lobby if requested
  if (topicMode === 'roulette') {
    const rouletteBtn = page.getByRole('button', { name: /ruleta/i }).first();
    if (await rouletteBtn.isVisible().catch(() => false)) {
      await rouletteBtn.click();
      await page.waitForTimeout(200);
    }
  } else if (topicId) {
    const fixedBtn = page.getByRole('button', { name: /temática fija|fija/i }).first();
    if (await fixedBtn.isVisible().catch(() => false)) {
      await fixedBtn.click().catch(() => {});
      await page.waitForTimeout(150);
    }
    const topicCard = page.getByTestId(`online-topic-card-${topicId}`);
    if (await topicCard.isVisible().catch(() => false)) {
      await topicCard.click();
      await page.waitForTimeout(200);
    }
  }

  // Configure lives in Survival lobby if requested
  if (mode === 'survival' && initialLives >= 1 && initialLives <= 5) {
    const livesBtn = page.locator('button', { hasText: new RegExp(`^\\s*${initialLives}\\s*$`) }).first();
    if (await livesBtn.isVisible().catch(() => false)) {
      await livesBtn.click();
      await page.waitForTimeout(150);
    }
  }

  return code;
}

export async function joinOnlineRoom(page, baseUrl, { code, playerName = 'Renji' }) {
  await openOnlineHub(page, baseUrl);
  await page.getByTestId('online-join-code-input').fill(code);
  await page.getByTestId('online-join-name-input').fill(playerName);
  await page.getByTestId('online-join-submit-btn').click();
  await page.getByTestId('online-lobby-code').waitFor({ state: 'visible', timeout: 15000 });
}

export async function startOnlineMatch(hostPage) {
  const startBtn = hostPage.getByTestId('online-start-match-btn');
  await startBtn.waitFor({ state: 'visible', timeout: 15000 });
  await hostPage.waitForFunction(
    () => {
      const btn = document.querySelector('[data-testid="online-start-match-btn"]');
      return btn && !btn.hasAttribute('disabled');
    },
    null,
    { timeout: 15000 }
  );
  await startBtn.click();
}

export async function waitForOnlineQuestion(page, timeoutMs = 25000) {
  const promptEl = page.getByTestId('online-question-prompt');
  await promptEl.waitFor({ state: 'visible', timeout: timeoutMs });
  return (await promptEl.innerText()).trim();
}

export async function waitForVersusQuestion(page, timeoutMs = 30000) {
  const promptEl = page.getByTestId('versus-shared-prompt');
  await promptEl.waitFor({ state: 'visible', timeout: timeoutMs });
  return (await promptEl.innerText()).trim();
}

export async function submitVersusAnswer(page, answer, typingDelayMs = 45) {
  const input = page.getByTestId('versus-answer-input');
  await input.waitFor({ state: 'visible', timeout: 15000 });
  await input.click();
  await input.fill('');
  await input.type(answer, { delay: typingDelayMs });
  await page.waitForTimeout(160);
  await page.getByTestId('versus-answer-submit-btn').click();
}

export async function surrenderVersusRound(page) {
  await page.getByTestId('versus-surrender-btn').click();
  const confirmBtn = page.getByTestId('versus-surrender-confirm-btn');
  await confirmBtn.waitFor({ state: 'visible', timeout: 8000 });
  await confirmBtn.click();
}

export async function forfeitSurvivalTurn(page) {
  await page.getByTestId('online-forfeit-btn').click();
  const confirmBtn = page.getByTestId('online-forfeit-confirm-btn');
  await confirmBtn.waitFor({ state: 'visible', timeout: 8000 });
  await confirmBtn.click();
}

export async function submitOnlineAnswer(page, answer, typingDelayMs = 45) {
  const input = page.getByTestId('online-answer-input');
  await input.waitFor({ state: 'visible', timeout: 15000 });
  await input.click();
  await input.fill('');
  await input.type(answer, { delay: typingDelayMs });
  await page.waitForTimeout(180);
  await page.getByTestId('online-answer-submit-btn').click();
}

export function pickOnlineAnswers(topicId, prompt, usedSet = new Set()) {
  const answers = findValidAnswersForPrompt(topicId, prompt);
  return answers.filter((a) => !usedSet.has(normalizeText(a)));
}
