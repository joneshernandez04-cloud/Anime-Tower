# LOTE T0 — Auditoría del Sistema Visual Actual

**Fecha:** 2026-12-07  
**Fase:** T0 (Investigación, auditoría y planificación — sin implementación)  
**Rama / Repositorio:** `main` (sincronizada con `origin/main`, último commit `a1253fa`)

---

## 0. Protección del Proyecto y Estado Inicial del Repositorio

De acuerdo con la **Fase 0**, se inspeccionó `git status` sin modificar, descartar ni confirmar cambios existentes:

- **Archivos modificados sin stage (13):** `src/App.tsx`, `src/components/AvatarSprite.tsx`, `src/components/OnlineRoomScreen.tsx`, `src/game/avatarCatalog.ts`, `src/game/avatarPreviewDemo.ts`, `src/game/roomTypes.ts`, `src/server/createAppServer.ts`, `src/server/roomManager.ts`, `src/server/security/validators.ts`, `src/services/roomClient.ts`, `tests/regression.test.ts`, `tests/roomManager.test.ts`, `tests/serverIntegration.test.ts`.
- **Directorios y archivos sin seguimiento:** `.agents/`, `avatar-concept-review.html`, `docs/`, `src/assets/avatars/_art_review/` (pilotos V2/V3/V3.1 de Goku, Naruto, Sasuke, Vegeta, Zoro y Luffy), `src/components/versus-online/`, `src/server/versusMatchEngine.ts`, `src/server/versusQuestionProvider.ts`, `src/server/versusRanking.ts` y sus tests asociados.
- **Integridad:** No se realizaron commits, push, despliegues en Render, migraciones en Neon ni cambios de dependencias. Los documentos de `docs/versus-rework/` se conservaron intactos como referencia.

---

## 1. Auditoría por Modo de Juego (1.1)

| Modo | Pantalla / Componente | Componente de Torre | Variante | Recursos Gráficos | Distribución y Perspectiva | Pisos | Personaje(s) | Cámara / Scroll | Pantallas Pequeñas (`< 1024px`) |
|---|---|---|---|---|---|---|---|---|---|
| **Clásico** | `GamePlayScreen.tsx` (`gameMode="classic"`) | `TowerVisual.tsx` | `vertical` (desktop) / `horizontal` (móvil) | `PixelSceneBackdrop` (`arena`, `deep`), `towerThemes.ts`, `AvatarSprite` | Grilla 3 cols: `[1.42fr · 230px · 0.75fr]`. Torre centrada en col. 2 (`224px` ancho), eje único `50%` | 7 pisos fijos (`140px → 188px`), brecha `3px` entre filas | 1 avatar centrado sobre `FloorTerracePlatform` (`getVerticalFloorFeetY`) | Sin cámara 2D; la torre de 7 pisos cabe estática | Monta `TowerVisual variant="horizontal"` arriba del panel de pregunta |
| **Infinito** | `GamePlayScreen.tsx` (`gameMode="infinite"`) | `TowerVisual.tsx` | `vertical` / `horizontal` | Idéntico a Clásico + borde dorado `rpg-panel-gold` en pisos `>= 11` | Idéntico a Clásico; torre sigue confinada a `230px` (`~18%` del ancho en `1280px`) | Ventana deslizante de 7 pisos (`> 7` desplaza ventana) | 1 avatar sobre terraza frontal; motor rAF de ascenso (`advanceAscentElapsedMs`) | Ventana lógica de 7 pisos sin zoom ni paneo de escena | `TowerVisual variant="horizontal"` arriba de la pregunta |
| **Supervivencia** | `SurvivalPlayScreen.tsx` | `TowerVisual.tsx` | `vertical` / `horizontal` | `PixelSceneBackdrop` (`arena`, `deep`), `SURVIVAL_SEAT_META`, `PixelIcon` | Header con tira de 2–4 jugadores (`survival-roster-strip`) + grilla `[1.42fr · 230px · 0.75fr]` (handoff o turno) | 7 pisos con ventana deslizante | `activePlayerColor` sin multi-avatar simultáneo real en escena | Sin cámara; `SurvivalRouletteStage` y `TopicIntroCover` previos | `TowerVisual variant="horizontal"` arriba; header más alto por roster |
| **Versus Local** | `VersusPlayScreen.tsx` | `TowerVisual.tsx` | `vertical` / `horizontal` | `PixelSceneBackdrop` (`arena`, `deep`), bandos Rojo/Azul | Grilla `[1.42fr · 230px · 0.75fr]` con panel `handoff` entre turnos | 7 pisos con ventana deslizante | `activeTeam` (`red`/`blue`), sin representación simultánea rica de ambos bandos en terrazas distintas | Sin cámara; `TopicIntroCover` de 3s antes del primer `handoff` | `TowerVisual variant="horizontal"` arriba |
| **Versus Online** | `OnlineRoomScreen.tsx` → `VersusArenaView.tsx` | `VersusMultiTowerVisual.tsx` | Solo vertical CSS | `PixelSceneBackdrop` (`arena`, `deep`), `AvatarSprite`, `SURVIVAL_SEAT_META` | Grilla 2 cols `[1fr · 320px]`. Tarjetas de jugadores encima de la torre en col. derecha | 7 rectángulos `div` apilados (`min-h-[68px..76px]`, `~680px` alto) | 2–4 avatares en carriles (`getLaneOffsetPct`), sin sombra ni terraza real | Sin cámara; torre empujada bajo el pliegue (`y > 490px` desktop) | Sin variante `horizontal`: la torre queda al final del scroll móvil |

