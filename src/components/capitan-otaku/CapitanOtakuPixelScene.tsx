import React from 'react';

/**
 * Escenario pixel-art 16-bit original de Capitán Otaku.
 *
 * Inspirado directamente en la paleta, bandas horizontales, bordes nítidos y
 * simplicidad geométrica de `sunny_backdrop.png` y `sunny_tower.png` de ANIME TOWER.
 * 100% SVG con `shapeRendering="crispEdges"` — sin imágenes generadas por IA.
 *
 * Capas independientes preparadas para Lote 4 (flotación, olas, deserción,
 * victoria/derrota, hundimiento) y Lote 5 (paneo de cámara hacia la derecha).
 */

/** Capa 1 — Cielo en bandas horizontales estilo `sunny_backdrop.png` (estática) */
export const PixelSkyLayer: React.FC = () => (
  <svg
    data-testid="captain-layer-sky"
    viewBox="0 0 320 180"
    preserveAspectRatio="none"
    shapeRendering="crispEdges"
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 h-full w-full select-none"
  >
    {/* Bandas de cielo nocturno-atardecer coherentes con sunny_backdrop.png */}
    <rect x="0" y="0" width="320" height="32" fill="#112242" />
    <rect x="0" y="32" width="320" height="30" fill="#1C3A68" />
    <rect x="0" y="62" width="320" height="28" fill="#2C5D8A" />
    <rect x="0" y="90" width="320" height="18" fill="#5685A6" />
    {/* Franja cálida del horizonte */}
    <rect x="0" y="108" width="320" height="18" fill="#C98A6B" />
    <rect x="0" y="124" width="320" height="4" fill="#F0C66A" opacity="0.55" />

    {/* Estrellas pixel simples (cuadrados 2x2) en la banda superior */}
    <rect x="26" y="12" width="2" height="2" fill="#FFFDF7" />
    <rect x="64" y="24" width="2" height="2" fill="#FCE6A6" />
    <rect x="98" y="10" width="2" height="2" fill="#FFFDF7" />
    <rect x="148" y="18" width="2" height="2" fill="#C4D0E5" />
    <rect x="214" y="12" width="2" height="2" fill="#FFFDF7" />
    <rect x="248" y="26" width="2" height="2" fill="#FCE6A6" />
    <rect x="296" y="16" width="2" height="2" fill="#FFFDF7" />

    {/* Luna pixel geométrica sencilla (dentro de la banda #112242, cero muesca desalineada) */}
    <rect x="278" y="14" width="10" height="10" fill="#FCE6A6" />
    <rect x="276" y="16" width="14" height="6" fill="#FCE6A6" />
    <rect x="280" y="12" width="6" height="14" fill="#FCE6A6" />
    {/* Muesca limpia 100% dentro de #112242 */}
    <rect x="282" y="14" width="8" height="10" fill="#112242" />
    <rect x="284" y="12" width="6" height="14" fill="#112242" />

    {/* Nubes pixel escalonadas (idénticas en lenguaje a sunny_backdrop.png) */}
    {/* Nube izquierda */}
    <rect x="20" y="54" width="36" height="6" fill="#F7F2E7" />
    <rect x="26" y="48" width="22" height="6" fill="#FFFDF7" />
    <rect x="30" y="46" width="12" height="2" fill="#FFFDF7" />
    <rect x="20" y="58" width="36" height="2" fill="#A6B4CC" />

    {/* Nube derecha */}
    <rect x="234" y="62" width="40" height="6" fill="#F7F2E7" />
    <rect x="242" y="56" width="22" height="6" fill="#FFFDF7" />
    <rect x="248" y="54" width="10" height="2" fill="#FFFDF7" />
    <rect x="234" y="66" width="40" height="2" fill="#A6B4CC" />

    {/* Nube lejana central-izquierda */}
    <rect x="78" y="76" width="26" height="4" fill="#E6DEC9" opacity="0.85" />
    <rect x="84" y="72" width="14" height="4" fill="#F7F2E7" opacity="0.9" />
  </svg>
);

/** Capa 2 — Horizonte e islas lejanas escalonadas (estática) */
export const PixelHorizonLayer: React.FC = () => (
  <svg
    data-testid="captain-layer-horizon"
    viewBox="0 0 320 180"
    preserveAspectRatio="xMidYMax slice"
    shapeRendering="crispEdges"
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 h-full w-full select-none"
  >
    {/* Isla lejana izquierda */}
    <rect x="0" y="122" width="52" height="6" fill="#15243A" />
    <rect x="4" y="116" width="38" height="6" fill="#15243A" />
    <rect x="10" y="112" width="24" height="4" fill="#15243A" />
    <rect x="14" y="108" width="12" height="4" fill="#253A56" />
    <rect x="10" y="112" width="4" height="2" fill="#253A56" />

    {/* Isla lejana derecha */}
    <rect x="268" y="122" width="52" height="6" fill="#15243A" />
    <rect x="278" y="116" width="36" height="6" fill="#15243A" />
    <rect x="286" y="112" width="22" height="4" fill="#15243A" />
    <rect x="292" y="108" width="10" height="4" fill="#253A56" />
  </svg>
);

/**
 * Capa 3 — Plano A: Agua de fondo en bandas anchas y corrientes desplazándose lentamente (14s).
 * Independiente del barco y del horizonte. Loop continuo 0..320 / 320..640 sin costuras.
 */
