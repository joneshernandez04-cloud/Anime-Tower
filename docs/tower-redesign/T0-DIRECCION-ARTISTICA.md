# LOTE T0 — Dirección Artística, Coherencia con Personajes y Propuestas Visuales

**Fecha:** 2026-12-07  
**Referencias inspeccionadas:** `src/assets/avatars/*/{metadata.json,spritesheet.png,portrait.png}`, `src/assets/avatars/_art_review/goku_concept.png`, `docs/versus-rework/prototypes/screenshots/alt-b-desktop-1280x800.png`, `src/assets/images/pixel_bg_arena_1795609659778.webp`.

---

## 1. Análisis del Lenguaje Artístico de los Personajes Actuales (Fase 2)

Los 6 avatares Chibi JRPG V3.1 presentes en el proyecto (`luffy_strawhat`, `zoro_santoryu`, `naruto_uzumaki`, `sasuke_uchiha`, `goku_saiyan`, `vegeta_prince`) comparten un estándar técnico y estético muy preciso:

| Atributo | Especificación Observada en Spritesheets V3.1 | Implicación para las Torres |
|---|---|---|
| **Resolución y rejilla** | Celdas de `64×96 px` (`512×384`, 8 cols × 4 filas), cuerpo visual de `64 px` con *headroom* superior para saltos y puños | **Métrica nativa definida:** Los pisos del tileset de torre tendrán `64–72 px` nativos de altura y `224–264 px` de ancho, mientras los avatares Chibi se mostrarán a factor `0.65×–0.75×` (~`42–48 px` de cuerpo visual) para que quepan holgadamente bajo cada cornisa sin tapar el piso superior |
| **Proporciones** | Chibi JRPG (~2.2–2.5 cabezas de alto), silueta dinámica legible incluso a `30–40 px` en pantalla | Los pisos ofrecen una cámara amplia y legible donde hasta 4 Chibis en carriles pisan terrazas reales sin solapamiento |
| **Contornos** | Tinta oscura consistente de `1 px` (`#080B16` / negro cálido) + contorno selectivo interior (*selout*) | Las torres necesitan contorno exterior de `1 px` `#080B16` y separación de planos por contraste, no bordes CSS gruesos de `2px–4px` |
| **Iluminación** | Direccional estricta **`top-left`** (`lightDirection: "top-left"` en los 6 `metadata.json`) | Las cornisas, columnas, tejas y balcones de la torre deben recibir luz en bordes superior e izquierdo y proyectar sombra hacia abajo-derecha |
| **Sombras y paletas** | *Hue-shifting* real (sombras frías hacia azul/violeta, brillos cálidos hacia crema/oro), rampas de 3–4 tonos por material | `PIXEL_PALETTE` (28 colores) actúa como anclaje de UI y contornos (`#080B16`); cada arquetipo de torre usa rampas *hue-shifted* indexadas de 3–4 tonos por material (superando el `makePalette()` plano actual) |
| **Texturas y materiales** | Tela plegada (gi de Goku, capa de Sasuke), paja tejida (Luffy), metal cepillado (bandana de Naruto, espadas de Zoro) | La torre debe mostrar texturas de grano pixelado (tejas curvas, vetas de madera, mampostería, remaches, ladrillo) |
| **Animaciones** | `idle` (6f), `climb` (8f con `footLiftNativePx`), `land` (4f), `victory` (6f) + VFX traseros (`AvatarAscentVfx`) | La arquitectura debe ofrecer puntos físicos creíbles de apoyo (cornisas, escaleras, balcones) y contraste limpio detrás del sprite |

---

## 2. Comparación Obligatoria: Goku / Chibi V3.1 vs. Torre Actual

Al contrastar el acabado de `goku_saiyan` (`spritesheet.png` / `goku_concept.png`) y `alt-b-desktop-1280x800.png` (donde Goku, Naruto, Sasuke y Luffy están posados sobre la torre actual):