### Duplicación y Fragmentación Detectada
1. **Doble implementación de torre:** `TowerVisual.tsx` (3,707 líneas, con arquitectura SVG, clima, pináculos, pedestal, ventana deslizante y motor rAF) frente a `VersusMultiTowerVisual.tsx` (244 líneas de `div` rectangulares CSS planos).
2. **Doble presentación inicial:** `TopicIntroCover.tsx` (Clásico, Infinito, Supervivencia, Versus Local) frente a `VersusIntroStage.tsx` (Versus Online: tarjetas de jugadores + VS, sin mostrar la torre).
3. **Prototipo Lote V5 (`PrototypeSharedTower.tsx` / `AlternativeBPrototype.tsx`):** Demostró que `TowerVisual` puede alojar 2–4 avatares en carriles sin solapamiento sobre terrazas reales (`140px–188px`), confirmando que no hace falta un componente paralelo.

---

## 2. Auditoría Artística (1.2)

### Problemas Principales de las Torres Actuales
1. **Estructuras demasiado geométricas:** Cada piso de `TowerVisual` se construye con `<svg shapeRendering="crispEdges">` usando primitivas `<rect>` simples sobre un eje plano de `224px`. En `VersusMultiTowerVisual`, son directamente cajas CSS con `border-2`.
2. **Pisos como rectángulos independientes:** Existe un hueco explícito (`FLOOR_ROW_GAP_PX = 3`) entre piso y piso; la única unión es una espina trasera de `10px`, haciendo que los pisos parezcan tarjetas apiladas en lugar de un edificio continuo.
3. **Falta de continuidad arquitectónica y soporte:** Al ser cajas flotantes con cornisa superior (`10px`) + cámara (`38px`) + terraza (`8px`) + hueco (`3px`), no hay columnas maestras continuas, contrafuertes, escaleras, arcos de carga ni transición orgánica hacia la base.
4. **Escasa profundidad y materiales poco definidos:** `ChamberWallBackdrop` dibuja líneas de `1px` al `24%` de opacidad (`opacity-24`). No hay volumen tridimensional, sombras proyectadas por cornisas, oclusión ambiental ni texturas pixel art reales (madera vetada, piedra sillar, metal remachado).
5. **Falta de identidad temática estructural:** Aunque `towerThemes.ts` define 10 `TowerArchitecture`, todas comparten exactamente las mismas dimensiones (`[140, 148, 156, 164, 172, 180, 188]`, `38px` de altura) y la misma silueta piramidal escalonada. Cambiar de *One Piece* a *Naruto* o *Dragon Ball* cambia el tejado de `10px`, el pináculo de `16×10` y los colores, pero **no** la silueta ni la estructura constructiva.
6. **Brecha de calidad frente a personajes y fondos:** Los personajes (`64×96`, *Chibi JRPG V3.1*) y los fondos (`1376×768`, pixel art detallado) pertenecen a una generación artística de 16 bits muy superior a la torre SVG actual (ver `T0-DIRECCION-ARTISTICA.md`).
7. **Torre relegada en composición:** En gameplay desktop, la torre ocupa `230px` (`~18%` del viewport) en un lateral o columna estrecha, mientras los paneles de pregunta/selladas/roster dominan `> 75%` de la escena.

