import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MotionConfig } from 'motion/react';
import { ModeTutorialOverlay } from '../src/components/ModeTutorialOverlay.tsx';
import { getModeTutorial } from '../src/game/modeTutorials.ts';

describe('Lote 3 — ModeTutorialOverlay', () => {
  it('renders nothing when closed', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'user' },
        React.createElement(ModeTutorialOverlay, {
          open: false,
          tutorial: getModeTutorial('classic'),
          onComplete: vi.fn(),
          onSkip: vi.fn(),
        })
      )
    );
    expect(html).toBe('');
  });

  it('renders dialog, progress 1/N, AvatarSprite, Omitir and Siguiente buttons when open', () => {
    const tutorial = getModeTutorial('tournament');
    const html = renderToStaticMarkup(
      React.createElement(
        MotionConfig,
        { reducedMotion: 'user' },
        React.createElement(ModeTutorialOverlay, {
          open: true,
          tutorial,
          onComplete: vi.fn(),
          onSkip: vi.fn(),
        })
      )
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('data-testid="mode-tutorial-overlay"');
    expect(html).toContain(`1/${tutorial.steps.length}`);
    expect(html).toContain(tutorial.steps[0].title);
    expect(html).toContain('Omitir');
    expect(html).toContain('Siguiente');
  });

  it('does not write directly to localStorage inside ModeTutorialOverlay', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ModeTutorialOverlay.tsx'),
      'utf8'
    );
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(codeOnly.includes('localStorage')).toBe(false);
    expect(codeOnly.includes('useReducedMotion')).toBe(true);
    expect(codeOnly.includes('AvatarSprite')).toBe(true);
    expect(codeOnly.includes('AnimatePresence')).toBe(true);
  });
});
