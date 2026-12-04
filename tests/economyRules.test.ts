import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AVATAR_ID,
  getAvatarById,
  PILOT_AVATAR_ID,
} from '../src/game/avatarCatalog.ts';
import {
  buildAvatarEconomyView,
  calculateMatchReward,
  ECONOMY_ANTI_ABUSE_LIMITS,
  ECONOMY_CURRENCY_NAME,
  ECONOMY_REWARD_CONFIG,
  evaluateAvatarPurchase,
  getDefaultUnlockedAvatarIds,
  getTheoreticalScoreBounds,
  GUEST_ECONOMY_LIMITATIONS_NOTICE,
  resolveSafeActiveAvatarId,
  validateMatchForReward,
  type EconomyMatchInput,
} from '../src/game/economyRules.ts';
import {
  createGuestMatchKey,
  GUEST_ECONOMY_STORAGE_KEY,
  inspectAndLoadGuestEconomyState,
  loadGuestEconomyState,
  purchaseGuestAvatar,
  recordGuestMatchReward,
  resetGuestEconomyState,
  selectGuestActiveAvatar,
} from '../src/game/guestEconomyStorage.ts';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function makeClassicMatch(
  overrides: Partial<EconomyMatchInput> = {}
): EconomyMatchInput {
  return {
    matchKey: 'classic_match_0001',
    mode: 'classic',
    topicId: 'one-piece',
    score: 2050,
    correctCount: 7,
    failedCount: 0,
    maxLevelReached: 7,
    bestStreak: 7,
    completedTower: true,
    playedAt: '2026-12-03T12:00:00.000Z',
    ...overrides,
  };
}

function makeInfiniteMatch(
  overrides: Partial<EconomyMatchInput> = {}
): EconomyMatchInput {
  const correctCount = overrides.correctCount ?? 8;
  const bounds = getTheoreticalScoreBounds('infinite', correctCount);
  return {
    matchKey: 'infinite_match_0001',
    mode: 'infinite',
    topicId: 'naruto',
    score: overrides.score ?? bounds.minScore + correctCount * 20,
    correctCount,
    failedCount: overrides.failedCount ?? 1,
    maxLevelReached: overrides.maxLevelReached ?? correctCount,
    bestStreak: overrides.bestStreak ?? correctCount,
    completedTower: overrides.completedTower ?? false,
    playedAt: '2026-12-03T12:00:00.000Z',
    ...overrides,
  };
}

