import { seedDeterministicRandom, seedTutorialSeen } from './classic.mjs';
import {
  submitVersusAnswer,
  waitForVersusQuestion,
} from './onlineShared.mjs';
import { findValidAnswersAcrossAllTopics } from '../questionAnswers.mjs';

const DEMO_USERS = [
  { username: 'AoiDemo', displayName: 'AoiDemo' },
  { username: 'RenDemo', displayName: 'RenDemo' },
  { username: 'MikaDemo', displayName: 'MikaDemo' },
  { username: 'TaroDemo', displayName: 'TaroDemo' },
];

async function createAuthenticatedTournamentContext(browser, baseUrl, baseName, seed) {
  const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;
  const username = `${baseName.slice(0, 8)}${suffix}`.slice(0, 14);
  const email = `${username.toLowerCase()}@example.test`;
  const password = 'TournamentDemoPassword123!';

  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email, password }),
  });
  if (!res.ok) {
    throw new Error(`No se pudo registrar ${username}: HTTP ${res.status}`);
  }

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
  });
  await seedTutorialSeen(context);
  await seedDeterministicRandom(context, seed);
  const page = await context.newPage();

  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  const userInput = page.locator('input[type="text"]').first();
  const passInput = page.locator('input[type="password"]').first();
  await userInput.waitFor({ state: 'visible', timeout: 15000 });
  await userInput.fill(username);
  await passInput.fill(password);
  await page.getByRole('button', { name: /^entrar$/i }).first().click();

  await page.getByTestId('title-online-room-btn').waitFor({ state: 'visible', timeout: 15000 });
  await page.getByTestId('title-online-room-btn').click();
  await page.getByTestId('online-tournament-section').waitFor({ state: 'visible', timeout: 15000 });

  return { context, page, username };
}

async function extractTournamentCode(hostPage) {
  const codeSpan = hostPage.getByTestId('tournament-copy-code-btn').locator('span').first();
  await codeSpan.waitFor({ state: 'visible', timeout: 10000 });
  const code = (await codeSpan.innerText()).trim().toUpperCase();
  return code || null;
}

async function setupFourPlayerTournament(hostPage, { baseUrl, browser, seed, label }) {
  // Reuse hostPage as AoiDemo by logging in on hostPage's context
  const players = [];
  const registerAndLoginHost = async () => {
    const suffix = `${Date.now().toString(36).slice(-4)}${label}`;
    const username = `Aoi${suffix}`.slice(0, 14);
    const email = `${username.toLowerCase()}@example.test`;
    const password = 'TournamentDemoPassword123!';
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, email, password }),
    });
    if (!res.ok) {
      throw new Error(`No se pudo registrar host ${username}: HTTP ${res.status}`);
    }
    await hostPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await hostPage.locator('input[type="text"]').first().fill(username);
    await hostPage.locator('input[type="password"]').first().fill(password);
    await hostPage.getByRole('button', { name: /^entrar$/i }).first().click();
    await hostPage.getByTestId('title-online-room-btn').waitFor({ state: 'visible', timeout: 15000 });
    await hostPage.getByTestId('title-online-room-btn').click();
    await hostPage.getByTestId('online-tournament-section').waitFor({ state: 'visible', timeout: 15000 });
    return { context: null, page: hostPage, username };
  };

  const host = await registerAndLoginHost();
  players.push(host);

  const others = await Promise.all([
    createAuthenticatedTournamentContext(browser, baseUrl, DEMO_USERS[1].username, seed + 1),
    createAuthenticatedTournamentContext(browser, baseUrl, DEMO_USERS[2].username, seed + 2),
    createAuthenticatedTournamentContext(browser, baseUrl, DEMO_USERS[3].username, seed + 3),
  ]);
  players.push(...others);

  const extraContexts = others.map((p) => p.context);

  // Host creates 4-player tournament
  await hostPage.getByTestId('tournament-cap-4-btn').click();
  await hostPage.waitForTimeout(150);
  await hostPage.getByTestId('tournament-create-btn').click();
  await hostPage.getByTestId('tournament-bracket-panel').waitFor({ state: 'visible', timeout: 15000 });
  await hostPage.waitForTimeout(500);

  const code = await extractTournamentCode(hostPage);
  if (!code) {
    throw new Error('No se pudo extraer el código del torneo recién creado.');
  }

  // Remaining 3 real authenticated accounts join with the code
  for (const p of others) {
    await p.page.getByTestId('tournament-code-input').fill(code);
    await p.page.getByTestId('tournament-join-btn').click();
    await p.page.getByTestId('tournament-bracket-panel').waitFor({ state: 'visible', timeout: 15000 });
    await p.page.waitForTimeout(250);
  }

  await hostPage.waitForTimeout(600);
  await hostPage.getByTestId('tournament-bracket-panel').scrollIntoViewIfNeeded();
  await hostPage.waitForTimeout(300);
  return { players, extraContexts, code };
}

