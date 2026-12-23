import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { MotionConfig } from 'motion/react';
import { ModeTutorialOverlay } from '../src/components/ModeTutorialOverlay.tsx';
import { getModeTutorial } from '../src/game/modeTutorials.ts';

describe('Lote 7 — ModeTutorialOverlay video player', () => {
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

  it('renders dialog, progress 1/N, ordered MP4/WebM sources, poster, Omitir and Siguiente buttons', () => {
    const tutorial = getModeTutorial('tournament');
    const step0 = tutorial.steps[0];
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
    expect(html).toContain('data-testid="mode-tutorial-video"');
    expect(html).toContain(`poster="${step0.media.posterSrc}"`);
    expect(html).toContain(`src="${step0.media.mp4Src}"`);
    expect(html).toContain('type="video/mp4"');
    expect(html).toContain(`src="${step0.media.webmSrc}"`);
    expect(html).toContain('type="video/webm"');
    expect(html).toContain('preload="metadata"');
    expect(html).toContain('autoPlay=""');
    expect(html).toContain('playsInline=""');
    expect(html).toContain(`1/${tutorial.steps.length}`);
    expect(html).toContain(step0.title);
    expect(html).toContain('Omitir');
    expect(html).toContain('Siguiente');

    // MP4 must appear BEFORE WebM as primary source
    expect(html.indexOf(step0.media.mp4Src)).toBeLessThan(html.indexOf(step0.media.webmSrc));
  });

  it('does not touch localStorage or depend on AvatarSprite, and handles reduced motion & fallbacks', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ModeTutorialOverlay.tsx'),
      'utf8'
    );
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(codeOnly.includes('localStorage')).toBe(false);
    expect(codeOnly.includes('AvatarSprite')).toBe(false);
    expect(codeOnly.includes('useReducedMotion')).toBe(true);
    expect(codeOnly.includes('AnimatePresence')).toBe(true);
    expect(codeOnly.includes('handleVideoError')).toBe(true);
    expect(codeOnly.includes('Reproducir')).toBe(true);
    expect(codeOnly.includes('Repetir')).toBe(true);
  });
});