describe('Etapa 5 · Fase 3 · Lote 1 — Motor de reglas económicas (economyRules)', () => {
  it('calcula recompensas deterministas exactas en Torre Clásica (0 aciertos, parcial, cima y primera conquista)', () => {
    // 0 aciertos -> 0 Fragmentos (no premia abandonos/fallos en piso 1)
    const zeroMatch = calculateMatchReward(
      makeClassicMatch({
        matchKey: 'classic_zero_0001',
        score: 0,
        correctCount: 0,
        failedCount: 1,
        maxLevelReached: 0,
        bestStreak: 0,
        completedTower: false,
      }),
      {
        previousInfiniteBestFloor: 0,
        hasPreviouslyClearedTopic: false,
        trustLevel: 'guest_local',
      }
    );
    expect(zeroMatch.eligible).toBe(false);
    expect(zeroMatch.grantedFragments).toBe(0);
    expect(zeroMatch.nonGrantReason).toBe('ZERO_CORRECT_ANSWERS');

    // Derrota parcial en piso 4 (3 aciertos): +10 base + 3*5 = 25
    const partial = calculateMatchReward(
      makeClassicMatch({
        matchKey: 'classic_part_0001',
        score: 510,
        correctCount: 3,
        failedCount: 1,
        maxLevelReached: 3,
        bestStreak: 3,
        completedTower: false,
      }),
      {
        previousInfiniteBestFloor: 0,
        hasPreviouslyClearedTopic: false,
        trustLevel: 'guest_local',
      }
    );
    expect(partial.eligible).toBe(true);
    expect(partial.grantedFragments).toBe(25);
    expect(partial.isFirstTopicClear).toBe(false);
    expect(partial.breakdown).toEqual([
      { code: 'match_completion', label: 'Partida finalizada', amount: 10 },
      { code: 'classic_floors', label: '3 pisos superados', amount: 15 },
    ]);

    // Primera conquista de temática (7/7): +10 + 35 + 30 + 25 = 100
    const firstConquest = calculateMatchReward(makeClassicMatch(), {
      previousInfiniteBestFloor: 0,
      hasPreviouslyClearedTopic: false,
      trustLevel: 'unverified_client',
    });
    expect(firstConquest.eligible).toBe(true);
    expect(firstConquest.grantedFragments).toBe(100);
    expect(firstConquest.isFirstTopicClear).toBe(true);
    expect(firstConquest.trustLevel).toBe('unverified_client');
    expect(firstConquest.breakdown.map((b) => b.amount)).toEqual([10, 35, 30, 25]);

    // Conquista repetida de la misma temática (7/7): +10 + 35 + 30 = 75
    const repeatConquest = calculateMatchReward(makeClassicMatch(), {
      previousInfiniteBestFloor: 0,
      hasPreviouslyClearedTopic: true,
      trustLevel: 'unverified_client',
    });
    expect(repeatConquest.eligible).toBe(true);
    expect(repeatConquest.grantedFragments).toBe(75);
    expect(repeatConquest.isFirstTopicClear).toBe(false);
  });

  it('calcula recompensas exactas en Modo Infinito incluyendo topes de pisos (80) y de bono de récord (75)', () => {
    // Sub-umbral de récord (< piso 3): sin bono de récord -> +10 + 2*4 = 18
    const earlyRun = calculateMatchReward(
      makeInfiniteMatch({ matchKey: 'inf_early_0001', correctCount: 2 }),
      {
        previousInfiniteBestFloor: 0,
        hasPreviouslyClearedTopic: false,
        trustLevel: 'guest_local',
      }
    );
    expect(earlyRun.eligible).toBe(true);
    expect(earlyRun.grantedFragments).toBe(18);
    expect(earlyRun.isNewInfiniteRecord).toBe(false);

    // Nuevo récord piso 8 sobre récord previo 5: +10 + 8*4 (32) + 25 + 3*5 (15) = 82
    const newRecord = calculateMatchReward(
      makeInfiniteMatch({ matchKey: 'inf_record_0001', correctCount: 8 }),
      {
        previousInfiniteBestFloor: 5,
        hasPreviouslyClearedTopic: false,
        trustLevel: 'guest_local',
      }
    );
    expect(newRecord.eligible).toBe(true);
    expect(newRecord.grantedFragments).toBe(82);
    expect(newRecord.isNewInfiniteRecord).toBe(true);
    expect(newRecord.breakdown.map((b) => b.amount)).toEqual([10, 32, 40]);

    // Empate de récord (piso 8 con récord previo 8): NO otorga bono de récord -> 10 + 32 = 42
    const tiedRecord = calculateMatchReward(
      makeInfiniteMatch({ matchKey: 'inf_tied_0001', correctCount: 8 }),
      {
        previousInfiniteBestFloor: 8,
        hasPreviouslyClearedTopic: false,
        trustLevel: 'guest_local',
      }
    );
    expect(tiedRecord.eligible).toBe(true);
    expect(tiedRecord.grantedFragments).toBe(42);
    expect(tiedRecord.isNewInfiniteRecord).toBe(false);

    // Partida larga (piso 25 con récord previo 5):
    // base 10 + pisos min(80, 100)=80 + récord min(75, 25 + 20*5)=75 => 165
    const deepRun = calculateMatchReward(
      makeInfiniteMatch({ matchKey: 'inf_deep_0001', correctCount: 25 }),
      {
        previousInfiniteBestFloor: 5,
        hasPreviouslyClearedTopic: false,
        trustLevel: 'guest_local',
      }
    );
    expect(deepRun.eligible).toBe(true);
    expect(deepRun.grantedFragments).toBe(
      ECONOMY_REWARD_CONFIG.infiniteCompletionBase +
        ECONOMY_REWARD_CONFIG.infinitePerFloorMax +
        ECONOMY_REWARD_CONFIG.infiniteRecordTotalMax
    );
    expect(deepRun.grantedFragments).toBe(165);
  });

  it('rechaza modos fuera de alcance (Versus, Survival) y payloads incoherentes o manipulados', () => {
    const versusRes = validateMatchForReward(
      makeClassicMatch({ mode: 'versus', matchKey: 'versus_run_0001' })
    );
    expect(versusRes.ok).toBe(false);
    if (!versusRes.ok) {
      expect(versusRes.reason).toBe('MODE_NOT_ELIGIBLE');
    }

    const survivalRes = validateMatchForReward(
      makeClassicMatch({ mode: 'survival', matchKey: 'survival_run_0001' })
    );
    expect(survivalRes.ok).toBe(false);
    if (!survivalRes.ok) {
      expect(survivalRes.reason).toBe('MODE_NOT_ELIGIBLE');
    }

    // Score imposible en Clásica (máximo matemático de 7 pisos = 2320)
    const inflatedScore = validateMatchForReward(
      makeClassicMatch({ score: 99999 })
    );
    expect(inflatedScore.ok).toBe(false);

    // completedTower=true con solo 4 aciertos
    const fakeConquest = validateMatchForReward(
      makeClassicMatch({
        correctCount: 4,
        failedCount: 1,
        maxLevelReached: 4,
        bestStreak: 4,
        score: 800,
        completedTower: true,
      })
    );
    expect(fakeConquest.ok).toBe(false);

    // Temática inexistente
    const badTopic = validateMatchForReward(
      makeClassicMatch({ topicId: 'fake-topic-999' })
    );
    expect(badTopic.ok).toBe(false);

    // bestStreak > correctCount
    const badStreak = validateMatchForReward(
      makeClassicMatch({ bestStreak: 8 })
    );
    expect(badStreak.ok).toBe(false);

    // Infinito con completedTower = true o maxLevelReached != correctCount
    const badInfinite = validateMatchForReward(
      makeInfiniteMatch({ completedTower: true })
    );
    expect(badInfinite.ok).toBe(false);

    const mismatchedInfinite = validateMatchForReward(
      makeInfiniteMatch({ correctCount: 5, maxLevelReached: 10 })
    );
    expect(mismatchedInfinite.ok).toBe(false);
  });

  it('aplica topes anti-abuso horario (12 partidas/h) y diario (600 Fragmentos/día con recorte parcial)', () => {
    // Tope horario alcanzado
    const hourlyCapped = calculateMatchReward(makeClassicMatch(), {
      previousInfiniteBestFloor: 0,
      hasPreviouslyClearedTopic: true,
      quota: {
        rewardedMatchesLastHour:
          ECONOMY_ANTI_ABUSE_LIMITS.maxRewardedMatchesPerHour,
        fragmentsEarnedToday: 200,
      },
      trustLevel: 'unverified_client',
    });
    expect(hourlyCapped.eligible).toBe(false);
    expect(hourlyCapped.grantedFragments).toBe(0);
    expect(hourlyCapped.nonGrantReason).toBe('HOURLY_MATCH_CAP_REACHED');

    // Recorte parcial por techo diario: 570 + 75 -> concede exactamente 30 (hasta 600)
    const partialDaily = calculateMatchReward(makeClassicMatch(), {
      previousInfiniteBestFloor: 0,
      hasPreviouslyClearedTopic: true,
      quota: {
        rewardedMatchesLastHour: 3,
        fragmentsEarnedToday: 570,
      },
      trustLevel: 'unverified_client',
    });
    expect(partialDaily.eligible).toBe(true);
    expect(partialDaily.rawFragments).toBe(75);
    expect(partialDaily.grantedFragments).toBe(30);
    expect(partialDaily.cappedByDailyLimit).toBe(true);

    // Techo diario ya agotado (600/600)
    const fullDaily = calculateMatchReward(makeClassicMatch(), {
      previousInfiniteBestFloor: 0,
      hasPreviouslyClearedTopic: true,
      quota: {
        rewardedMatchesLastHour: 3,
        fragmentsEarnedToday: ECONOMY_ANTI_ABUSE_LIMITS.maxDailySoloFragments,
      },
      trustLevel: 'unverified_client',
    });
    expect(fullDaily.eligible).toBe(false);
    expect(fullDaily.grantedFragments).toBe(0);
    expect(fullDaily.nonGrantReason).toBe('DAILY_FRAGMENT_CAP_REACHED');
  });

  it('aplica reglas del catálogo: classic_climber gratis, luffy_strawhat bloqueado por 300 Fragmentos y demo siempre disponible', () => {
    const defaults = getDefaultUnlockedAvatarIds();
    expect(defaults).toEqual([DEFAULT_AVATAR_ID]);
    expect(defaults).not.toContain(PILOT_AVATAR_ID);

    const luffy = getAvatarById(PILOT_AVATAR_ID);
    expect(luffy.price).toBe(300);

    const lockedView = buildAvatarEconomyView({
      avatar: luffy,
      balance: 120,
      unlockedAvatarIds: defaults,
      activeAvatarId: DEFAULT_AVATAR_ID,
    });
    expect(lockedView.status).toBe('locked');
    expect(lockedView.unlocked).toBe(false);
    expect(lockedView.canPreviewDemo).toBe(true);
    expect(lockedView.canPurchase).toBe(false);
    expect(lockedView.missingFragments).toBe(180);

    // Saldo insuficiente rechazado
    const failBuy = evaluateAvatarPurchase({
      avatarId: PILOT_AVATAR_ID,
      currentBalance: 299,
      unlockedAvatarIds: defaults,
    });
    expect(failBuy.ok).toBe(false);
    if (!failBuy.ok) {
      expect(failBuy.code).toBe('INSUFFICIENT_FUNDS');
      expect(failBuy.missingFragments).toBe(1);
    }

    // Saldo exacto permitido sin saldo negativo
    const okBuy = evaluateAvatarPurchase({
      avatarId: PILOT_AVATAR_ID,
      currentBalance: 300,
      unlockedAvatarIds: defaults,
    });
    expect(okBuy.ok).toBe(true);
    if (okBuy.ok) {
      expect(okBuy.price).toBe(300);
      expect(okBuy.balanceAfter).toBe(0);
    }

    // Compra duplicada o de avatar gratuito rechazada
    const dupClassic = evaluateAvatarPurchase({
      avatarId: DEFAULT_AVATAR_ID,
      currentBalance: 500,
      unlockedAvatarIds: defaults,
    });
    expect(dupClassic.ok).toBe(false);
    if (!dupClassic.ok) expect(dupClassic.code).toBe('ALREADY_OWNED');

    // Fallback seguro si un avatar no está desbloqueado
    expect(resolveSafeActiveAvatarId(PILOT_AVATAR_ID, defaults)).toBe(
      DEFAULT_AVATAR_ID
    );
    expect(
      resolveSafeActiveAvatarId(PILOT_AVATAR_ID, [...defaults, PILOT_AVATAR_ID])
    ).toBe(PILOT_AVATAR_ID);
    expect(ECONOMY_CURRENCY_NAME).toBe('Fragmentos de Torre');
  });
});