export const PixelOceanBackLayer: React.FC = () => (
  <div
    data-testid="captain-layer-ocean-back"
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 overflow-hidden select-none"
  >
    {/* Bandas fijas de profundidad de mar exactas de sunny_backdrop.png */}
    <svg
      viewBox="0 0 320 180"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="absolute inset-0 h-full w-full"
    >
      <rect x="0" y="128" width="320" height="17" fill="#346998" />
      <rect x="0" y="145" width="320" height="17" fill="#1B3C68" />
      <rect x="0" y="162" width="320" height="18" fill="#102340" />
    </svg>

    {/* Plano A: Corrientes anchas y destellos de horizonte (14s, desplazamiento continuo izquierda) */}
    <svg
      data-testid="captain-ocean-plane-a"
      viewBox="0 0 640 180"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      className="captain-ocean-plane-a absolute inset-y-0 left-0 h-full w-[200%]"
    >
      {[0, 320].map((offset) => (
        <g key={offset}>
          {/* Parches amplios de luz sobre la franja del horizonte (visibles a ambos lados del casco) */}
          <rect x={offset + 4} y="129" width="44" height="4" fill="#5685A6" />
          <rect x={offset + 12} y="129" width="22" height="2" fill="#FCE6A6" opacity="0.82" />
          <rect x={offset + 76} y="131" width="52" height="4" fill="#5685A6" />
          <rect x={offset + 90} y="131" width="24" height="2" fill="#C4D0E5" opacity="0.78" />
          <rect x={offset + 158} y="129" width="48" height="4" fill="#5685A6" />
          <rect x={offset + 168} y="129" width="26" height="2" fill="#FCE6A6" opacity="0.82" />
          <rect x={offset + 238} y="132" width="58" height="4" fill="#5685A6" />
          <rect x={offset + 250} y="132" width="28" height="2" fill="#C4D0E5" opacity="0.8" />

          {/* Corrientes secundarias más anchas y profundas */}
          <rect x={offset + 22} y="138" width="54" height="4" fill="#2C5D8A" />
          <rect x={offset + 30} y="138" width="28" height="2" fill="#77D8D5" opacity="0.72" />
          <rect x={offset + 108} y="140" width="60" height="4" fill="#2C5D8A" />
          <rect x={offset + 120} y="140" width="26" height="2" fill="#5685A6" />
          <rect x={offset + 194} y="138" width="50" height="4" fill="#2C5D8A" />
          <rect x={offset + 206} y="138" width="24" height="2" fill="#77D8D5" opacity="0.72" />
          <rect x={offset + 266} y="141" width="44" height="3" fill="#77D8D5" opacity="0.65" />

          {/* Banda lenta de profundidad visible bajo el casco */}
          <rect x={offset + 0} y="156" width="70" height="5" fill="#153156" />
          <rect x={offset + 100} y="158" width="84" height="5" fill="#153156" />
          <rect x={offset + 220} y="156" width="78" height="5" fill="#153156" />
        </g>
      ))}
    </svg>
  </div>
);

/**
 * Capa 4 — Barco pixel-art 16-bit modular e icónico (acabado coherente con `sunny_tower.png`).
 *
 * Estructura semántica en SVG `crispEdges`:
 * - rigging: obenques/escaleras de cuerda y estay de proa.
 * - mast: mástil central segmentado, cofa, remate dorado y bandera ondulante.
 * - sails: verga con amarres y vela abombada escalonada con sombreado direccional.
 * - railings: barandilla trasera con postes torneados (detrás de los avatares).
 * - stern: castillo de popa, ventanas con celosía, farol, escalera y timón con bisagras.
 * - bow: castillo de proa, bauprés reforzado, mascarón geométrico y farol de proa.
 * - deck: cubierta caminable gruesa de tablones alternos (superficie exacta y=122, x=70..250).
 * - hull: casco curvo escalonado, franja roja, cuadernas, ojos de buey octogonales y quilla.
 */