1. **Discrepancia de acabado:** Goku posee ~12–16 colores con sombreado cel-shaded en músculos, pliegues del gi naranja, reflejos azulados en el pelo y contorno de `1 px`. Detrás de él, la torre actual es una sucesión de rectángulos SVG planos (`FLOOR_CHAMBER_WIDTHS_PX`) con líneas de `1–2 px` de grosor que parecen un diagrama de interfaz.
2. **Discrepancia de integración con el fondo:** El fondo `pixel_bg_arena_1795609659778.webp` sí tiene tejados pagoda con tejas individuales sombreadas, barandillas en perspectiva y atmósfera nocturna. Paradójicamente, **el fondo tiene más detalle arquitectónico que la torre protagonista**.
3. **Qué debe adquirir la torre para pertenecer al mismo universo:**
   - **Volumen y oclusión:** Sombras proyectadas debajo de cada cornisa/tejado sobre el piso inferior.
   - **Materialidad pixel art:** Tejas con relieve, pilares con capitel y basa, barandillas caladas, ventanas iluminadas con profundidad.
   - **Continuidad vertical:** El edificio debe leerse como una única estructura masiva construida de abajo hacia arriba, no 7 cajas sueltas con 3px de aire entre sí.
   - **Sombra de contacto y anclaje:** El personaje no debe flotar frente a una banda plana; debe pisar un plano con profundidad (cornisa/balcón/plataforma) que proyecte sombra.

---

## 3. Principios del Nuevo Sistema de Torres (Fase 5)

1. **Torre como protagonista:** Ocupa el centro visual de la escena en reposo y durante las transiciones; la interfaz (pregunta, input, HUD) orbita o se superpone temporalmente sobre la escena oscurecida sin relegar la torre a una columna estrecha.
2. **Arquitectura continua:** Base monumental anclada al suelo → cuerpo inferior robusto → pisos intermedios con variación de vanos/decoración → cornisa superior y pináculo majestuoso. Sin huecos artificiales entre pisos.
3. **Profundidad por capas:** Fondo lejano (cielo/localización) → cuerpo trasero de la torre (con **zona limpia de carril** desaturada/oscura detrás de los avatares para preservar la lectura del contorno `#080B16` y de `AvatarAscentVfx`) → cámaras/ventanas laterales → pilares y cornisas frontales → personajes y VFX → barandillas frontales bajas (`<= 5 px` nativos para no ocultar `anchor.y: 91` ni `footLiftNativePx`) → iluminación/atmósfera.
4. **Coherencia con los personajes:** Misma luz `top-left`, contornos oscuros `#080B16`, rampas hue-shifted ancladas en `PIXEL_PALETTE`, escala pixel art uniforme (`image-rendering: pixelated`) y pináculos de coronación re-escalados de `16×10` a `32×24` / `48×28 px` para equilibrar el peso de la torre.
5. **Anclaje neutro en T1 (pre-localizaciones):** Para torres no-pagoda probadas en T1 sobre el fondo `arena` nocturno (ej. `MÁSTIL SUNNY`), su pedestal integrará un zócalo/muelle oscuro de piedra y madera que amortigüe el encuentro visual con los tejados del fondo hasta que lleguen las localizaciones dedicadas.

---

## 4. Tres Propuestas de Dirección Artística (Fase 8)

> Todas las propuestas descartan los rectángulos CSS genéricos y mantienen compatibilidad con los 5 modos y la ventana deslizante `> 7`.

