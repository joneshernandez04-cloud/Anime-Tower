import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCENE_BACKDROPS } from '../src/pixel/PixelSceneBackdrop';

const ROOT = path.resolve(import.meta.dirname, '..');

function resolvePublicAsset(webPath: string): string {
  return path.join(ROOT, webPath.replace(/^\/+/, ''));
}

describe('Etapa 4 Lote 3A — Optimización de imágenes, WebP y compatibilidad', () => {
  it('1. Todos los fondos activos disponen de WebP válido y fallback JPEG con reducción >70% por archivo', () => {
    let totalJpgBytes = 0;
    let totalWebpBytes = 0;

    for (const [variant, asset] of Object.entries(SCENE_BACKDROPS)) {
      const webpFile = resolvePublicAsset(asset.webp);
      const jpgFile = resolvePublicAsset(asset.fallback);

      expect(fs.existsSync(webpFile), `${variant} webp must exist`).toBe(true);
      expect(fs.existsSync(jpgFile), `${variant} jpg fallback must exist`).toBe(
        true
      );

      const webpBuf = fs.readFileSync(webpFile);
      const jpgBuf = fs.readFileSync(jpgFile);

      // Verify RIFF....WEBP magic header
      expect(webpBuf.subarray(0, 4).toString('ascii')).toBe('RIFF');
      expect(webpBuf.subarray(8, 12).toString('ascii')).toBe('WEBP');

      // Verify JPEG SOI magic bytes (FF D8 FF)
      expect(jpgBuf[0]).toBe(0xff);
      expect(jpgBuf[1]).toBe(0xd8);
      expect(jpgBuf[2]).toBe(0xff);

      // Every WebP must be dramatically smaller than original JPEG (>70% savings)
      const savingsRatio = 1 - webpBuf.length / jpgBuf.length;
      expect(savingsRatio, `${variant} WebP savings ratio`).toBeGreaterThan(0.7);

      // Intrinsic dimensions must be declared consistently
      expect(asset.width).toBe(1376);
      expect(asset.height).toBe(768);

      totalJpgBytes += jpgBuf.length;
      totalWebpBytes += webpBuf.length;
    }

    const totalSavingsRatio = 1 - totalWebpBytes / totalJpgBytes;
    expect(totalSavingsRatio).toBeGreaterThan(0.75);
  });

  it('2. Todos los archivos dentro de src/assets/images/ están referenciados (0 recursos huérfanos)', () => {
    const imagesDir = path.join(ROOT, 'src/assets/images');
    const diskFiles = fs.readdirSync(imagesDir).sort();

    const referencedFiles = Object.values(SCENE_BACKDROPS)
      .flatMap((asset) => [
        path.basename(asset.webp),
        path.basename(asset.fallback),
      ])
      .sort();

    expect(diskFiles).toEqual(referencedFiles);
  });

  it('3. PixelSceneBackdrop utiliza <picture> con source WebP, fallback JPEG, dimensiones explícitas y prioridad diferenciada', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'src/pixel/PixelSceneBackdrop.tsx'),
      'utf8'
    );

    expect(src).toContain('<picture');
    expect(src).toContain('type="image/webp"');
    expect(src).toContain('srcSet={SCENE_BACKDROPS[variant].webp}');
    expect(src).toContain('src={SCENE_BACKDROPS[variant].fallback}');
    expect(src).toContain('width={SCENE_BACKDROPS[variant].width}');
    expect(src).toContain('height={SCENE_BACKDROPS[variant].height}');
    expect(src).toContain("loading={variant === 'title' ? 'eager' : 'lazy'}");
    expect(src).toContain('decoding="async"');
    expect(src).toContain("fetchPriority={variant === 'title' ? 'high' : 'auto'}");
    expect(src).toContain('onError={() => setImgFailed(true)}');
  });

  it('4. index.html no incluye precargas WebP riesgosas que provoquen descargas duplicadas en navegadores antiguos', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(html).not.toMatch(/rel=["']preload["'][^>]*as=["']image["']/i);
  });
});
