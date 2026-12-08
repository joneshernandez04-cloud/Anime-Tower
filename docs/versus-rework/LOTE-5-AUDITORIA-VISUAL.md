# LOTE V5 — Auditoría Visual: Modo Infinito vs. Versus Online y Evaluación de Skills

**Fecha:** 2026-12-06  
**Alcance:** Investigación y diagnóstico visual de Lote V5 (sin modificar componentes de producción ni reglas del motor).

---

## 1. Auditoría de la Escena Visual del Modo Infinito (Fase 1)

### 1.1 Arquitectura general y proporciones (`src/components/GamePlayScreen.tsx`)
- **Contenedor principal (`L802–804`):** `<div className="app-screen-shell relative w-full bg-[#101426] text-[#F2E8D5] flex flex-col">` con `<PixelSceneBackdrop variant="arena" dimLevel="deep" />`.
- **Fondo y atmósfera (`src/pixel/PixelSceneBackdrop.tsx`):**
  - Imagen pixel art `SCENE_BACKDROPS.arena` (`1376×768`, `.webp` / `.jpg` fallback) + overlay canvas virtual `320×180` (`image-rendering: pixelated`) con estrellas parpadeantes y luciérnagas animadas, más scrim `dimLevel="deep"`.
- **Barra superior (`L806–880`):** Compacta (`safe-top-bar`), con icono de temática + título (`Naruto · PISO 1 · FASE 1 · CEBO INICIAL`), chip `PTS` y botones de sonido y pausa.
- **Grilla de 3 columnas en escritorio (`L923`, `lg:grid lg:grid-cols-[minmax(0,1.42fr)_230px_minmax(240px,0.75fr)] lg:items-center lg:gap-7`):**
  1. **Columna izquierda (`minmax(0, 1.42fr)` — Escenario protagonista):** Un **único** panel (`rpg-panel-cyan` o `rpg-panel-gold` en pisos extremos `>= 11`) que integra **en una sola unidad cohesiva**:
     - `LocalCountdownDisplay` (piso/dificultad a la izquierda + reloj grande a la derecha + barra segmentada de 30 bloques).
     - Caja de pregunta hundida (`rpg-inset`, `min-h-[112px] lg:min-h-[128px]`, texto `18px–26px` `font-pixel-body`).
     - Formulario integrado (`<input className="rpg-input">` + `<button className="rpg-btn rpg-btn-gold">CONFIRMAR</button>`).
     - Banner de feedback inline debajo del botón (acepto / error / duplicado / pista de fase).
  2. **Columna central (`230px` — Torre auténtica protagonista):** `<TowerVisual variant="vertical" />` centrada verticalmente (`lg:items-center`), visible en primera pantalla sin scroll.
  3. **Columna derecha (`minmax(240px, 0.75fr)` — Libro de respuestas selladas):** Panel `rpg-panel-dark` titulado `SELLADAS` con contador (`N BLOQ.`) y lista scrollable de chips `rpg-inset` (`P1 · Naruto Uzumaki` + icono `lock`).
- **Distribución móvil (`< lg`, `< 1024px`, `L925–940`):**
  - Monta `<TowerVisual variant="horizontal" />` **arriba del panel de pregunta**, manteniendo la torre visible en la parte superior sin empujar el input fuera de vista.

### 1.2 Cómo se construye la Torre Auténtica (`src/components/TowerVisual.tsx`)
- **Geometría de eje único (`50%`, `TOWER_STACK_WIDTH_PX = 224px`):**
  - `WeatherOverlay` atmosférico por temática (`petals`, `embers`, `ki-sparks`, `chakra-smoke`, etc., según `getTowerTheme(topicId)`).
  - **Pináculo animado (`PixelSprite` + `getFinialFrames`):** kunai de fuego, sombrero de paja, esfera del dragón, ojo maldito, etc. + título de la torre (`ATALAYA KONOHA`, etc.).
  - **7 pisos escalonados en perspectiva (`FLOOR_CHAMBER_WIDTHS_PX = [140, 148, 156, 164, 172, 180, 188]`):** cada piso se compone de:
    - `ArchitectureRoofBar` (cornisa/tejado pixelado según `theme.architecture`: `pagoda`, `shinobi-tower`, `pirate-mast`, etc., `10px`).
    - Cámara de piso (`38px`) con `ChamberWallBackdrop` (mampostería/madera/conductos), pilares laterales tallados (`5px`), iluminación lateral (`FloorWallLight`), número de piso (`01`, `02`...), `FloorCentralOrnament` temático e icono de estado (`check`, `cross`, `spark`, `lock`).
    - `FloorTerracePlatform` (`8px` de terraza frontal caminable donde pisan los personajes).
  - **Columna vertebral estructural:** espina vertical de `10px` centrada en el eje 50% detrás de los pisos.
  - **Pedestal arquitectónico (`ArchitecturePedestal`)** en la base + contador inferior (`N PISOS · RÉCORD P...`).
  - **Ventana deslizante infinita:** para pisos `> 7`, `TowerVisual` ya implementa ventana deslizante de 7 niveles manteniendo siempre la perspectiva escalonada y la arquitectura temática.
  - **Personaje (`AvatarSprite` / `PixelSprite`):** posicionado sobre la terraza caminable (`getVerticalFloorFeetY(slotIndex)`) con sombra de contacto (`4px`), VFX de ascenso (`AvatarAscentVfx` / `AvatarAscentTetherSvg`) y animación `idle` / `climb` / `land` / `victory`.

