import React from 'react';
import { PixelSprite, type PixelMatrix } from '../pixel/PixelSprite';

interface AnimeTowerEmblemProps {
  compact?: boolean;
  className?: string;
}

/**
 * 24x28 16-bit Japanese Fantasy Pagoda Crest (2-frame glowing summit crystal)
 */
const PAGODA_CREST_FRAMES: readonly PixelMatrix[] = [
  [
    '...........kk...........',
    '..........kwwk..........',
    '..........ktck..........',
    '...........kk...........',
    '.........kkggkk.........',
    '.......kkSSssddkk.......',
    '......kSSssssssddk......',
    '.....kkkkkkkkkkkkkk.....',
    '.......kdskyyksdk.......',
    '......kkSssssssddkk.....',
    '....kkSSsssssssssddkk...',
    '...kkkkkkkkkkkkkkkkkkk..',
    '......kdsdkttkdssdk.....',
    '.....kkSssssssssssdkk...',
    '...kkSSssssssssssssddkk.',
    '..kkkkkkkkkkkkkkkkkkkkkk',
    '.....kdsdkllvvdkdssk....',
    '....kkSssssssssssssdkk..',
    '..kkSSssssssssssssssddkk',
    '.kkkkkkkkkkkkkkkkkkkkkkk',
    '....kdssdkgyygkdssddk...',
    '....kdssdkggggkdssddk...',
    '...kkkkkkkkkkkkkkkkkkk..',
    '..kSSsssssssssssssssddk.',
    '.kSSsssssssssssssssssddk',
    '.kdddddddddddddddddddddk',
    '.kkkkkkkkkkkkkkkkkkkkkkk',
    '........................',
  ],
  [
    '..........k..k..........',
    '..........kyyk..........',
    '..........kwwk..........',
    '...........kk...........',
    '.........kkyykk.........',
    '.......kkSSssddkk.......',
    '......kSSssssssddk......',
    '.....kkkkkkkkkkkkkk.....',
    '.......kdskwwksdk.......',
    '......kkSssssssddkk.....',
    '....kkSSsssssssssddkk...',
    '...kkkkkkkkkkkkkkkkkkk..',
    '......kdsdkwwkdssdk.....',
    '.....kkSssssssssssdkk...',
    '...kkSSssssssssssssddkk.',
    '..kkkkkkkkkkkkkkkkkkkkkk',
    '.....kdsdkLLllkddssk....',
    '....kkSssssssssssssdkk..',
    '..kkSSssssssssssssssddkk',
    '.kkkkkkkkkkkkkkkkkkkkkkk',
    '....kdssdkwyywkdssddk...',
    '....kdssdkgyggkdssddk...',
    '...kkkkkkkkkkkkkkkkkkk..',
    '..kSSsssssssssssssssddk.',
    '.kSSsssssssssssssssssddk',
    '.kdddddddddddddddddddddk',
    '.kkkkkkkkkkkkkkkkkkkkkkk',
    '........................',
  ],
];

export const AnimeTowerEmblem: React.FC<AnimeTowerEmblemProps> = ({
  compact = false,
  className = '',
}) => {
  if (compact) {
    return (
      <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
        <PixelSprite frames={PAGODA_CREST_FRAMES} size={28} fps={2} />
        <span className="font-pixel-arcade text-xs sm:text-sm tracking-[0.06em] text-[#F2E8D5] px-text-shadow whitespace-nowrap">
          ANIME TOWER
        </span>
      </div>
    );
  }

  return (
    <div className={`flex flex-col sm:flex-row sm:items-center gap-4 select-none ${className}`}>
      <div className="rpg-panel-dark inline-flex h-[84px] w-[84px] shrink-0 items-center justify-center p-2">
        <PixelSprite frames={PAGODA_CREST_FRAMES} size={56} fps={2} />
      </div>

      <div>
        <h1 className="font-pixel-arcade text-2xl sm:text-3xl lg:text-4xl leading-[1.3] tracking-[0.04em] text-[#F0C66A] px-text-shadow-lg">
          ANIME TOWER
        </h1>
        <p className="mt-2 font-pixel-hud text-xl sm:text-2xl tracking-[0.14em] text-[#77D8D5] px-text-shadow uppercase">
          LA PAGODA DE LOS SIETE NIVELES
        </p>
      </div>
    </div>
  );
};
