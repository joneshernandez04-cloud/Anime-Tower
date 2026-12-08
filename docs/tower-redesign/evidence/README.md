# Evidencias y Referencias Visuales — LOTE T0

Esta carpeta documenta las referencias visuales reales inspeccionadas durante el Lote T0 sin duplicar ni alterar los archivos originales del proyecto ni del Lote V5.

## 1. Referencias Internas del Proyecto (Inspeccionadas en T0)

1. **Spritesheet y Portrait de Goku V3.1 (`goku_saiyan`):**
   - `src/assets/avatars/goku_saiyan/spritesheet.png` (`512×384`, celdas `64×96`, 8×4)
   - `src/assets/avatars/goku_saiyan/portrait.png`
   - `src/assets/avatars/_art_review/goku_concept.png`
   - *Observación:* Referencia de contorno `1px`, iluminación `top-left`, cel-shading con rampas hue-shifted y proporciones Chibi JRPG.

2. **Resto de Personajes Chibi V3.1:**
   - `src/assets/avatars/luffy_strawhat/{spritesheet.png,portrait.png}`
   - `src/assets/avatars/zoro_santoryu/{spritesheet.png,portrait.png}`
   - `src/assets/avatars/naruto_uzumaki/{spritesheet.png,portrait.png}`
   - `src/assets/avatars/sasuke_uchiha/{spritesheet.png,portrait.png}`
   - `src/assets/avatars/vegeta_prince/{spritesheet.png,portrait.png}`

3. **Comparativa Goku / Chibi V3.1 vs. Torre Actual:**
   - `docs/versus-rework/prototypes/screenshots/alt-b-desktop-1280x800.png`
   - *Observación:* Muestra directamente a Naruto, Sasuke, Goku y Luffy sobre `TowerVisual`. Evidencia la brecha entre la calidad 16-bit de los sprites y los rectángulos SVG planos de la torre actual, además de la torre confinada en `~224px` laterales.

4. **Fondo Nocturno 16-bit Existente:**
   - `src/assets/images/pixel_bg_arena_1795609659778.webp` (`1376×768`)
   - *Observación:* Demuestra que el juego ya cuenta con arquitectura pixel art 16-bit detallada en el fondo (tejados pagoda sombreados, barandillas, luna, montañas), lo que refuerza que la torre protagonista debe alcanzar o superar ese nivel de acabado.

## 2. Referencias Externas de Dirección Artística (Conceptuales, No Copiar Assets)

- **Propuesta A (Diorama 16-bit Continuo):** Torres exteriores de *Chrono Trigger* (SNES), *Shovel Knight* (Yacht Club Games) — lectura de fachada continua, tejas/ladrillos modulares y balcones frontales.
- **Propuesta B (Corte Transversal JRPG):** *Castlevania: Aria of Sorrow / Symphony of the Night*, torres interiores de *Mario & Luigi* — muros exteriores enmarcando salas iluminadas y escaleras.
- **Propuesta C (Monumento 2.5D Oblicuo):** *Celeste* (capítulo de la torre/cumbre) y *Octopath Traveler* — perspectiva oblicua con paralaje vertical pronunciado y atmósfera por altura.