async function startTournamentAndEnterMatches(hostPage, players) {
  const startBtn = hostPage.getByTestId('tournament-start-btn');
  await startBtn.waitFor({ state: 'visible', timeout: 10000 });
  await hostPage.waitForFunction(
    () => {
      const btn = document.querySelector('[data-testid="tournament-start-btn"]');
      return btn && !btn.hasAttribute('disabled');
    },
    null,
    { timeout: 15000 }
  );
  await startBtn.click();

  // Wait for check-in banners and have ALL 4 players enter their assigned reserved 1v1 rooms
  for (const p of players) {
    const enterBtn = p.page.getByTestId('tournament-enter-match-btn');
    await enterBtn.waitFor({ state: 'visible', timeout: 20000 });
  }
  await Promise.all(
    players.map(async (p) => {
      await p.page.getByTestId('tournament-enter-match-btn').click();
    })
  );
  await Promise.all(players.map((p) => waitForVersusQuestion(p.page, 35000)));
}

async function surrenderVersusMatch(page) {
  const btn = page.getByTestId('versus-surrender-btn');
  await btn.waitFor({ state: 'visible', timeout: 10000 });
  await btn.click();
  const confirmBtn = page.getByTestId('versus-surrender-confirm-btn');
  await confirmBtn.waitFor({ state: 'visible', timeout: 8000 });
  await confirmBtn.click();
}

async function returnToTournamentBracket(page, code) {
  const exitBtn = page.getByTestId('versus-podium-exit-btn');
  await exitBtn.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  if (await exitBtn.isVisible().catch(() => false)) {
    await exitBtn.click().catch(() => {});
    const confirmExit = page.getByTestId('versus-podium-exit-confirm-btn');
    await confirmExit.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
    if (await confirmExit.isVisible().catch(() => false)) {
      await confirmExit.click().catch(() => {});
    }
  }
  // If exiting the podium sent the player to TitleScreen, click SALA ONLINE
  const onlineBtn = page.getByTestId('title-online-room-btn');
  if (await onlineBtn.isVisible().catch(() => false)) {
    await onlineBtn.click().catch(() => {});
  }
  await page.getByTestId('online-tournament-section').waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});

  // If the bracket isn't already open on remount, re-subscribe to the live tournament via its real code
  const bracket = page.getByTestId('tournament-bracket-panel');
  if (!(await bracket.isVisible().catch(() => false)) && code) {
    const codeInput = page.getByTestId('tournament-code-input');
    if (await codeInput.isVisible().catch(() => false)) {
      await codeInput.fill(code);
      await page.getByTestId('tournament-spectate-btn').click();
    }
  }
  await bracket.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  await bracket.scrollIntoViewIfNeeded().catch(() => {});
}