### Propuesta A — «Diorama Monumental 16-bit de Fachada Continua» (Tileset Modular en Capas)
1. **Concepto:** La torre se construye como un monumento pixel art 16-bit clásico (referencia: torres de *Chrono Trigger*, *Final Fantasy VI* o *Shovel Knight*) usando piezas gráficas PNG pixel art autoradas (`base`, `tramo_piso`, `cornisa`, `puerta/ventana`, `coronacion`) ensambladas sin costuras.
2. **Arquitectura:** Fachada frontal continua con leve perspectiva 2.5D en tejados y balcones salientes (`terrazas` integradas en la fachada). Columnas laterales continuas recorren toda la altura.
3. **Nivel de detalle:** Alto — tejas individuales, ladrillos/madera con dithering sutil, ventanas con luz cálida interior, estandartes animados.
4. **Pixel art y materiales:** Sprites/tiles PNG a escala nativa (`2px` o `1px` coherente con `64×96`), cero SVG geométrico plano.
5. **Perspectiva y profundidad:** Frontal ligeramente picada (se ve la cara superior de cada balcón/cornisa para que los avatares pisen un plano real).
6. **Iluminación:** Luz `top-left` + faroles/ventanas que iluminan el piso activo y se atenúan en pisos bloqueados.
7. **Personajes:** Posados en balcones/terrazas frontales integradas en cada piso; al ascender escalan o saltan por la fachada hacia el balcón superior.
8. **Secuencia cinematográfica:** Ideal para zoom vertical suave desde plano general de la torre hasta el balcón de la ronda actual.
9. **Diferenciación temática:** Cada arquetipo (Pagoda, Mástil Naval, Fortaleza, Escuela, Cyber-Torre, Santuario) usa su propio tileset de silueta distinta, no solo recoloreo.
10. **Escalabilidad a modos:** Un único componente admite 1 avatar centrado o 2–4 avatares en carriles sobre el mismo balcón ancho (`>= 240–320px` en vista normal, escalable en zoom).
11. **Ventajas:** Máxima coherencia con los sprites V3.1 y fondos `1376×768`; pipeline directo con `pixel-art` (PixelForge) y/o Aseprite; excelente rendimiento DOM/Canvas.
12. **Desventajas:** Requiere producir tilesets PNG por arquetipo arquitectónico (no basta con cambiar variables CSS).
13. **Dificultad aproximada:** Media-Alta (producción de arte modular por arquetipo + motor de ensamblado).

### Propuesta B — «Corte Transversal JRPG Vivo» (Interior Iluminado + Silueta Exterior)
1. **Concepto:** Inspirada en *Castlevania* / *Mario & Luigi* / *Terraria*: la torre muestra simultáneamente su **silueta exterior esculpida** (tejados, almenas, mástiles, columnas) y un **corte transversal** de cada piso revelando el interior iluminado (salas de entrenamiento, cubierta de barco, aulas, laboratorio).
2. **Arquitectura:** Muros exteriores gruesos en los extremos que enmarcan cámaras interiores continuas conectadas por escaleras, rampas o trampillas entre pisos.
3. **Nivel de detalle:** Muy Alto — mobiliario temático en fondo de sala (tatamis, barriles, pizarras, consolas), profundidad de pared trasera oscura frente a pilares en primer plano.
4. **Pixel art y materiales:** Multi-capa (fondo interior oscurecido + props + personajes + marco arquitectónico frontal).
5. **Perspectiva y profundidad:** Corte ortogonal con ligera profundidad de suelo (`8–12 px` de perspectiva de tarima interior).
6. **Iluminación:** Interior cálido/temático en el piso activo; pisos superiores en penumbra misteriosa; pisos superados quedan encendidos tras el ascenso.
7. **Personajes:** Literalmente **dentro** de la torre, pisando el suelo de la cámara y subiendo escaleras/plataformas internas al acertar.
8. **Secuencia cinematográfica:** Zoom hacia el interior de la sala de la Ronda 1; al oscurecerse la escena para la pregunta, las siluetas y luces interiores crean un fondo atmosférico espectacular.
9. **Diferenciación temática:** Altísima — incluso categorías difíciles como *Slice of Life* (aulas escolares) o *Manga* (biblioteca) se vuelven inmediatamente reconocibles por su interior.
10. **Escalabilidad a modos:** Muy buena en desktop (`1–4` jugadores dentro de la sala); más exigente en móviles muy estrechos porque hay que mantener legibilidad de props + avatares.
11. **Ventajas:** Narrativa visual incomparable; convierte cada piso en un «nivel» vivo.
12. **Desventajas:** Mayor coste de producción artística (exige exterior + interior + props por temática) y riesgo de ruido visual detrás de los avatares si no se controla el contraste.
13. **Dificultad aproximada:** Alta.

