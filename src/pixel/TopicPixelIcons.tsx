import React from 'react';

const TOPIC_ICON_URLS: Record<string, string> = {
  // Franquicias (17)
  naruto: new URL('../assets/topics/naruto.png', import.meta.url).href,
  'one-piece': new URL('../assets/topics/one-piece.png', import.meta.url).href,
  'dragon-ball': new URL('../assets/topics/dragon-ball.png', import.meta.url).href,
  bleach: new URL('../assets/topics/bleach.png', import.meta.url).href,
  'attack-on-titan': new URL('../assets/topics/attack-on-titan.png', import.meta.url).href,
  'demon-slayer': new URL('../assets/topics/demon-slayer.png', import.meta.url).href,
  'jujutsu-kaisen': new URL('../assets/topics/jujutsu-kaisen.png', import.meta.url).href,
  'my-hero-academia': new URL('../assets/topics/my-hero-academia.png', import.meta.url).href,
  'hunter-x-hunter': new URL('../assets/topics/hunter-x-hunter.png', import.meta.url).href,
  'fullmetal-alchemist': new URL('../assets/topics/fullmetal-alchemist.png', import.meta.url).href,
  'one-punch-man': new URL('../assets/topics/one-punch-man.png', import.meta.url).href,
  haikyuu: new URL('../assets/topics/haikyuu.png', import.meta.url).href,
  'blue-lock': new URL('../assets/topics/blue-lock.png', import.meta.url).href,
  'chainsaw-man': new URL('../assets/topics/chainsaw-man.png', import.meta.url).href,
  frieren: new URL('../assets/topics/frieren.png', import.meta.url).href,
  'black-clover': new URL('../assets/topics/black-clover.png', import.meta.url).href,
  'jojos-bizarre-adventure': new URL(
    '../assets/topics/jojos-bizarre-adventure.png',
    import.meta.url
  ).href,

  // Categorías — Géneros (12)
  shonen: new URL('../assets/topics/shonen.png', import.meta.url).href,
  seinen: new URL('../assets/topics/seinen.png', import.meta.url).href,
  isekai: new URL('../assets/topics/isekai.png', import.meta.url).href,
  romance: new URL('../assets/topics/romance.png', import.meta.url).href,
  deportes: new URL('../assets/topics/deportes.png', import.meta.url).href,
  'accion-aventura': new URL('../assets/topics/accion-aventura.png', import.meta.url).href,
  fantasia: new URL('../assets/topics/fantasia.png', import.meta.url).href,
  'ciencia-ficcion': new URL('../assets/topics/ciencia-ficcion.png', import.meta.url).href,
  'terror-sobrenatural': new URL('../assets/topics/terror-sobrenatural.png', import.meta.url).href,
  'misterio-psicologico': new URL('../assets/topics/misterio-psicologico.png', import.meta.url).href,
  comedia: new URL('../assets/topics/comedia.png', import.meta.url).href,
  'slice-of-life': new URL('../assets/topics/slice-of-life.png', import.meta.url).href,

  // Categorías — Conocimiento (7)
  personajes: new URL('../assets/topics/personajes.png', import.meta.url).href,
  antagonistas: new URL('../assets/topics/antagonistas.png', import.meta.url).href,
  protagonistas: new URL('../assets/topics/protagonistas.png', import.meta.url).href,
  'poderes-habilidades': new URL('../assets/topics/poderes-habilidades.png', import.meta.url).href,
  'organizaciones-grupos': new URL(
    '../assets/topics/organizaciones-grupos.png',
    import.meta.url
  ).href,
  'cultura-general': new URL('../assets/topics/cultura-general.png', import.meta.url).href,
  'manga-adaptaciones': new URL('../assets/topics/manga-adaptaciones.png', import.meta.url).href,
};

interface TopicPixelIconProps {
  topicId: string;
  size?: number;
  className?: string;
}

export const TopicPixelIcon: React.FC<TopicPixelIconProps> = ({
  topicId,
  size = 32,
  className = '',
}) => {
  const src = TOPIC_ICON_URLS[topicId] ?? TOPIC_ICON_URLS['cultura-general'];
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      style={{
        width: size,
        height: size,
        imageRendering: 'pixelated',
      }}
      className={`pixel-art shrink-0 inline-block select-none object-contain ${className}`}
    />
  );
};
