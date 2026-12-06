import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function readProjectFile(relPath: string): string {
  return readFileSync(resolve(process.cwd(), relPath), 'utf8');
}

describe('Lote 3C · P0 Modal focus management & dialog accessibility', () => {
  it('implements focus trap, inert background blocking, Escape close, and focus restoration in useDialogFocusTrap', () => {
    const hookSrc = readProjectFile('src/hooks/useDialogFocusTrap.ts');
    expect(hookSrc).toContain('activeDialogStack');
    expect(hookSrc).toContain("child.setAttribute('inert', '')");
    expect(hookSrc).toContain("child.setAttribute('aria-hidden', 'true')");
    expect(hookSrc).toContain("el.removeAttribute('inert')");
    expect(hookSrc).toContain("e.key === 'Escape'");
    expect(hookSrc).toContain("e.key !== 'Tab'");
    expect(hookSrc).toContain('previouslyFocused.focus(');
    expect(hookSrc).toContain("document.addEventListener('focusin'");
  });

  it('wires useDialogFocusTrap and proper dialog semantics in ModalShell and all 3 pause modals', () => {
    const modalTargets = [
      'src/components/Modals.tsx',
      'src/components/GamePlayScreen.tsx',
      'src/components/VersusPlayScreen.tsx',
      'src/components/SurvivalPlayScreen.tsx',
    ];

    for (const relPath of modalTargets) {
      const src = readProjectFile(relPath);
      expect(src, `${relPath} must use useDialogFocusTrap`).toContain(
        'useDialogFocusTrap('
      );
      expect(src, `${relPath} must expose role="dialog"`).toContain(
        'role="dialog"'
      );
      expect(src, `${relPath} must expose aria-modal="true"`).toContain(
        'aria-modal="true"'
      );
      expect(src, `${relPath} must expose aria-labelledby`).toContain(
        'aria-labelledby='
      );
    }

    // Gameplay Escape handlers must not double-toggle pause when already paused
    for (const playPath of [
      'src/components/GamePlayScreen.tsx',
      'src/components/VersusPlayScreen.tsx',
      'src/components/SurvivalPlayScreen.tsx',
    ]) {
      const src = readProjectFile(playPath);
      expect(src, `${playPath} must guard Escape with !isPaused`).toMatch(
        /event\.key === 'Escape'\s*&&\s*!isPaused/
      );
    }
  });
});

describe('Lote 3C · P1 Focus visible, TopicIntroCover, ARIA states, reduced motion & selective announcements', () => {
  it('provides visible :focus-visible rings for inputs, textareas, tabindex elements, and >=28px slider hit-area', () => {
    const css = readProjectFile('src/index.css');
    expect(css).toContain('input:focus-visible');
    expect(css).toContain('textarea:focus-visible');
    expect(css).toContain('[tabindex]:not([tabindex="-1"]):focus-visible');
    expect(css).toContain('.rpg-input:focus-visible');
    expect(css).toContain('.rpg-range');
    expect(css).toContain('min-height: 28px');

    const modals = readProjectFile('src/components/Modals.tsx');
    expect(modals).toContain('rpg-range');
  });

  it('eliminates per-second assertive live announcements in TopicIntroCover while keeping visual countdown', () => {
    const intro = readProjectFile('src/components/TopicIntroCover.tsx');
    expect(intro).not.toContain('aria-live="assertive"');
    expect(intro).toContain('role="status"');
    expect(intro).toContain('aria-live="polite"');
    expect(intro).toContain('aria-hidden="true"');
  });

  it('implements tablist/tab/tabpanel + arrow key navigation and aria-pressed on toggle groups', () => {
    for (const tabFile of [
      'src/components/TopicSelector.tsx',
      'src/components/TopicRouletteScreen.tsx',
      'src/components/Modals.tsx',
    ]) {
      const src = readProjectFile(tabFile);
      expect(src, `${tabFile} must expose role="tablist"`).toContain(
        'role="tablist"'
      );
      expect(src, `${tabFile} must expose role="tab"`).toContain('role="tab"');
      expect(src, `${tabFile} must expose aria-selected`).toContain(
        'aria-selected='
      );
      expect(src, `${tabFile} must expose aria-controls`).toContain(
        'aria-controls='
      );
      expect(src, `${tabFile} must expose role="tabpanel"`).toContain(
        'role="tabpanel"'
      );
      expect(src, `${tabFile} must support ArrowRight`).toContain('ArrowRight');
      expect(src, `${tabFile} must support ArrowLeft`).toContain('ArrowLeft');
    }

    const modals = readProjectFile('src/components/Modals.tsx');
    expect(modals).toContain('aria-pressed={');

    const online = readProjectFile('src/components/OnlineRoomScreen.tsx');
    expect(online).toContain('aria-pressed={createMode ===');
    expect(online).toContain('aria-pressed={roomState.mode ===');
    expect(online).toContain('aria-pressed={roomState.topicMode ===');
    expect(online).toContain('aria-pressed={roomState.initialLives ===');
    expect(online).toContain('aria-pressed={roomState.poolFilter ===');
  });

  it('honors prefers-reduced-motion across CSS and all 3 roulette experiences', () => {
    const css = readProjectFile('src/index.css');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('.animate-pulse');
    expect(css).toContain('.animate-spin');

    for (const rouletteFile of [
      'src/components/TopicRouletteScreen.tsx',
      'src/components/SurvivalRouletteStage.tsx',
      'src/components/OnlineRoomScreen.tsx',
    ]) {
      const src = readProjectFile(rouletteFile);
      expect(
        src,
        `${rouletteFile} must check prefers-reduced-motion: reduce`
      ).toContain('(prefers-reduced-motion: reduce)');
    }

    for (const wheelFile of [
      'src/components/TopicRouletteScreen.tsx',
      'src/components/SurvivalRouletteStage.tsx',
    ]) {
      const src = readProjectFile(wheelFile);
      expect(
        src,
        `${wheelFile} must not instant-snap on reduced motion`
      ).not.toContain('if (reducedMotion)');
      expect(
        src,
        `${wheelFile} must run a calmer reduced-motion spin`
      ).toContain('reducedMotion ? 1 : 5');
    }

    const onlineSrc = readProjectFile('src/components/OnlineRoomScreen.tsx');
    expect(
      onlineSrc,
      'src/components/OnlineRoomScreen.tsx must not instant-snap on reduced motion'
    ).not.toContain('if (prefersReducedMotion)');
  });

  it('wires aria-invalid and aria-describedby on all 4 answer inputs and keeps timer aria-live="off"', () => {
    const countdown = readProjectFile('src/components/CountdownDisplay.tsx');
    expect(countdown).toContain('role="timer"');
    expect(countdown).toContain('aria-live="off"');

    const gameplayScreens: Array<[string, string]> = [
      ['src/components/GamePlayScreen.tsx', 'gameplay-feedback-banner'],
      ['src/components/VersusPlayScreen.tsx', 'versus-feedback-banner'],
      ['src/components/SurvivalPlayScreen.tsx', 'survival-feedback-banner'],
      ['src/components/OnlineRoomScreen.tsx', 'online-feedback-banner'],
    ];

    for (const [relPath, bannerId] of gameplayScreens) {
      const src = readProjectFile(relPath);
      expect(src, `${relPath} must set aria-invalid`).toContain('aria-invalid=');
      expect(
        src,
        `${relPath} must link aria-describedby="${bannerId}"`
      ).toContain(`aria-describedby="${bannerId}"`);
      expect(src, `${relPath} must declare id="${bannerId}"`).toContain(
        `id="${bannerId}"`
      );
    }
  });
});