> **Conclusión clave:** El problema no es una limitación técnica del motor ni del navegador; es una decisión heredada de diseño donde la torre nació como un *widget* indicador de progreso lateral (`224px`) y no como el **escenario central del videojuego**.

---

## 3. Inventario de Recursos Gráficos Actuales (1.3)

| Categoría | Archivo / Ubicación | Formato y Resolución | Uso Actual | Calidad Observada |
|---|---|---|---|---|
| **Fondos de escena** | `src/assets/images/pixel_bg_title_1795609658394.{webp,jpg}` | WebP/JPG · `1376×768` | `PixelSceneBackdrop` (`variant="title"`) | **Alta** — Pixel art 16-bit nocturno coherente |
| **Fondos de escena** | `src/assets/images/pixel_bg_select_1795609660718.{webp,jpg}` | WebP/JPG · `1376×768` | `PixelSceneBackdrop` (`variant="select"`) | **Alta** — Pixel art 16-bit |
| **Fondos de escena** | `src/assets/images/pixel_bg_arena_1795609659778.{webp,jpg}` | WebP/JPG · `1376×768` | `PixelSceneBackdrop` (`variant="arena"`) en los 5 modos | **Alta** — Montañas, luna, tejados pagoda pixelados |
| **Atmósfera procedural** | `src/pixel/PixelSceneBackdrop.tsx` | Canvas `<canvas>` `320×180` | Estrellas, nubes y luciérnagas a ~4 FPS | **Alta** — Auténtica escala pixelada (`pixel-art`) |
| **Spritesheets Chibi** | `src/assets/avatars/{goku_saiyan,luffy_strawhat,naruto_uzumaki,sasuke_uchiha,vegeta_prince,zoro_santoryu}/spritesheet.png` | PNG RGBA · `512×384` (8×4 celdas de `64×96`, cuerpo visual `64px`) | `AvatarSprite.tsx` (`idle` 6f, `climb` 8f, `land` 4f, `victory` 6f) | **Muy Alta** — Referencia estética del juego (V3.1) |
| **Retratos Chibi** | `src/assets/avatars/*/portrait.png` | PNG RGBA | Tienda, intro, selección y HUD | **Muy Alta** |
| **Avatar Clásico** | `src/components/AvatarSprite.tsx` (`CLASSIC_*_FRAMES`) | Matrices ASCII `12×14` (`PixelSprite`) | Fallback y avatar inicial `classic_climber` | **Media** — Retro 8/16-bit minimalista |
| **Pináculos (Finials)** | `src/pixel/towerThemes.ts` (`FINIAL_MATRICES`, 36 tipos) | Matrices ASCII `16×10` (2 frames) | Cima de `TowerVisual.tsx` y `TopicIntroCover.tsx` | **Media-Baja** — Muy pequeños (`16×10`) para el peso de una torre |
| **Arquitectura de torre** | `src/components/TowerVisual.tsx` (`ArchitectureRoofBar`, `ChamberWallBackdrop`, `FloorTerracePlatform`, `ArchitecturePedestal`) | SVG `crispEdges` sobre grid `2px` | `TowerVisual.tsx` | **Baja-Media** — Geométrica, plana, sin volumen ni textura rica |
| **Iconos UI y Temas** | `src/pixel/PixelIcons.tsx`, `src/pixel/TopicPixelIcons.tsx` | Matrices `PixelSprite` | HUD, botones, medallas, sellos | **Alta** — Coherentes con UI RPG |
| **VFX de ascenso** | `src/components/AvatarAscentVfx.tsx` | SVG + partículas (`rubber-snap`, `ki-aura`, `blade-slash`, `chakra-smoke`, `sparks`) | Detrás del avatar durante `climb` | **Alta** — Bien integrado con `TowerVisual` |
| **Paleta y Estilos** | `src/pixel/palette.ts` (28 colores) y `src/index.css` | CSS tokens (`--px-*`, `rpg-panel-*`, `rpg-inset`, `rpg-btn-*`) | Toda la interfaz RPG | **Alta** — Identidad nocturna JRPG consolidada |
