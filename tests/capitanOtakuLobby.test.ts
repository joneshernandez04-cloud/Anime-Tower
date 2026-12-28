import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SCREEN_PATH = path.resolve(
  process.cwd(),
  'src/components/OnlineRoomScreen.tsx'
);

describe('Lote 7 — Integración de Capitán Otaku en el lobby OnlineRoomScreen', () => {
  const source = fs.readFileSync(SCREEN_PATH, 'utf8');

  it('incluye el selector Capitán Otaku en creación de sala y en el lobby existente', () => {
    expect(source).toContain('data-testid="online-mode-capitan-otaku-btn"');
    expect(source).toContain('data-testid="online-lobby-mode-capitan-otaku-btn"');
    expect(source).toContain("setCreateMode('capitan-otaku')");
    expect(source).toContain("updateSettings({ mode: 'capitan-otaku' })");
    expect(source).toContain("CAPITÁN OTAKU");
  });

  it('oculta selectores de dificultad y franquicia cuando la modalidad es capitan-otaku y expone formato/tiempo configurables', () => {
    expect(source).toContain('data-testid="online-lobby-capitan-otaku-info"');
    expect(source).toContain('online-create-captain-turn-${seconds}-btn');
    expect(source).toContain('online-lobby-captain-turn-${seconds}-btn');
    expect(source).toContain('TIEMPO POR TURNO');
    // No ofrece Cómo jugar con video inexistente para capitan-otaku
    expect(source).toContain("createMode !== 'capitan-otaku'");
  });

  it('mantiene intactas las modalidades existentes (versus, survival, tower-rush)', () => {
    expect(source).toContain('data-testid="online-mode-versus-btn"');
    expect(source).toContain('data-testid="online-mode-survival-btn"');
    expect(source).toContain('data-testid="online-mode-tower-rush-btn"');
    expect(source).toContain('data-testid="online-lobby-tower-floors-selector"');
  });
});