### Propuesta C — «Monumento 2.5D Escalonado con Paralaje Vertical» (Perspectiva Oblicua + Capas Separadas)
1. **Concepto:** Torre monumental en perspectiva oblicua 3/4 (inspirada en *Celeste* / *Monument Valley* pixel art / *Octopath Traveler*): se ven la cara frontal y un lateral biselado en sombra, dando sensación real de masa tridimensional y altura vertiginosa.
2. **Arquitectura:** Cuerpos cilíndricos, octogonales o piramidales escalonados con pasarelas envolventes, arbotantes laterales y plataformas salientes en zigzag.
3. **Nivel de detalle:** Alto en silueta y sombreado volumétrico; medio en micro-decoración interior.
4. **Pixel art y materiales:** Bloques y piezas pixel art con 3 planos de luz (frontal iluminado, bisel medio, lateral en sombra fría).
5. **Perspectiva y profundidad:** Oblicua 2.5D con desplazamiento diferencial (paralaje) entre nubes/elementos delanteros, cuerpo de la torre y horizonte lejano al mover la cámara verticalmente.
6. **Iluminación:** Rim-light lunar/solar en la arista iluminada y gradiente atmosférico de altura (más bruma en la base, cielo más despejado en la cima).
7. **Personajes:** Ascienden en trayectoria diagonal/zigzag rodeando las pasarelas frontales.
8. **Secuencia cinematográfica:** La cámara hace *tilt-down* + *zoom-in* desde la cima nubosa hasta la base; el paralaje vertical hace sentir la escala colosal de la torre.
9. **Diferenciación temática:** Fuerte por silueta volumétrica (mástil cilíndrico de madera, obelisco octogonal, rascacielos prismático).
10. **Escalabilidad a modos:** Compleja para 4 jugadores en plataformas en zigzag (riesgo de que un jugador quede parcialmente tras un pilar si no se reservan carriles frontales claros).
11. **Ventajas:** Máxima sensación de altura, volumen 3D y espectacularidad cinematográfica.
12. **Desventajas:** Difícil de modularizar para 36 temáticas y ventana deslizante infinita sin artefactos de perspectiva; mayor complejidad matemática de anclaje de pies.
13. **Dificultad aproximada:** Muy Alta.

---

## 5. Recomendación para la Primera Torre Modelo (Lote T1)

Se recomienda aprobar **Propuesta A («Diorama Monumental 16-bit de Fachada Continua»)** enriquecida con **ventanas/arcos con profundidad** (un guiño controlado de la Propuesta B sin el coste de amueblar 36 interiores completos) y **paralaje de atmósfera** (tomado de la Propuesta C).

- **Primera Torre Modelo recomendada:** **`ATALAYA KONOHA` (`naruto`)** o **`TORRE KARIN` (`dragon-ball`)** — preferiblemente **`naruto` (`ATALAYA KONOHA`)** como modelo A y **`one-piece` (`MÁSTIL SUNNY`)** como validación de silueta no-pagoda, ya que ambas cuentan con spritesheets Chibi V3.1 listos en el repositorio (`naruto_uzumaki`, `sasuke_uchiha`, `luffy_strawhat`, `zoro_santoryu`).
- **Por qué:** Permite validar en un solo lote: (1) coherencia directa con los Chibi V3.1, (2) arquitectura continua sin huecos, (3) diferencia estructural real entre dos temáticas distintas, y (4) compatibilidad total con la secuencia cinematográfica y los 5 modos.