export const TOURNAMENT_SCENES = {
  'tournament-1': {
    id: 'tournament-1',
    modeId: 'tournament',
    title: 'Mínimo 4 jugadores',
    description: 'Crea un torneo real de 4 plazas en PGlite y muestra los 4 participantes autenticados unidos (4/4).',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const res = await setupFourPlayerTournament(hostPage, {
        baseUrl,
        browser,
        seed: seed + 300,
        label: '1',
      });
      return res;
    },
    async record(hostPage, { capturePoster }) {
      await hostPage.waitForTimeout(1400);
      await capturePoster();
      await hostPage.waitForTimeout(3600);
    },
  },

  'tournament-2': {
    id: 'tournament-2',
    modeId: 'tournament',
    title: 'Rondas simultáneas',
    description: 'Inicia un torneo de 4 jugadores: muestra la llave con 2 mesas 1v1 reservadas y entra a la mesa Versus real.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const res = await setupFourPlayerTournament(hostPage, {
        baseUrl,
        browser,
        seed: seed + 400,
        label: '2',
      });
      const startBtn = hostPage.getByTestId('tournament-start-btn');
      await startBtn.waitFor({ state: 'visible', timeout: 10000 });
      await startBtn.click();
      for (const p of res.players) {
        await p.page.getByTestId('tournament-enter-match-btn').waitFor({ state: 'visible', timeout: 20000 });
      }
      await hostPage.waitForTimeout(500);
      return res;
    },
    async record(hostPage, { capturePoster, prepared }) {
      // Frame the full live bracket with both R1 matches in CHECK-IN
      await hostPage.getByTestId('tournament-bracket-panel').scrollIntoViewIfNeeded().catch(() => {});
      await hostPage.waitForTimeout(900);
      await capturePoster();

      // Enter all 4 players into their real 1v1 reserved Versus rooms
      await Promise.all(
        prepared.players.map((p) => p.page.getByTestId('tournament-enter-match-btn').click())
      );
      await waitForVersusQuestion(hostPage, 30000);
      await hostPage.waitForTimeout(1600);
    },
  },

  'tournament-3': {
    id: 'tournament-3',
    modeId: 'tournament',
    title: 'Avanza en la llave',
    description: 'Un cruce de Ronda 1 termina por victoria real mientras el otro sigue activo, demostrando la barrera entre rondas.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const res = await setupFourPlayerTournament(hostPage, {
        baseUrl,
        browser,
        seed: seed + 500,
        label: '3',
      });
      await startTournamentAndEnterMatches(hostPage, res.players);
      await hostPage.waitForTimeout(500);

      // Pair players who share the exact same room code (via header text or prompt)
      const roomByPlayer = await Promise.all(
        res.players.map(async (p) => {
          const text = await p.page.evaluate(() => document.body.innerText || '');
          const m = /SALA\s+([A-Z0-9]{6})/i.exec(text);
          return { player: p, room: m ? m[1] : p.username };
        })
      );
      const firstRoom = roomByPlayer[0].room;
      const match1 = roomByPlayer.filter((r) => r.room === firstRoom).map((r) => r.player);
      const loser = match1[1] ?? res.players[1];

      return { ...res, match1Loser: loser, match1Winner: match1[0] ?? res.players[0] };
    },
    async record(hostPage, { capturePoster, prepared }) {
      await hostPage.waitForTimeout(600);
      // Finish Match 1 legitimately via forfeit while Match 2 remains actively playing
      await surrenderVersusMatch(prepared.match1Loser.page);

      // Return winner to bracket showing advancement while Match 2 is STILL active (round barrier)
      await hostPage.waitForTimeout(1800);
      await returnToTournamentBracket(hostPage, prepared.code);
      await hostPage.waitForTimeout(1200);
      await capturePoster();
      await hostPage.waitForTimeout(2000);
    },
  },

  'tournament-4': {
    id: 'tournament-4',
    modeId: 'tournament',
    title: 'Un solo campeón',
    description: 'Un eliminado observa la llave en tiempo real mientras se juega la gran final y se proclama al único campeón.',
    async prepare(hostPage, { baseUrl, browser, seed }) {
      const res = await setupFourPlayerTournament(hostPage, {
        baseUrl,
        browser,
        seed: seed + 600,
        label: '4',
      });
      await startTournamentAndEnterMatches(hostPage, res.players);

      // Group into real Match 1 and Match 2 using actual room code (6-10 alphanumeric chars)
      const roomByPlayer = await Promise.all(
        res.players.map(async (p) => {
          const text = await p.page.evaluate(() => document.body.innerText || '');
          const m = /SALA\s+([A-Z0-9]{6,10})/i.exec(text);
          return { player: p, room: m ? m[1] : p.username };
        })
      );
      const rooms = [...new Set(roomByPlayer.map((r) => r.room))];
      const m1 = roomByPlayer.filter((r) => r.room === rooms[0]).map((r) => r.player);
      const m2 = roomByPlayer.filter((r) => r.room === rooms[1]).map((r) => r.player);
      if (m1.length < 2 || m2.length < 2) {
        throw new Error(`No se pudieron agrupar las 2 mesas R1: ${JSON.stringify(roomByPlayer.map((x) => [x.player.username, x.room]))}`);
      }

      // Guarantee hostPage is one of the eliminated spectators for the recorded perspective
      const hostInM1 = m1.some((p) => p.page === hostPage);
      const m1Loser = hostInM1 ? m1.find((p) => p.page === hostPage) : m1[1];
      const m1Winner = m1.find((p) => p !== m1Loser);
      const m2Loser = !hostInM1 ? m2.find((p) => p.page === hostPage) : m2[1];
      const m2Winner = m2.find((p) => p !== m2Loser);

      // Listen for the real server-emitted `tournament:match-assigned` WS event for the Grand Final
      let finalRoomCode = null;
      const attachWsListener = (targetPage) => {
        targetPage.on('websocket', (ws) => {
          ws.on('framereceived', (frame) => {
            try {
              const msg = JSON.parse(String(frame.payload));
              if (msg?.type === 'tournament:match-assigned' && msg?.roundNumber === 2 && msg?.roomCode) {
                finalRoomCode = msg.roomCode;
              }
            } catch {
              // ignore non-JSON frames
            }
          });
        });
      };
      attachWsListener(m1Winner.page);
      attachWsListener(m2Winner.page);

      // Finish Match 1 first and return Match 1 participants to the live bracket BEFORE Match 2 ends
      await surrenderVersusMatch(m1Loser.page);
      await hostPage.waitForTimeout(1500);
      await returnToTournamentBracket(m1Winner.page, res.code);
      await returnToTournamentBracket(m1Loser.page, res.code);

      // Re-attach listener to any new WS opened during returnToTournamentBracket
      attachWsListener(m1Winner.page);
      attachWsListener(m2Winner.page);

      // Finish Match 2 legitimately -> TournamentCoordinator creates the Grand Final & pushes assignment
      await surrenderVersusMatch(m2Loser.page);
      await hostPage.waitForTimeout(2000);
      await returnToTournamentBracket(m2Loser.page, res.code);
      await returnToTournamentBracket(hostPage, res.code);

      // Wait briefly for Grand Final assignment WS frame (or check-in banner)
      const deadline = Date.now() + 15000;
      while (!finalRoomCode && Date.now() < deadline) {
        await hostPage.waitForTimeout(300);
      }
      if (!finalRoomCode) {
        // Also check already-rendered enter-match button on m1Winner
        const m1EnterVisible = await m1Winner.page.getByTestId('tournament-enter-match-btn').isVisible().catch(() => false);
        if (m1EnterVisible) {
          await m1Winner.page.getByTestId('tournament-enter-match-btn').click();
          await waitForVersusQuestion(m1Winner.page, 30000).catch(() => {});
          const h = await m1Winner.page.evaluate(() => document.body.innerText || '');
          const mm = /SALA\s+([A-Z0-9]{6,10})/i.exec(h);
          if (mm) finalRoomCode = mm[1];
        }
      }
      if (!finalRoomCode) {
        // Fallback: query the live tournament's Grand Final room via the server's tournament:sync on m1Winner?
        throw new Error('No se recibió tournament:match-assigned para la Final (round 2).');
      }

      // Both finalists enter the real authorized Grand Final room
      const enterFinal = async (p) => {
        const enterBtn = p.page.getByTestId('tournament-enter-match-btn');
        if (await enterBtn.isVisible().catch(() => false)) {
          await enterBtn.click();
          return;
        }
        const joinInput = p.page.getByTestId('online-join-code-input');
        if (!(await joinInput.isVisible().catch(() => false))) {
          await returnToTournamentBracket(p.page, res.code);
        }
        await p.page.getByTestId('online-join-code-input').fill(finalRoomCode);
        await p.page.getByTestId('online-join-submit-btn').click();
      };

      await enterFinal(m1Winner);
      await enterFinal(m2Winner);
      await Promise.all([
        waitForVersusQuestion(m1Winner.page, 30000),
        waitForVersusQuestion(m2Winner.page, 30000),
      ]);

      await hostPage.getByTestId('tournament-bracket-panel').scrollIntoViewIfNeeded().catch(() => {});
      await hostPage.waitForTimeout(600);

      return { ...res, finalLoser: m2Winner, finalWinner: m1Winner };
    },
    async record(hostPage, { capturePoster, prepared }) {
      await hostPage.waitForTimeout(700);
      // Conclude the real Grand Final while the eliminated spectator watches the live bracket
      await surrenderVersusMatch(prepared.finalLoser.page);

      await hostPage.getByTestId('tournament-champion-banner').waitFor({ state: 'visible', timeout: 25000 });
      await hostPage.waitForTimeout(1400);
      await capturePoster();
      await hostPage.waitForTimeout(3400);
    },
  },
};

// Keep submitVersusAnswer imported cleanly if needed later
void submitVersusAnswer;
void findValidAnswersAcrossAllTopics;