export const PixelShipSprite: React.FC = () => (
  <svg
    data-testid="captain-layer-ship"
    viewBox="0 0 320 180"
    preserveAspectRatio="xMidYMid meet"
    shapeRendering="crispEdges"
    aria-label="Barco pixel-art de Capitán Otaku"
    role="img"
    className="pointer-events-none h-full w-full select-none"
  >
    {/* === RIGGING: Escaleras de cuerda (obenques) y estay continuo estilo sunny_tower.png === */}
    <g id="captain-ship-rigging" data-part="rigging">
      {/* Obenque izquierdo continuo desde la verga (y=80) hasta la barandilla (y=112) */}
      {Array.from({ length: 16 }, (_, i) => {
        const y = 80 + i * 2;
        const xOuter = 136 - Math.floor(i * 1.15);
        const xInner = 148 - Math.floor(i * 0.75);
        return (
          <g key={`l-${i}`}>
            <rect x={xOuter} y={y} width="2" height="2" fill="#080B16" />
            <rect x={xOuter} y={y} width="1" height="2" fill="#70401E" />
            <rect x={xInner} y={y} width="2" height="2" fill="#080B16" />
            <rect x={xInner} y={y} width="1" height="2" fill="#8C5328" />
            {i % 2 === 1 && y < 110 && (
              <rect x={xOuter + 1} y={y + 1} width={xInner - xOuter} height="1" fill="#5C3419" />
            )}
          </g>
        );
      })}
      {/* Anclaje izquierdo en la barandilla */}
      <rect x="116" y="111" width="22" height="2" fill="#080B16" />
      <rect x="117" y="111" width="20" height="1" fill="#8C5328" />

      {/* Obenque derecho continuo (simétrico, más sombreado) */}
      {Array.from({ length: 16 }, (_, i) => {
        const y = 80 + i * 2;
        const xInner = 171 + Math.floor(i * 0.75);
        const xOuter = 183 + Math.floor(i * 1.15);
        return (
          <g key={`r-${i}`}>
            <rect x={xInner} y={y} width="2" height="2" fill="#080B16" />
            <rect x={xInner} y={y} width="1" height="2" fill="#5C3419" />
            <rect x={xOuter} y={y} width="2" height="2" fill="#080B16" />
            <rect x={xOuter} y={y} width="1" height="2" fill="#462510" />
            {i % 2 === 1 && y < 110 && (
              <rect x={xInner + 1} y={y + 1} width={xOuter - xInner} height="1" fill="#462510" />
            )}
          </g>
        );
      })}
      {/* Anclaje derecho en la barandilla */}
      <rect x="182" y="111" width="22" height="2" fill="#080B16" />
      <rect x="183" y="111" width="20" height="1" fill="#70401E" />

      {/* Estay diagonal continuo conectado esquina-a-esquina desde la cofa hasta el bauprés */}
      {Array.from({ length: 30 }, (_, i) => {
        const x = 175 + Math.round(i * 4.4);
        const y = 71 + i;
        return (
          <rect
            key={`stay-${i}`}
            x={x}
            y={y}
            width="5"
            height="1"
            fill={i % 2 === 0 ? '#1C2A44' : '#25385A'}
          />
        );
      })}
    </g>

    {/* === MAST: Mástil segmentado, cofa con baranda roja, remate dorado y bandera === */}
    <g id="captain-ship-mast" data-part="mast">
      {/* Base reforzada del mástil asentada sobre la cubierta */}
      <rect x="151" y="116" width="18" height="6" fill="#080B16" />
      <rect x="152" y="117" width="16" height="5" fill="#70401E" />
      <rect x="152" y="117" width="6" height="5" fill="#8C5328" />
      <rect x="152" y="117" width="16" height="1" fill="#D4A364" />
      <rect x="163" y="117" width="5" height="5" fill="#462510" />

      {/* Tronco del mástil con iluminación direccional (izquierda cálida, derecha sombra) */}
      <rect x="154" y="61" width="12" height="56" fill="#080B16" />
      <rect x="155" y="61" width="10" height="56" fill="#70401E" />
      <rect x="155" y="61" width="4" height="56" fill="#8C5328" />
      <rect x="156" y="61" width="2" height="56" fill="#B5743E" />
      <rect x="162" y="61" width="3" height="56" fill="#462510" />
      {/* Pequeñas vetas geométricas en la madera del mástil */}
      <rect x="158" y="88" width="1" height="5" fill="#5C3419" />
      <rect x="160" y="96" width="1" height="6" fill="#5C3419" />
      <rect x="157" y="106" width="1" height="5" fill="#5C3419" />

      {/* Abrazaderas / uniones metálicas */}
      {[84, 98, 111].map((hy) => (
        <g key={hy}>
          <rect x="154" y={hy} width="12" height="2" fill="#080B16" />
          <rect x="155" y={hy} width="10" height="1" fill="#526A92" />
          <rect x="155" y={hy} width="3" height="1" fill="#A6B4CC" />
        </g>
      ))}

      {/* Cofa / mirador superior con ribete rojo aventura (guiño directo a sunny_tower.png) */}
      <rect x="144" y="68" width="32" height="7" fill="#080B16" />
      <rect x="145" y="69" width="30" height="2" fill="#9E3E3C" />
      <rect x="145" y="69" width="20" height="1" fill="#D87872" />
      <rect x="145" y="71" width="30" height="3" fill="#8C5328" />
      <rect x="145" y="71" width="14" height="3" fill="#B5743E" />
      <rect x="145" y="71" width="18" height="1" fill="#E6C285" />
      <rect x="168" y="71" width="7" height="3" fill="#5C3419" />
      {/* Ménsulas bajo la cofa */}
      <rect x="147" y="75" width="4" height="2" fill="#080B16" />
      <rect x="148" y="75" width="2" height="1" fill="#70401E" />
      <rect x="169" y="75" width="4" height="2" fill="#080B16" />
      <rect x="170" y="75" width="2" height="1" fill="#462510" />

      {/* Asta superior y bola dorada (altura top y=58 conservada para no invadir el HUD) */}
      <rect x="158" y="59" width="4" height="10" fill="#080B16" />
      <rect x="159" y="60" width="2" height="9" fill="#B5743E" />
      <rect x="159" y="60" width="1" height="9" fill="#E6C285" />
      <rect x="158" y="58" width="4" height="3" fill="#080B16" />
      <rect x="159" y="58" width="2" height="2" fill="#F0C66A" />
      <rect x="159" y="58" width="1" height="1" fill="#FCE6A6" />

      {/* Bandera de aventura ondulante con cola escalonada y emblema dorado */}
      <rect x="162" y="58" width="18" height="8" fill="#080B16" />
      <rect x="179" y="59" width="8" height="7" fill="#080B16" />
      <rect x="186" y="60" width="5" height="5" fill="#080B16" />
      <rect x="162" y="59" width="17" height="6" fill="#9E3E3C" />
      <rect x="179" y="60" width="7" height="5" fill="#9E3E3C" />
      <rect x="186" y="61" width="3" height="3" fill="#9E3E3C" />
      {/* Luz superior y sombra de pliegue */}
      <rect x="162" y="59" width="16" height="1" fill="#D87872" />
      <rect x="179" y="60" width="6" height="1" fill="#D87872" />
      <rect x="162" y="64" width="17" height="1" fill="#6E2626" />
      <rect x="179" y="64" width="6" height="1" fill="#6E2626" />
      {/* Emblema dorado geométrico */}
      <rect x="168" y="60" width="4" height="4" fill="#F0C66A" />
      <rect x="169" y="61" width="2" height="2" fill="#FCE6A6" />
    </g>

    {/* === SAILS: Verga robusta + vela abombada escalonada estilo sunny_tower.png === */}
    <g id="captain-ship-sails" data-part="sails">
      {/* Verga horizontal con tapas metálicas y amarres */}
      <rect x="111" y="76" width="98" height="5" fill="#080B16" />
      <rect x="112" y="77" width="96" height="3" fill="#8C5328" />
      <rect x="112" y="77" width="66" height="1" fill="#D4A364" />
      <rect x="112" y="79" width="96" height="1" fill="#5C3419" />
      {/* Remates de latón en los extremos */}
      <rect x="112" y="77" width="2" height="3" fill="#F0C66A" />
      <rect x="206" y="77" width="2" height="3" fill="#9B6E24" />
      {/* Amarres de cuerda a la verga */}
      {[124, 142, 177, 195].map((tx) => (
        <rect key={tx} x={tx} y="76" width="2" height="5" fill="#462510" />
      ))}
      <rect x="157" y="76" width="6" height="5" fill="#080B16" />
      <rect x="158" y="77" width="4" height="3" fill="#5C3419" />

      {/* Vela abombada con esquinas curvas escalonadas (misma estética que sunny_tower.png) */}
      <rect x="116" y="81" width="88" height="11" fill="#080B16" />
      <rect x="118" y="92" width="84" height="3" fill="#080B16" />
      <rect x="122" y="95" width="76" height="2" fill="#080B16" />
      {/* Tela principal iluminada */}
      <rect x="117" y="81" width="86" height="11" fill="#F7F2E7" />
      <rect x="119" y="91" width="82" height="3" fill="#C4D0E5" />
      <rect x="123" y="94" width="74" height="2" fill="#8A9BB8" />
      {/* Franja superior crema más brillante y curva sombreada lateral */}
      <rect x="117" y="81" width="74" height="3" fill="#FFFDF7" />
      <rect x="117" y="84" width="52" height="4" fill="#FFFDF7" />
      <rect x="193" y="81" width="10" height="10" fill="#E6DEC9" />
      <rect x="198" y="84" width="5" height="7" fill="#C4D0E5" />
      {/* Costuras verticales sutiles de paños */}
      {[137, 160, 182].map((sx) => (
        <g key={sx}>
          <rect x={sx} y="81" width="1" height="10" fill="#D8D2C5" />
          <rect x={sx} y="91" width="1" height="4" fill="#8A9BB8" />
        </g>
      ))}
      {/* Detalle fino inferior rojo en el dobladillo */}
      <rect x="123" y="94" width="74" height="1" fill="#9E3E3C" opacity="0.55" />
      {/* Escotas cortas sujetando extremos inferiores */}
      <rect x="116" y="89" width="2" height="4" fill="#080B16" />
      <rect x="202" y="89" width="2" height="4" fill="#080B16" />
    </g>

    {/* === RAILINGS: Barandilla trasera de cubierta con postes torneados (detrás de avatares) === */}
    <g id="captain-ship-railings" data-part="railings">
      {/* Pasamanos superior */}
      <rect x="70" y="112" width="180" height="4" fill="#080B16" />
      <rect x="70" y="113" width="180" height="2" fill="#B5743E" />
      <rect x="70" y="113" width="110" height="1" fill="#E6C285" />
      <rect x="198" y="113" width="52" height="2" fill="#8C5328" />
      {/* Travesaño inferior */}
      <rect x="70" y="119" width="180" height="2" fill="#5C3419" opacity="0.7" />
      {/* Balaustres y postes reforzados espaciados limpiamente */}
      {[75, 86, 97, 108, 119, 130, 141, 179, 190, 201, 212, 223, 234, 244].map((rx, idx) => (
        <g key={rx}>
          <rect x={rx - 1} y={115} width={idx % 3 === 0 ? 5 : 4} height={7} fill="#080B16" />
          <rect x={rx} y={115} width={idx % 3 === 0 ? 3 : 2} height={7} fill={idx < 7 ? '#8C5328' : '#70401E'} />
          <rect x={rx} y={115} width={1} height={6} fill={idx < 7 ? '#B5743E' : '#8C5328'} />
        </g>
      ))}
    </g>

    {/* === STERN: Castillo de popa escalonado, cornisa, ventanas con celosía, farol, escalera y timón === */}
    <g id="captain-ship-stern" data-part="stern">
      {/* Timón / pala de popa con bisagras de hierro */}
      <rect x="33" y="131" width="7" height="18" fill="#080B16" />
      <rect x="34" y="132" width="5" height="16" fill="#5C3419" />
      <rect x="34" y="132" width="2" height="15" fill="#70401E" />
      <rect x="34" y="146" width="5" height="2" fill="#462510" />
      <rect x="33" y="135" width="7" height="1" fill="#A6B4CC" />
      <rect x="33" y="142" width="7" height="1" fill="#526A92" />

      {/* Farol de popa sobre soporte */}
      <rect x="39" y="99" width="2" height="4" fill="#080B16" />
      <rect x="37" y="93" width="6" height="7" fill="#080B16" />
      <rect x="38" y="94" width="4" height="5" fill="#F0C66A" />
      <rect x="39" y="95" width="2" height="3" fill="#FFFDF7" />
      <rect x="36" y="92" width="8" height="2" fill="#080B16" />
      <rect x="37" y="92" width="6" height="1" fill="#9B6E24" />

      {/* Cuerpo principal del alcázar de popa */}
      <rect x="34" y="102" width="37" height="25" fill="#080B16" />
      {/* Cornisa superior saliente */}
      <rect x="32" y="100" width="40" height="4" fill="#080B16" />
      <rect x="33" y="101" width="38" height="2" fill="#D4A364" />
      <rect x="33" y="101" width="38" height="1" fill="#E6C285" />
      {/* Franja roja aventura */}
      <rect x="35" y="104" width="35" height="4" fill="#9E3E3C" />
      <rect x="35" y="104" width="35" height="1" fill="#D87872" />
      {/* Tablones de madera del castillo */}
      <rect x="35" y="108" width="35" height="18" fill="#8C5328" />
      <rect x="35" y="108" width="35" height="2" fill="#B5743E" />
      <rect x="35" y="114" width="35" height="1" fill="#5C3419" />
      <rect x="35" y="120" width="35" height="1" fill="#5C3419" />
      <rect x="35" y="121" width="35" height="5" fill="#70401E" />
      {/* Moldura dorada vertical en popa */}
      <rect x="35" y="108" width="2" height="18" fill="#F0C66A" />
      <rect x="36" y="108" width="1" height="18" fill="#9B6E24" />

      {/* Dos ventanas de camarote enmarcadas con parteluz y destello */}
      {[42, 55].map((wx) => (
        <g key={wx}>
          <rect x={wx} y="110" width="8" height="9" fill="#080B16" />
          <rect x={wx + 1} y="111" width="6" height="7" fill="#9B6E24" />
          <rect x={wx + 2} y="112" width="4" height="5" fill="#F0C66A" />
          <rect x={wx + 2} y="112" width="2" height="2" fill="#FFFDF7" />
          {/* Cruz de celosía pixel */}
          <rect x={wx + 3} y="112" width="1" height="5" fill="#5C3419" />
          <rect x={wx + 2} y="114" width="4" height="1" fill="#5C3419" />
        </g>
      ))}

      {/* Pequeño acceso/escalón hacia la cubierta principal */}
      <rect x="66" y="117" width="6" height="5" fill="#080B16" />
      <rect x="67" y="118" width="4" height="1" fill="#E6C285" />
      <rect x="67" y="120" width="4" height="1" fill="#B5743E" />
    </g>

    {/* === BOW: Castillo de proa, mascarón geométrico, bauprés reforzado y farol === */}
    <g id="captain-ship-bow" data-part="bow">
      {/* Bauprés inclinado escalonado (dentro de viewBox x<=314) */}
      {[
        [278, 110, 9], [285, 107, 9], [292, 104, 9], [299, 101, 9],
      ].map(([x, y, w], i) => (
        <g key={i}>
          <rect x={x} y={y} width={w} height="5" fill="#080B16" />
          <rect x={x + 1} y={y + 1} width={w - 2} height="3" fill={i < 2 ? '#B5743E' : '#D4A364'} />
          <rect x={x + 1} y={y + 1} width={w - 2} height="1" fill="#E6C285" />
        </g>
      ))}
      {/* Remate dorado en la punta del bauprés */}
      <rect x="306" y="99" width="5" height="5" fill="#080B16" />
      <rect x="307" y="100" width="3" height="3" fill="#F0C66A" />
      <rect x="307" y="100" width="1" height="1" fill="#FFFDF7" />
      {/* Farol pequeño bajo el bauprés */}
      <rect x="295" y="109" width="5" height="6" fill="#080B16" />
      <rect x="296" y="110" width="3" height="4" fill="#F0C66A" />
      <rect x="297" y="111" width="1" height="2" fill="#FFFDF7" />

      {/* Cuerpo del castillo de proa */}
      <rect x="249" y="108" width="36" height="19" fill="#080B16" />
      {/* Cornisa superior */}
      <rect x="248" y="106" width="39" height="4" fill="#080B16" />
      <rect x="249" y="107" width="37" height="2" fill="#B5743E" />
      <rect x="249" y="107" width="24" height="1" fill="#E6C285" />
      {/* Franja roja aventura */}
      <rect x="250" y="110" width="34" height="4" fill="#9E3E3C" />
      <rect x="250" y="110" width="24" height="1" fill="#D87872" />
      {/* Madera sombreada lado derecho */}
      <rect x="250" y="114" width="34" height="12" fill="#70401E" />
      <rect x="250" y="114" width="20" height="12" fill="#8C5328" />
      <rect x="250" y="114" width="34" height="1" fill="#B5743E" />
      <rect x="250" y="120" width="34" height="1" fill="#462510" />

      {/* Pequeño acceso/escalón hacia la cubierta desde proa */}
      <rect x="248" y="117" width="6" height="5" fill="#080B16" />
      <rect x="249" y="118" width="4" height="1" fill="#D4A364" />
      <rect x="249" y="120" width="4" height="1" fill="#8C5328" />

      {/* Emblema geométrico de brújula/estrella náutica (100% original Capitán Otaku) */}
      <rect x="261" y="115" width="9" height="9" fill="#080B16" />
      <rect x="262" y="116" width="7" height="7" fill="#9E3E3C" />
      <rect x="264" y="117" width="3" height="5" fill="#F0C66A" />
      <rect x="263" y="118" width="5" height="3" fill="#F0C66A" />
      <rect x="265" y="119" width="1" height="1" fill="#FFFDF7" />

      {/* Roda/mascarón dorado en el canto de la proa */}
      <rect x="284" y="116" width="5" height="8" fill="#080B16" />
      <rect x="285" y="117" width="3" height="6" fill="#F0C66A" />
      <rect x="285" y="117" width="1" height="3" fill="#FFFDF7" />
      <rect x="287" y="120" width="1" height="3" fill="#9B6E24" />
    </g>

    {/* === DECK: Cubierta principal caminable gruesa (superficie EXACTA y=122, x=70..250) === */}
    <g id="captain-ship-deck" data-part="deck">
      <rect x="69" y="121" width="182" height="7" fill="#080B16" />
      {/* Superficie iluminada donde apoyan exactamente los pies (y=122) */}
      <rect x="70" y="122" width="180" height="3" fill="#D4A364" />
      <rect x="70" y="122" width="142" height="2" fill="#E6C285" />
      {/* Canto inferior sombreado separando cubierta del casco */}
      <rect x="70" y="125" width="180" height="2" fill="#8C5328" />
      <rect x="70" y="126" width="180" height="1" fill="#5C3419" />
      {/* Uniones discretas de tablones a lo largo de la cubierta */}
      {[88, 108, 128, 148, 168, 188, 208, 228].map((px) => (
        <rect key={px} x={px} y="122" width="1" height="5" fill="#8C5328" opacity="0.6" />
      ))}
    </g>

    {/* === HULL: Casco curvo escalonado con cuadernas, franja roja, ojos de buey y quilla === */}
    <g id="captain-ship-hull" data-part="hull">
      {/* Contorno exterior curvo escalonado (proa y popa con caída más elegante) */}
      <rect x="39" y="126" width="242" height="6" fill="#080B16" />
      <rect x="42" y="132" width="236" height="6" fill="#080B16" />
      <rect x="47" y="138" width="226" height="6" fill="#080B16" />
      <rect x="54" y="144" width="212" height="5" fill="#080B16" />
      <rect x="64" y="149" width="192" height="4" fill="#080B16" />

      {/* Franja roja aventura superior integrada en la curva del casco */}
      <rect x="40" y="127" width="240" height="4" fill="#9E3E3C" />
      <rect x="40" y="127" width="176" height="1" fill="#D87872" />
      <rect x="220" y="127" width="60" height="4" fill="#782929" />
      <rect x="40" y="130" width="240" height="1" fill="#5C1E1E" />

      {/* Curso superior de tablones (luz izquierda -> sombra derecha) */}
      <rect x="43" y="131" width="234" height="6" fill="#8C5328" />
      <rect x="43" y="131" width="128" height="2" fill="#B5743E" />
      <rect x="43" y="131" width="64" height="1" fill="#D4A364" />
      <rect x="210" y="131" width="67" height="6" fill="#70401E" />
      <rect x="242" y="131" width="35" height="6" fill="#5C3419" />

      {/* Curso medio de tablones */}
      <rect x="48" y="137" width="224" height="6" fill="#70401E" />
      <rect x="48" y="137" width="136" height="5" fill="#8C5328" />
      <rect x="48" y="137" width="84" height="1" fill="#B5743E" />
      <rect x="214" y="137" width="58" height="6" fill="#5C3419" />
      <rect x="244" y="137" width="28" height="6" fill="#462510" />

      {/* Curso inferior y sombra de línea de flotación */}
      <rect x="55" y="143" width="210" height="5" fill="#5C3419" />
      <rect x="55" y="143" width="108" height="4" fill="#70401E" />
      <rect x="208" y="143" width="57" height="5" fill="#462510" />
      <rect x="65" y="148" width="190" height="4" fill="#462510" />
      <rect x="65" y="148" width="110" height="2" fill="#5C3419" />

      {/* Líneas horizontales de tracas (separación clara de tablones) */}
      <rect x="43" y="136" width="234" height="1" fill="#462510" />
      <rect x="48" y="142" width="224" height="1" fill="#462510" />
      <rect x="55" y="147" width="210" height="1" fill="#2A1508" />

      {/* Cuadernas / refuerzos verticales sutiles con remaches */}
      {[72, 128, 192, 248].map((rx, idx) => (
        <g key={rx}>
          <rect x={rx} y="131" width="2" height="16" fill={idx < 2 ? '#5C3419' : '#462510'} />
          <rect x={rx + 2} y="131" width="1" height="12" fill={idx < 2 ? '#B5743E' : '#70401E'} opacity="0.55" />
          <rect x={rx} y="133" width="1" height="1" fill="#D4A364" />
          <rect x={rx} y="144" width="1" height="1" fill="#9B6E24" />
        </g>
      ))}

      {/* 3 ojos de buey octogonales en bronce empotrados en el casco */}
      {[96, 156, 216].map((px) => (
        <g key={px}>
          {/* Aro exterior oscuro octogonal */}
          <rect x={px} y="132" width="9" height="9" fill="#080B16" />
          <rect x={px - 1} y="134" width="11" height="5" fill="#080B16" />
          {/* Aro de bronce */}
          <rect x={px + 1} y="133" width="7" height="7" fill="#9B6E24" />
          <rect x={px} y="134" width="9" height="5" fill="#F0C66A" />
          <rect x={px + 1} y="133" width="5" height="1" fill="#FCE6A6" />
          {/* Cristal oscuro cálido con reflejo */}
          <rect x={px + 2} y="134" width="5" height="5" fill="#1B263B" />
          <rect x={px + 3} y="135" width="3" height="3" fill="#2C5D8A" />
          <rect x={px + 3} y="135" width="1" height="1" fill="#FCE6A6" />
        </g>
      ))}
    </g>
  </svg>
);