describe('Etapa 5 · Fase 3 · Lote 1 — Persistencia local de invitados (guestEconomyStorage)', () => {
  it('deduplica partidas, acumula saldo en navegador, evita compras duplicadas/negativas y guarda historial', () => {
    const storage = createMemoryStorage();
    const t0 = Date.parse('2026-12-03T10:00:00.000Z');

    // Estado inicial limpio: saldo 0, Luffy bloqueado, Escalador Clásico equipado
    const initial = inspectAndLoadGuestEconomyState(storage, t0);
    expect(initial.recoveredFromCorruption).toBe(false);
    expect(initial.notice).toBe(GUEST_ECONOMY_LIMITATIONS_NOTICE);
    expect(initial.state.balance).toBe(0);
    expect(initial.state.unlockedAvatarIds).toEqual([DEFAULT_AVATAR_ID]);
    expect(initial.state.activeAvatarId).toBe(DEFAULT_AVATAR_ID);

    // No permite equipar a Luffy bloqueado
    const lockedEquip = selectGuestActiveAvatar(PILOT_AVATAR_ID, {
      storage,
      nowMs: t0,
    });
    expect(lockedEquip.ok).toBe(false);
    if (!lockedEquip.ok) expect(lockedEquip.code).toBe('AVATAR_NOT_OWNED');

    // 1) Primera conquista en One Piece: +100 Fragmentos
    const r1 = recordGuestMatchReward(
      makeClassicMatch({ matchKey: 'guest_op_0001', topicId: 'one-piece' }),
      { storage, nowMs: t0 + 1000 }
    );
    expect(r1.duplicate).toBe(false);
    expect(r1.grantedFragments).toBe(100);
    expect(r1.state.balance).toBe(100);
    expect(r1.transaction?.delta).toBe(100);
    expect(r1.transaction?.trustLevel).toBe('guest_local');

    // Reintento duplicado del mismo matchKey -> 0 Fragmentos, saldo intacto
    const r1Dup = recordGuestMatchReward(
      makeClassicMatch({ matchKey: 'guest_op_0001', topicId: 'one-piece' }),
      { storage, nowMs: t0 + 2000 }
    );
    expect(r1Dup.duplicate).toBe(true);
    expect(r1Dup.grantedFragments).toBe(0);
    expect(r1Dup.nonGrantReason).toBe('DUPLICATE_MATCH');
    expect(r1Dup.state.balance).toBe(100);
    expect(r1Dup.state.transactions).toHaveLength(1);

    // 2) Segunda conquista en Naruto (primera vez en Naruto): +100 -> saldo 200
    const r2 = recordGuestMatchReward(
      makeClassicMatch({ matchKey: 'guest_nar_0002', topicId: 'naruto' }),
      { storage, nowMs: t0 + 3000 }
    );
    expect(r2.grantedFragments).toBe(100);
    expect(r2.state.balance).toBe(200);

    // 3) Tercera conquista en Bleach (primera vez en Bleach): +100 -> saldo 300
    const r3 = recordGuestMatchReward(
      makeClassicMatch({ matchKey: 'guest_ble_0003', topicId: 'bleach' }),
      { storage, nowMs: t0 + 4000 }
    );
    expect(r3.grantedFragments).toBe(100);
    expect(r3.state.balance).toBe(300);

    // 4) Compra de Monkey D. Luffy por 300 Fragmentos -> saldo exacto 0
    const buyOk = purchaseGuestAvatar(PILOT_AVATAR_ID, {
      storage,
      nowMs: t0 + 5000,
    });
    expect(buyOk.ok).toBe(true);
    if (buyOk.ok) {
      expect(buyOk.pricePaid).toBe(300);
      expect(buyOk.balanceAfter).toBe(0);
      expect(buyOk.transaction.delta).toBe(-300);
      expect(buyOk.transaction.kind).toBe('avatar_purchase');
      expect(buyOk.state.unlockedAvatarIds).toContain(PILOT_AVATAR_ID);
      expect(buyOk.state.lifetimeSpent).toBe(300);
      expect(buyOk.state.transactions).toHaveLength(4);
      expect(buyOk.state.transactions[0].kind).toBe('avatar_purchase');
    }

    // 5) Compra duplicada de Luffy rechazada (sin saldo negativo ni doble cargo)
    const buyDup = purchaseGuestAvatar(PILOT_AVATAR_ID, {
      storage,
      nowMs: t0 + 6000,
    });
    expect(buyDup.ok).toBe(false);
    if (!buyDup.ok) {
      expect(buyDup.duplicate).toBe(true);
      expect(buyDup.code).toBe('ALREADY_OWNED');
      expect(buyDup.state.balance).toBe(0);
    }

    // 6) Ahora sí se puede equipar a Luffy y persiste tras recargar
    const equipOk = selectGuestActiveAvatar(PILOT_AVATAR_ID, {
      storage,
      nowMs: t0 + 7000,
    });
    expect(equipOk.ok).toBe(true);
    expect(loadGuestEconomyState(storage, t0 + 8000).activeAvatarId).toBe(
      PILOT_AVATAR_ID
    );
  });

  it('impone cuota horaria de 12 partidas y techo diario de 600 Fragmentos en persistencia local', () => {
    const storage = createMemoryStorage();
    const baseMs = Date.parse('2026-12-03T15:00:00.000Z');

    // 8 conquistas repetidas de naruto: 100 + 7*75 = 625 bruto -> tope diario 600
    let lastBalance = 0;
    let sawDailyClamp = false;
    for (let i = 0; i < 8; i += 1) {
      const res = recordGuestMatchReward(
        makeClassicMatch({
          matchKey: `daily_cap_match_${i.toString().padStart(2, '0')}`,
          topicId: 'naruto',
        }),
        { storage, nowMs: baseMs + i * 1000 }
      );
      lastBalance = res.state.balance;
      if (res.calculation.cappedByDailyLimit) sawDailyClamp = true;
    }
    expect(lastBalance).toBe(ECONOMY_ANTI_ABUSE_LIMITS.maxDailySoloFragments);
    expect(sawDailyClamp).toBe(true);

    // 9.ª partida mismo día -> bloqueada por techo diario
    const blockedDaily = recordGuestMatchReward(
      makeClassicMatch({ matchKey: 'daily_cap_match_09', topicId: 'one-piece' }),
      { storage, nowMs: baseMs + 20_000 }
    );
    expect(blockedDaily.grantedFragments).toBe(0);
    expect(blockedDaily.nonGrantReason).toBe('DAILY_FRAGMENT_CAP_REACHED');
    // No quema la primera conquista de one-piece cuando concedió 0 por tope
    expect(blockedDaily.state.clearedClassicTopicIds).not.toContain('one-piece');

    // Nuevo día UTC: cuota horaria (12 partidas/hora con partidas pequeñas de 15 Fragmentos)
    const nextDayMs = Date.parse('2026-12-04T10:00:00.000Z');
    for (let i = 0; i < 12; i += 1) {
      const res = recordGuestMatchReward(
        makeClassicMatch({
          matchKey: `hourly_cap_match_${i.toString().padStart(2, '0')}`,
          topicId: 'naruto',
          score: 120,
          correctCount: 1,
          failedCount: 1,
          maxLevelReached: 1,
          bestStreak: 1,
          completedTower: false,
        }),
        { storage, nowMs: nextDayMs + i * 1000 }
      );
      expect(res.grantedFragments).toBe(15);
    }

    // 13.ª partida dentro de la misma hora -> bloqueada por cuota horaria
    const blockedHourly = recordGuestMatchReward(
      makeClassicMatch({
        matchKey: 'hourly_cap_match_12',
        topicId: 'naruto',
        score: 120,
        correctCount: 1,
        failedCount: 1,
        maxLevelReached: 1,
        bestStreak: 1,
        completedTower: false,
      }),
      { storage, nowMs: nextDayMs + 20_000 }
    );
    expect(blockedHourly.grantedFragments).toBe(0);
    expect(blockedHourly.nonGrantReason).toBe('HOURLY_MATCH_CAP_REACHED');

    // Al pasar 61 minutos la ventana móvil se libera
    const afterHour = recordGuestMatchReward(
      makeClassicMatch({
        matchKey: 'hourly_cap_match_13',
        topicId: 'naruto',
        score: 120,
        correctCount: 1,
        failedCount: 1,
        maxLevelReached: 1,
        bestStreak: 1,
        completedTower: false,
      }),
      { storage, nowMs: nextDayMs + 61 * 60 * 1000 }
    );
    expect(afterHour.grantedFragments).toBe(15);
  });

  it('se recupera de forma segura ante JSON corrupto, saldo negativo o avatares manipulados en localStorage', () => {
    const storage = createMemoryStorage();
    const nowMs = Date.parse('2026-12-03T18:00:00.000Z');

    // Caso 1: JSON truncado / corrupto
    storage.setItem(GUEST_ECONOMY_STORAGE_KEY, '{corrupt json!!!');
    const rec1 = inspectAndLoadGuestEconomyState(storage, nowMs);
    expect(rec1.recoveredFromCorruption).toBe(true);
    expect(rec1.state.balance).toBe(0);
    expect(rec1.state.unlockedAvatarIds).toEqual([DEFAULT_AVATAR_ID]);
    expect(rec1.state.activeAvatarId).toBe(DEFAULT_AVATAR_ID);

    // Caso 2: saldo negativo, avatar activo bloqueado y entradas inválidas
    storage.setItem(
      GUEST_ECONOMY_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        balance: -999,
        lifetimeEarned: 'not-a-number',
        lifetimeSpent: -50,
        unlockedAvatarIds: ['ghost_avatar_999'],
        activeAvatarId: PILOT_AVATAR_ID,
        clearedClassicTopicIds: ['naruto', 'invalid_topic'],
        infiniteBestFloor: -12,
        rewardedMatchKeys: ['ok_key_1234', 'x'],
        rewardTimestampsMs: ['bad'],
        dailyFragmentsEarned: { dateKey: 'bad-date', amount: -5 },
        transactions: [{ invalid: true }],
      })
    );

    const rec2 = inspectAndLoadGuestEconomyState(storage, nowMs);
    expect(rec2.recoveredFromCorruption).toBe(true);
    expect(rec2.state.balance).toBe(0);
    expect(rec2.state.lifetimeEarned).toBe(0);
    expect(rec2.state.lifetimeSpent).toBe(0);
    expect(rec2.state.unlockedAvatarIds).toEqual([DEFAULT_AVATAR_ID]);
    expect(rec2.state.activeAvatarId).toBe(DEFAULT_AVATAR_ID);
    expect(rec2.state.clearedClassicTopicIds).toEqual(['naruto']);
    expect(rec2.state.infiniteBestFloor).toBe(0);
    expect(rec2.state.rewardedMatchKeys).toEqual(['ok_key_1234']);
    expect(rec2.state.transactions).toEqual([]);

    // Reset limpio y generador de claves válidas
    const reset = resetGuestEconomyState(storage, nowMs);
    expect(reset.balance).toBe(0);
    expect(storage.getItem(GUEST_ECONOMY_STORAGE_KEY)).toBeNull();
    const generatedKey = createGuestMatchKey('classic');
    expect(generatedKey).toMatch(/^classic_[a-zA-Z0-9_-]{8,}$/);
  });
});