describe('Lote 3C · P2 Landmarks, heading hierarchy, 200% scalability & visual accessibility', () => {
  it('enforces clean HTML landmarks and heading hierarchy across screens', () => {
    const title = readProjectFile('src/components/TitleScreen.tsx');
    expect(title).toContain('<header');
    expect(title).toContain('<main');
    expect(title).toContain('<footer');

    for (const screen of [
      'src/components/ModeSelector.tsx',
      'src/components/TopicSelector.tsx',
      'src/components/TopicRouletteScreen.tsx',
      'src/components/VersusSetupScreen.tsx',
      'src/components/SurvivalSetupScreen.tsx',
      'src/components/GamePlayScreen.tsx',
      'src/components/VersusPlayScreen.tsx',
      'src/components/SurvivalPlayScreen.tsx',
    ]) {
      const src = readProjectFile(screen);
      expect(src, `${screen} must expose a <header> landmark`).toContain(
        '<header'
      );
    }

    const topicSelector = readProjectFile('src/components/TopicSelector.tsx');
    expect(topicSelector).toContain('<h2 className="sr-only">');

    const survivalRoulette = readProjectFile(
      'src/components/SurvivalRouletteStage.tsx'
    );
    expect(survivalRoulette).toContain('<h1');

    const tower = readProjectFile('src/components/TowerVisual.tsx');
    expect(tower).toContain('role="region"');
    expect(tower).toContain('role="list"');
    expect(tower).toContain('role="listitem"');
  });

  it('enlarges clear-search control, marks roulette canvases aria-hidden, and labels visual lives/speed icons', () => {
    const topicSelector = readProjectFile('src/components/TopicSelector.tsx');
    expect(topicSelector).toContain('h-9 w-9');

    for (const canvasFile of [
      'src/components/TopicRouletteScreen.tsx',
      'src/components/SurvivalRouletteStage.tsx',
    ]) {
      const src = readProjectFile(canvasFile);
      expect(src, `${canvasFile} must hide decorative canvas from AT`).toContain(
        'aria-hidden="true"'
      );
    }

    const survivalResults = readProjectFile(
      'src/components/SurvivalResultsScreen.tsx'
    );
    expect(survivalResults).toContain('vidas restantes');
    expect(survivalResults).toContain('Respuesta más rápida:');
  });

  it('keeps excluded P3 items out of scope (no skip link, no setup radiogroup arrows)', () => {
    const appSrc = readProjectFile('src/App.tsx');
    expect(appSrc.toLowerCase()).not.toContain('saltar al contenido');
    expect(appSrc.toLowerCase()).not.toContain('skip-link');

    const versusSetup = readProjectFile('src/components/VersusSetupScreen.tsx');
    expect(versusSetup).not.toContain('ArrowRight');

    const survivalSetup = readProjectFile(
      'src/components/SurvivalSetupScreen.tsx'
    );
    expect(survivalSetup).not.toContain('ArrowRight');
  });
});