---

## 2. Auditoría de la Interfaz Actual de Versus Online (Fase 2)

### 2.1 Causas concretas de la desviación visual
1. **Recreación rectangular CSS en lugar de la torre auténtica (`src/components/versus-online/VersusMultiTowerVisual.tsx`):**
   - `VersusMultiTowerVisual` **no** reutiliza `TowerVisual` ni ninguno de los subcomponentes arquitectónicos de `src/pixel/towerThemes.ts` (`ArchitectureRoofBar`, `ChamberWallBackdrop`, `FloorCentralOrnament`, `FloorTerracePlatform`, `ArchitecturePedestal`, `WeatherOverlay`, `getFinialFrames`).
   - En su lugar (L100–215), dibuja 7 rectángulos `div` genéricos apilados (`border-2 border-[#080B16]`, `backgroundColor: rgba(...)`) sin tejados, sin perspectiva escalonada (`140px → 188px`), sin mampostería, sin pináculo ni pedestal, y sin sombra de contacto sobre terraza.
2. **Torre desplazada debajo y fuera de la primera vista (`src/components/versus-online/VersusArenaView.tsx`):**
   - `VersusArenaView` usa `grid-cols-1 lg:grid-cols-[1fr_320px] lg:items-start` (L392).
   - A diferencia del `1.42fr · 230px · 0.75fr` de `GamePlayScreen`, `VersusArenaView` mete **todos** los estados de participantes (`versus-players-status`, ~260px de alto con 4 jugadores) **encima** de la torre en la columna derecha (L542–598), empujando la torre hacia abajo (`y > 490px` en escritorio, e invisible en el primer pantallazo de móvil y de ventanas `< 1024px`).
   - Además, los pisos de `VersusMultiTowerVisual` miden `min-h-[68px] sm:min-h-[76px]` (~570px solo de pisos + cabecera = `~680px` totales), haciendo que incluso en `1280×800` la base de la torre (`P1`) quede por debajo del pliegue vertical (`y > 800px`).
3. **Pantalla excesivamente fragmentada en tarjetas independientes (`VersusArenaView.tsx`):**
   - Pregunta + reloj (`rpg-panel` 1, L396), formulario de respuesta (`rpg-panel` 2, L446), historial sellado (`rpg-panel` 3, L520), tarjetas de jugadores (`rpg-panel` 4, L544) y torre (`rpg-panel` 5) están separados en **5 cajas independientes** con bordes y márgenes propios, rompiendo el lenguaje de **"escenario protagonista unificado"** del Modo Infinito (donde reloj, pregunta, input y feedback forman un único diálogo RPG).
4. **Falta de variante horizontal compacta en móvil (`< lg`):**
   - En móvil (`< 1024px`), `GamePlayScreen` coloca la torre compacta arriba (`TowerVisual variant="horizontal"`), manteniendo la escena y los personajes visibles junto a la pregunta. `VersusArenaView` relega la torre vertical al fondo del scroll.

### 2.2 Cómo reutilizar componentes y recursos originales con 2–4 personajes
- **Recursos reutilizables directamente:** `PixelSceneBackdrop`, `TowerVisual` (arquitectura, paletas, tejados, cámaras, terrazas, pináculo, clima, pedestal, ventana deslizante `> 7`), `OnlineCountdownDisplay`, `PixelIcon`, `TopicPixelIcon`, `rpg-panel-*`, `rpg-inset`, `rpg-input`, `rpg-btn-*`, `SURVIVAL_SEAT_META` y `AvatarSprite`.
- **Adaptación limpia para 2–4 avatares sobre la torre auténtica:**
  - La cámara inferior (`P1` / base de ventana) tiene `188px` de ancho útil (`140px` en el piso superior de la ventana).
  - Con `28px–32px` de tamaño de sprite chibi (o `20px` clásico) y carriles horizontales simétricos sobre la terraza frontal (`FloorTerracePlatform`) — por ejemplo:
    - 2 jugadores: `34%` y `66%`
    - 3 jugadores: `24%`, `50%` y `76%`
    - 4 jugadores: `18%`, `39%`, `61%` y `82%`
    los 4 personajes caben dentro del ancho real de cada piso (`140px–188px`) con **cero superposición** y pisando directamente la terraza arquitectónica, con su sombra de contacto y badge de color por asiento (`J1..J4`).
  - Los jugadores eliminados permanecen en su piso con animación `defeat`, y los que avanzan ejecutan su transición hacia arriba simultáneamente en `round_reveal`.
  - Cuando un jugador supera el piso 7, la ventana deslizante de `TowerVisual` ya desplaza los 7 pisos visibles (`windowStart = highest - 4` o similar), conservando tejados, pináculo y pedestal.