/**
 * Capa 5 — Olas intermedias continuas (Plano B, 6.4s) + espuma frontal y estela de casco (Plano C, 3.8s).
 * Diseño inspirado en las olas escalonadas de `sunny_tower.png` para lectura inmediata en escritorio y móvil.
 * Dirección consistente derecha→izquierda para sugerir navegación hacia adelante.
 */
export const PixelOceanWavesLayer: React.FC<{ isSinking?: boolean }> = ({
  isSinking = false,
}) => {
  // Perfil continuo de crestas pixeladas para un ciclo de 320px (se repite idéntico en +320)
  const midWaveCrests: ReadonlyArray<readonly [number, number, number]> = [
    // [x, peakY, width]
    [0, 149, 44],
    [44, 152, 22],
    [66, 148, 52],
    [118, 153, 28],
    [146, 149, 46],
    [192, 152, 24],
    [216, 147, 50],
    [266, 152, 26],
    [292, 149, 28],
  ];

  // Crestas de espuma rápidas y variadas del Plano C (primer plano)
  const frontFoamClusters: ReadonlyArray<readonly [number, number, number, number]> = [
    // [x, y, width, capWidth]
    [8, 151, 24, 14],
    [52, 157, 32, 18],
    [98, 150, 20, 10],
    [136, 159, 36, 20],
    [186, 152, 26, 14],
    [228, 158, 30, 16],
    [274, 150, 24, 12],
    [26, 168, 42, 22],
    [102, 171, 48, 24],
    [180, 167, 40, 20],
    [252, 172, 46, 24],
  ];

  return (
    <div
      data-testid="captain-layer-ocean-waves"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Cuerpo base de agua frontal (sube ligeramente al hundirse para envolver el casco) */}
      <svg
        viewBox="0 0 320 180"
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        className="absolute inset-0 h-full w-full"
      >
        <rect
          x="0"
          y={isSinking ? 148 : 153}
          width="320"
          height={isSinking ? 32 : 27}
          fill="#1B3C68"
          opacity={isSinking ? '0.94' : '0.88'}
        />
        <rect x="0" y={isSinking ? 158 : 163} width="320" height={isSinking ? 22 : 17} fill="#102340" />
      </svg>

      {/* Plano B: Olas intermedias escalonadas continuas (6.4s linear infinite + vaivén suave) */}
      <div className="captain-ocean-swell absolute inset-0">
        <svg
          data-testid="captain-ocean-plane-b"
          viewBox="0 0 640 180"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          className="captain-ocean-plane-b absolute inset-y-0 left-0 h-full w-[200%]"
        >
          {[0, 320].map((offset) => (
            <g key={offset}>
              {midWaveCrests.map(([wx, py, ww], i) => {
                const shiftY = isSinking ? -2 : 0;
                const y = py + shiftY;
                return (
                  <g key={i}>
                    {/* Cuerpo de la ola en azul medio coherente con sunny_tower.png */}
                    <rect x={offset + wx} y={y + 2} width={ww} height={180 - (y + 2)} fill="#2C5D8A" />
                    <rect x={offset + wx} y={y + 4} width={ww} height={5} fill="#346998" />
                    {/* Sombra curva bajo la cresta */}
                    <rect x={offset + wx} y={y + 9} width={ww} height={4} fill="#1B3C68" />
                    {/* Borde escalonado superior en turquesa */}
                    <rect x={offset + wx} y={y} width={ww} height={3} fill="#77D8D5" />
                    <rect x={offset + wx + 4} y={y - 1} width={Math.max(8, ww - 10)} height={2} fill="#77D8D5" />
                    {/* Cresta blanca nítida en las olas más altas */}
                    {ww >= 40 && (
                      <rect
                        x={offset + wx + 8}
                        y={y - 2}
                        width={Math.max(10, Math.floor(ww * 0.48))}
                        height={2}
                        fill="#FFFDF7"
                      />
                    )}
                    {/* Pequeños escalones de entrada/salida de la ola */}
                    <rect x={offset + wx} y={y + 1} width={3} height={2} fill="#346998" />
                    <rect x={offset + wx + ww - 3} y={y + 1} width={3} height={2} fill="#346998" />
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
      </div>

      {/* Plano C: Espuma frontal dinámica y bandas rápidas de primer plano (3.8s linear infinite) */}
      <svg
        data-testid="captain-ocean-plane-c"
        viewBox="0 0 640 180"
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        className="captain-ocean-plane-c absolute inset-y-0 left-0 h-full w-[200%]"
      >
        {[0, 320].map((offset) => (
          <g key={offset}>
            {frontFoamClusters.map(([fx, fy, fw, capW], i) => {
              const y = isSinking ? fy - 2 : fy;
              const isDeep = fy >= 166;
              return (
                <g key={i}>
                  <rect
                    x={offset + fx}
                    y={y}
                    width={fw}
                    height={isDeep ? 4 : 3}
                    fill={isDeep ? '#2C5D8A' : '#5685A6'}
                  />
                  <rect
                    x={offset + fx + 3}
                    y={y - 1}
                    width={capW}
                    height={2}
                    fill={isDeep ? '#5685A6' : '#77D8D5'}
                  />
                  {!isDeep && (
                    <rect
                      x={offset + fx + 6}
                      y={y - 2}
                      width={Math.max(4, capW - 6)}
                      height={2}
                      fill="#FFFDF7"
                      opacity={isSinking ? '0.65' : '0.95'}
                    />
                  )}
                  {isDeep && (
                    <rect
                      x={offset + fx + 6}
                      y={y - 1}
                      width={Math.max(8, capW - 8)}
                      height={2}
                      fill="#77D8D5"
                      opacity="0.7"
                    />
                  )}
                </g>
              );
            })}
          </g>
        ))}
      </svg>

      {/* Estela de contacto del casco (solo mientras navega; se oculta al hundirse) */}
      {!isSinking && (
        <svg
          data-testid="captain-hull-wake"
          viewBox="0 0 320 180"
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          className="captain-hull-wake absolute inset-0 h-full w-full"
        >
          {/* Espuma de proa rompiendo el agua */}
          <rect x="256" y="147" width="22" height="3" fill="#FFFDF7" />
          <rect x="262" y="145" width="12" height="2" fill="#FFFDF7" />
          <rect x="252" y="149" width="32" height="3" fill="#77D8D5" />
          <rect x="278" y="148" width="10" height="2" fill="#FFFDF7" />
          {/* Estela blanca en popa */}
          <rect x="36" y="148" width="28" height="3" fill="#77D8D5" />
          <rect x="24" y="150" width="22" height="2" fill="#5685A6" />
          <rect x="44" y="147" width="14" height="2" fill="#FFFDF7" />
          <rect x="18" y="149" width="8" height="2" fill="#FFFDF7" />
          {/* Salpicaduras cortas a lo largo de la línea de flotación */}
          <rect x="92" y="149" width="16" height="2" fill="#FFFDF7" />
          <rect x="148" y="148" width="20" height="2" fill="#FFFDF7" />
          <rect x="206" y="149" width="18" height="2" fill="#FFFDF7" />
        </svg>
      )}
    </div>
  );
};

/** Salpicadura pixel-art compacta cuando un Desertor salta al agua */
export const PixelSplashSprite: React.FC<{
  leftPct: number;
  side: 'left' | 'right';
}> = ({ leftPct, side }) => (
  <svg
    data-testid="captain-desert-splash"
    viewBox="0 0 32 24"
    shapeRendering="crispEdges"
    aria-hidden="true"
    style={{
      left: `${side === 'left' ? Math.max(8, leftPct - 11) : Math.min(92, leftPct + 11)}%`,
      bottom: '16%',
    }}
    className="captain-splash-burst pointer-events-none absolute z-[5] h-8 w-10 sm:h-12 sm:w-14"
  >
    <rect x="4" y="18" width="24" height="4" fill="#77D8D5" />
    <rect x="8" y="14" width="16" height="4" fill="#FFFDF7" />
    <rect x="4" y="10" width="4" height="4" fill="#FFFDF7" />
    <rect x="24" y="10" width="4" height="4" fill="#FFFDF7" />
    <rect x="14" y="4" width="4" height="4" fill="#77D8D5" />
    <rect x="10" y="6" width="3" height="3" fill="#FFFDF7" />
    <rect x="20" y="6" width="3" height="3" fill="#FFFDF7" />
  </svg>
);

/**
 * Salvavidas amarillo pixel-art 16-bit (SVG `crispEdges` 36x18, hueco central real transparente).
 * Permite renderizar `half="back"` detrás del avatar y `half="front"` delante de sus piernas
 * para que el Desertor quede visualmente sentado dentro del flotador.
 */
export const PixelLifeBuoySprite: React.FC<{
  half?: 'back' | 'front' | 'full';
  className?: string;
}> = ({ half = 'full', className = '' }) => (
  <svg
    data-testid={half === 'back' ? undefined : 'captain-lifebuoy-sprite'}
    viewBox="0 0 36 18"
    shapeRendering="crispEdges"
    aria-label={half === 'back' ? undefined : 'Salvavidas amarillo'}
    role={half === 'back' ? undefined : 'img'}
    className={`pointer-events-none select-none ${className}`}
  >
    {(half === 'back' || half === 'full') && (
      <g>
        {/* Arco trasero del flotador (detrás del torso del avatar) */}
        <rect x="7" y="1" width="22" height="3" fill="#080B16" />
        <rect x="3" y="3" width="30" height="4" fill="#080B16" />
        <rect x="1" y="6" width="34" height="3" fill="#080B16" />
        {/* Relleno amarillo brillante + brillos crema */}
        <rect x="8" y="2" width="20" height="2" fill="#FCE6A6" />
        <rect x="4" y="4" width="28" height="3" fill="#F0C66A" />
        <rect x="2" y="7" width="32" height="2" fill="#F0C66A" />
        {/* Bandas crema laterales de seguridad */}
        <rect x="8" y="2" width="5" height="3" fill="#FFFDF7" />
        <rect x="23" y="2" width="5" height="3" fill="#FFFDF7" />
        {/* Hueco central oscuro/transparente (recorte nítido) */}
        <rect x="10" y="5" width="16" height="4" fill="#080B16" opacity="0.28" />
      </g>
    )}
    {(half === 'front' || half === 'full') && (
      <g>
        {/* Arco delantero del flotador (cubre piernas del avatar) */}
        <rect x="1" y="9" width="34" height="4" fill="#080B16" />
        <rect x="3" y="12" width="30" height="4" fill="#080B16" />
        <rect x="7" y="14" width="22" height="3" fill="#080B16" />
        {/* Laterales y frente en amarillo + sombra inferior */}
        <rect x="2" y="9" width="7" height="3" fill="#F0C66A" />
        <rect x="27" y="9" width="7" height="3" fill="#F0C66A" />
        <rect x="4" y="11" width="28" height="3" fill="#F0C66A" />
        <rect x="8" y="13" width="20" height="2" fill="#C98A3A" />
        <rect x="8" y="11" width="20" height="1" fill="#FCE6A6" />
        {/* Bandas crema frontales + atadura de cuerda */}
        <rect x="15" y="11" width="6" height="4" fill="#FFFDF7" />
        <rect x="15" y="14" width="6" height="1" fill="#D8D2C5" />
        <rect x="4" y="10" width="4" height="3" fill="#FFFDF7" />
        <rect x="28" y="10" width="4" height="3" fill="#FFFDF7" />
        {/* Destello sutil en el borde del agua */}
        <rect x="6" y="16" width="24" height="1" fill="#77D8D5" opacity="0.85" />
      </g>
    )}
  </svg>
);

/** Burbujas y espuma pixel-art ascendentes cuando el barco se hunde */
export const PixelSinkBubbles: React.FC = () => (
  <div
    data-testid="captain-sink-bubbles"
    aria-hidden="true"
    className="pointer-events-none absolute inset-x-[18%] bottom-[14%] z-[5] h-[18%]"
  >
    {[
      { left: '8%', delay: '0s', size: 'h-2 w-2', color: 'bg-[#FFFDF7]' },
      { left: '24%', delay: '0.35s', size: 'h-2.5 w-2.5', color: 'bg-[#77D8D5]' },
      { left: '42%', delay: '0.7s', size: 'h-2 w-2', color: 'bg-[#FFFDF7]' },
      { left: '58%', delay: '0.2s', size: 'h-3 w-3', color: 'bg-[#77D8D5]' },
      { left: '74%', delay: '0.55s', size: 'h-2 w-2', color: 'bg-[#FFFDF7]' },
      { left: '90%', delay: '0.9s', size: 'h-2.5 w-2.5', color: 'bg-[#77D8D5]' },
    ].map((b, i) => (
      <span
        key={i}
        style={{ left: b.left, bottom: '0%', animationDelay: b.delay }}
        className={`captain-bubble-rise absolute ${b.size} ${b.color}`}
      />
    ))}
  </div>
);

/** Tricornio pirata pixel-art clásico (SVG `crispEdges` 32x16, tres puntas levantadas + ribete dorado continuo + banda inferior + calavera minimalista original) */
export const PixelCaptainHatSvg: React.FC<{ className?: string }> = ({
  className,
}) => (
  <svg
    viewBox="0 0 32 16"
    shapeRendering="crispEdges"
    aria-label="Sombrero de Capitán"
    role="img"
    data-testid="captain-hat-icon"
    className={`select-none ${className?.trim() || 'h-[18px] w-[36px] sm:h-[22px] sm:w-[44px]'}`}
  >
    {/* === CONTORNO EXTERIOR OSCURO (#080B16): silueta tricornio ancha de 3 puntas === */}
    {/* Punta frontal central elevada */}
    <rect x="12" y="0" width="8" height="2" fill="#080B16" />
    <rect x="10" y="1" width="12" height="3" fill="#080B16" />
    <rect x="8" y="3" width="16" height="4" fill="#080B16" />
    {/* Ala izquierda ancha curvada hacia arriba (punta en x=1, y=3) */}
    <rect x="1" y="3" width="4" height="2" fill="#080B16" />
    <rect x="0" y="4" width="6" height="4" fill="#080B16" />
    <rect x="1" y="7" width="8" height="3" fill="#080B16" />
    <rect x="2" y="9" width="28" height="3" fill="#080B16" />
    {/* Ala derecha ancha curvada hacia arriba (punta en x=27..30, y=3) */}
    <rect x="27" y="3" width="4" height="2" fill="#080B16" />
    <rect x="26" y="4" width="6" height="4" fill="#080B16" />
    <rect x="23" y="7" width="8" height="3" fill="#080B16" />
    {/* Unión sólida entre copa y alas (valles pronunciados en x=6..8 y x=23..25) */}
    <rect x="5" y="5" width="4" height="5" fill="#080B16" />
    <rect x="23" y="5" width="4" height="5" fill="#080B16" />
    <rect x="7" y="6" width="18" height="6" fill="#080B16" />
    {/* Base y banda ajustada a la cabeza */}
    <rect x="5" y="11" width="22" height="3" fill="#080B16" />
    <rect x="7" y="13" width="18" height="2" fill="#080B16" />

    {/* === CUERPO PRINCIPAL DEL ALA (azul marino oscuro con volumen angular) === */}
    {/* Ala izquierda */}
    <rect x="2" y="5" width="3" height="2" fill="#1B2842" />
    <rect x="2" y="7" width="6" height="3" fill="#1B2842" />
    <rect x="3" y="9" width="7" height="2" fill="#0F172A" />
    <rect x="4" y="7" width="3" height="1" fill="#2E4166" />
    <rect x="5" y="8" width="3" height="1" fill="#4B6591" />
    {/* Ala derecha (espejo) */}
    <rect x="27" y="5" width="3" height="2" fill="#1B2842" />
    <rect x="24" y="7" width="6" height="3" fill="#1B2842" />
    <rect x="22" y="9" width="7" height="2" fill="#0F172A" />
    <rect x="25" y="7" width="3" height="1" fill="#2E4166" />
    <rect x="24" y="8" width="3" height="1" fill="#4B6591" />

    {/* === FRENTE / COPA CENTRAL DEL TRICORNIO === */}
    <rect x="12" y="2" width="8" height="2" fill="#1B2842" />
    <rect x="10" y="3" width="12" height="4" fill="#1B2842" />
    <rect x="9" y="5" width="14" height="6" fill="#1B2842" />
    {/* Facetas de luz en los costados del frente elevado */}
    <rect x="11" y="3" width="10" height="1" fill="#2E4166" />
    <rect x="10" y="4" width="3" height="4" fill="#2E4166" />
    <rect x="19" y="4" width="3" height="4" fill="#2E4166" />
    <rect x="11" y="3" width="2" height="2" fill="#4B6591" />
    <rect x="19" y="3" width="2" height="2" fill="#4B6591" />
    {/* Pliegues oscuros internos que marcan las tres esquinas */}
    <rect x="7" y="6" width="2" height="4" fill="#0F172A" />
    <rect x="23" y="6" width="2" height="4" fill="#0F172A" />
    <rect x="9" y="9" width="14" height="2" fill="#0F172A" />
    <rect x="12" y="4" width="8" height="5" fill="#0F172A" />

    {/* === RIBETE DORADO CONTINUO SIGUIENDO LAS TRES PUNTAS === */}
    {/* Punta central */}
    <rect x="12" y="1" width="8" height="1" fill="#FCE6A6" />
    <rect x="10" y="2" width="2" height="1" fill="#F0C66A" />
    <rect x="20" y="2" width="2" height="1" fill="#F0C66A" />
    <rect x="9" y="3" width="1" height="2" fill="#F0C66A" />
    <rect x="22" y="3" width="1" height="2" fill="#F0C66A" />
    <rect x="8" y="5" width="1" height="2" fill="#9B6E24" />
    <rect x="23" y="5" width="1" height="2" fill="#9B6E24" />
    {/* Ala izquierda levantada */}
    <rect x="2" y="4" width="2" height="1" fill="#FCE6A6" />
    <rect x="1" y="5" width="1" height="2" fill="#F0C66A" />
    <rect x="4" y="5" width="2" height="1" fill="#F0C66A" />
    <rect x="6" y="6" width="2" height="1" fill="#9B6E24" />
    <rect x="2" y="8" width="1" height="1" fill="#9B6E24" />
    {/* Ala derecha levantada */}
    <rect x="28" y="4" width="2" height="1" fill="#FCE6A6" />
    <rect x="30" y="5" width="1" height="2" fill="#F0C66A" />
    <rect x="26" y="5" width="2" height="1" fill="#F0C66A" />
    <rect x="24" y="6" width="2" height="1" fill="#9B6E24" />
    <rect x="29" y="8" width="1" height="1" fill="#9B6E24" />

    {/* === EMBLEMA PIRATA FRONTAL MINIMALISTA ORIGINAL (calavera compacta 4x4) === */}
    <rect x="14" y="4" width="4" height="3" fill="#FFFDF7" />
    <rect x="14" y="5" width="1" height="1" fill="#080B16" />
    <rect x="17" y="5" width="1" height="1" fill="#080B16" />
    <rect x="15" y="7" width="2" height="1" fill="#D8D2C5" />
    {/* Pequeñas puntas cruzadas sutiles */}
    <rect x="13" y="8" width="1" height="1" fill="#F0C66A" />
    <rect x="18" y="8" width="1" height="1" fill="#F0C66A" />

    {/* === BANDA DORADA INFERIOR DIFERENCIADA === */}
    <rect x="7" y="11" width="18" height="1" fill="#F0C66A" />
    <rect x="13" y="11" width="6" height="1" fill="#FCE6A6" />
    <rect x="7" y="12" width="18" height="1" fill="#9B6E24" />
    {/* Remaches laterales discretos */}
    <rect x="8" y="11" width="1" height="1" fill="#FFFDF7" />
    <rect x="23" y="11" width="1" height="1" fill="#FFFDF7" />
    {/* Sombra inferior final */}
    <rect x="8" y="13" width="16" height="1" fill="#0F172A" />
  </svg>
);
