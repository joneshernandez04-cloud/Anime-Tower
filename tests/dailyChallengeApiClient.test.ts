import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchDailyChallengeRanking,
  fetchDailyChallengeToday,
  startDailyChallengeAttempt,
} from '../src/services/dailyChallengeApi.ts';

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Lote 10 — Cliente API dual de Reto Diario', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('conserva compatibilidad con llamadas sin mode (Experto por defecto en servidor)', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ challenge: { mode: 'expert' } }))
      .mockResolvedValueOnce(mockJsonResponse({ attempt: { mode: 'expert' } }))
      .mockResolvedValueOnce(mockJsonResponse({ entries: [], totalParticipants: 0 }));

    await fetchDailyChallengeToday();
    await startDailyChallengeAttempt();
    await fetchDailyChallengeRanking('2026-12-26');

    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/api/daily-challenge/today');
    expect(fetchSpy.mock.calls[1]?.[0]).toBe('/api/daily-challenge/start');
    expect(fetchSpy.mock.calls[1]?.[1]?.body).toBe('{}');
    expect(fetchSpy.mock.calls[2]?.[0]).toBe('/api/daily-challenge/ranking?date=2026-12-26');
  });

  it('envía mode explícito classic y expert en today, start y ranking', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse({ challenge: { mode: 'classic' } }))
      .mockResolvedValueOnce(mockJsonResponse({ challenge: { mode: 'expert' } }))
      .mockResolvedValueOnce(mockJsonResponse({ attempt: { mode: 'classic' } }))
      .mockResolvedValueOnce(mockJsonResponse({ entries: [], totalParticipants: 0 }))
      .mockResolvedValueOnce(mockJsonResponse({ entries: [], totalParticipants: 0 }));

    await fetchDailyChallengeToday('classic');
    await fetchDailyChallengeToday('expert');
    await startDailyChallengeAttempt('classic');
    await fetchDailyChallengeRanking('2026-12-26', 'classic');
    await fetchDailyChallengeRanking(undefined, 'expert');

    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/api/daily-challenge/today?mode=classic');
    expect(fetchSpy.mock.calls[1]?.[0]).toBe('/api/daily-challenge/today?mode=expert');
    expect(fetchSpy.mock.calls[2]?.[0]).toBe('/api/daily-challenge/start');
    expect(fetchSpy.mock.calls[2]?.[1]?.body).toBe(JSON.stringify({ mode: 'classic' }));
    expect(fetchSpy.mock.calls[3]?.[0]).toBe(
      '/api/daily-challenge/ranking?date=2026-12-26&mode=classic'
    );
    expect(fetchSpy.mock.calls[4]?.[0]).toBe('/api/daily-challenge/ranking?mode=expert');
  });
});