---

## 3. Investigación y Evaluación de Skills Externas (Fase 3)

> **Nota:** No se instaló ninguna skill ni se sobrescribieron estilos del proyecto. Ambas skills fueron inspeccionadas directamente en sus repositorios de GitHub.

### 3.1 `game-ui-design` (`omer-metin/skills-for-antigravity`)
- **Ubicación y licencia:** `skills/game-ui-design/` · Licencia **`Apache-2.0`**.
- **Archivos verificados:** `SKILL.md` + `references/patterns.md`, `references/sharp_edges.md`, `references/validations.md`.
- **Dependencias:** Ninguna dependencia de código; guía puramente metodológica.
- **Qué aporta:**
  - Principios de claridad competitiva en acción (*"Clarity in chaos"*, *"Seconds matter"*, *"Every element must earn its screen space"*).
  - Patrones de **visibilidad contextual** (mostrar paneles secundarios como revelación sellada solo cuando son relevantes, evitando saturar la pantalla permanente).
  - Diagnóstico de **Safe Zones** (`sharp_edges.md` / `validations.md`), coherente con `safe-top-bar` / `safe-bottom-bar` y márgenes en móvil.
  - Umbrales de legibilidad mínima (`>= 14px` para texto secundario, `16px+` cuerpo) para evitar texto microscópico ilegible.
- **Qué NO conviene adoptar literalmente:**
  - Enfoque *controller-first* de consola/TV (overscan de 5–10% con slider en opciones, navegación D-pad obligatoria) — ANIME TOWER es web desktop/móvil con entrada de texto libre por teclado.
  - Reglas regex rígidas de `validations.md` que prohíben cualquier texto `< 14px` incluso en micro-etiquetas numéricas de sprites (`10px–12px` en badges de torre).

### 3.2 `pixel-design` (`umfhero/skills`)
- **Ubicación y licencia:** `Skills/pixel-design/` · **Sin archivo `LICENSE` en la raíz del repositorio** (riesgo legal si se copiaran verbatim `pixel-design.css` o `PixelIcons.tsx`).
- **Archivos verificados:** `SKILL.md`, `references/adoption.md`, `references/css-recipes.md`, `references/pixel-icons.md`, `assets/PixelIcons.tsx`, `assets/pixel-design.css`, `assets/pixel-icons.html`.
- **Qué aporta:**
  - La regla central de `adoption.md` y `SKILL.md` (*"Before you build: Check whether the project already has this system in place... reuse the existing values rather than introducing a parallel set"*): confirma que introducir estilos paralelos rompe la identidad visual del proyecto.
  - Disciplina de sombras duras sin desenfoque (`Npx Npx 0`) y bordes de tinta sólida (`#080B16`).
- **Qué NO conviene adoptar (incompatible con ANIME TOWER):**
  - Su paleta clara (`--pd-bg: #f6f7fb`, `--pd-surface: #ffffff`), su `border-radius: 5px–8px` y su `PixelIcons.tsx` propio. ANIME TOWER ya posee su sistema visual nocturno propio (`#101426` / `#151B32`, `rpg-panel-*`, `rpg-inset`, esquinas rectas pixeladas y `src/pixel/PixelIcons.tsx`).

### 3.3 Compatibilidad conjunta y recomendación
- **¿Pueden trabajar juntas sin contradicciones?** **Sí**, siempre que:
  1. Se adopte de `game-ui-design` únicamente su **criterio de jerarquía HUD, economía espacial y visibilidad contextual** (unir reloj+pregunta+input, torre protagonista, ocultar ruido fuera de fase).
  2. Se respete la regla de `adoption.md` de `pixel-design` utilizando **exclusivamente los tokens, paneles, colores y sprites ya existentes en ANIME TOWER** (`src/index.css` y `src/pixel/`), sin instalar paquetes externos ni copiar código sin licencia de `umfhero/skills`.
