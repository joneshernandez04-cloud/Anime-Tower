# Especificaciones Técnicas, Constantes y Reutilización — ANIME TOWER

## 1. Constantes métricas obligatorias (`src/game/towerSceneRegistry.ts`)

Reutiliza siempre las constantes exportadas por `src/game/towerSceneRegistry.ts`. Nunca crees copias locales ni ajustes `FLOOR_STEP` por torre:

| Constante | Valor real | Uso obligatorio |
| :--- | :---: | :--- |
| `FLOOR_STEP` | `76` | Distancia vertical universal en píxeles nativos entre dos superficies de aterrizaje consecutivas en **todas** las torres y modos. |
| `CLASSIC_TOWER_FLOOR_COUNT` | `7` | Exactamente 7 pisos jugables en modo Classic (excluyendo base y corona). |
| `TOWER_STAGE_WIDTH` | `264` | Ancho nativo del escenario de torre en píxeles. |
| `TOWER_STAGE_AXIS_X` | `132` | Eje horizontal central de la torre (`264 / 2`). |
| `CLASSIC_TOWER_HEIGHT` | `668` | Altura nativa del lienzo Classic. |
| `CLASSIC_FLOOR_FEET_Y` | `[576, 500, 424, 348, 272, 196, 120]` | Coordenadas Y exactas de pies para `P1`..`P7` en pasos de `76 px`. |
| `INFINITE_BASE_HEIGHT` | `100` | Altura de la base modular en modos infinitos (`*_inf_base.png`). |
| `INFINITE_MODULE_HEIGHT` | `88` | Altura de cada módulo repetible (`*_inf_mod_0..3.png`) para mantener `FLOOR_STEP = 76` sin cortes. |

### Regla de modos finitos vs. infinitos
- **Classic (`mode="classic"`):** 7 pisos jugables exactos + base + remate/cima.
- **Infinitos (`mode="infinite"`, usado en Infinite, Survival, Versus Local y Versus Online):** **sin cima accesible**. Se construyen mediante `infiniteBaseUrl` + módulos `infiniteModuleUrls` (`getInfiniteModuleIndexForFloor`) en ventana deslizante continua (`getInfiniteFloorFeetY`). Nunca estires una imagen estática ni repitas siempre los mismos 7 pisos como torre finita.

---

## 2. Personajes, anclajes y caso especial de Luffy

- **Celda estándar V3.1 (`AVATAR_CATALOG`):** `64 × 96 px` por fotograma (`frameWidth: 64`, `frameHeight: 96`, `anchor` en pies). Inspecciona `AvatarSprite.tsx` y `getAvatarDisplayMetrics` en `src/game/avatarCatalog.ts` antes de integrar o ajustar cualquier sprite.
- **No inventar anclajes ni escalar personajes arbitrariamente** para encajarlos en una plataforma defectuosa; la arquitectura de la torre se adapta a las métricas del avatar.
- **Caso especial — Escalada de Luffy (`LUFFY_CLIMB_40F_META`):**
  - Asset aprobado: `src/assets/towers/luffy_climb_40f.png`.
  - Dimensiones totales: `2560 × 192 px` (`40` fotogramas horizontales de `64 × 192 px`).
  - Anclaje de pies: `{ x: 32, y: 187 }` (`anchorX: 32`, `anchorY: 187`).
  - **Reglas anatómicas y de encuadre:** conserva exactamente sus **dos brazos originales** (prohibido añadir un tercer brazo), sus manos permanecen sujetas a la plataforma superior hasta que el cuerpo supera la plataforma, y el **sombrero nunca debe quedar recortado**.

---

## 3. Presentación cinematográfica compartida (`CINEMATIC_INTRO_TIMINGS`)

Todos los modos comparten `TowerCinematicIntro.tsx` (sincronizado en Versus Online con `introEndsAt`, `syncEndsAtMs`, `clockOffsetMs` y `6_220 ms` en `roomManager.ts`):

- **Separación estricta de títulos en la intro cinematográfica (`TowerCinematicIntro.tsx` + `TopicIntroCover.tsx`):**
  - **Portada temática (`TopicIntroCover.tsx`, `coverMs = 3000`):** muestra **exclusivamente el nombre de la temática** (ej. *Naruto*, *One Piece*, *Dragon Ball*) de forma **inmediata y sin animación de entrada**, junto con los `1–4` participantes y sus avatares reales. **Nunca** muestra el nombre de la torre.
  - **Título de la torre (`TowerCinematicIntro.tsx`, tras abrir los paneles):** cuando termina la portada y se abren las puertas (`opening` / `full`), aparece **el nombre de la torre** (ej. `ANIME TOWER`, `Konoha`, `Mástil Sunny`) arriba sobre la cima (`top: 6.8%`), sin caja ni tarjeta (`fontSize: clamp(24px, 3.6vw, 44px)`, `#FFF7DF` con contorno `#080B16`, rombos laterales y línea ornamental), con difuminado de entrada de `1000 ms` (`cubic-bezier(0.37, 0, 0.63, 1)`) y salida temática (`wind-mist` / `sea-breeze`) antes del zoom y `¡COMIENCEN!`.
- **Apertura desde el centro (`coverSplitOpenMs = 750`):** dos paneles izquierdo/derecho descubren directamente la `TowerScene` debajo sin pantalla negra.
- **Torre completa → Zoom (`zoomMs = 920`) → `¡COMIENCEN!` (`startBannerMs = 1050`) → Pregunta 1.**
- No reproducir introducciones completas entre rondas.

---

## 4. Componentes y archivos que deben reutilizarse e inspeccionarse

Antes de editar o añadir una torre, inspecciona el estado actual en el repositorio:
- Escena compartida y sombras duales ancladas: `src/components/tower/TowerScene.tsx`
- Registro de temáticas, métricas y assets: `src/game/towerSceneRegistry.ts`
- Intro cinematográfica y portada: `src/components/tower/TowerCinematicIntro.tsx`, `src/components/TopicIntroCover.tsx`
- Panel de respuestas selladas: `src/components/tower/TowerSealedAnswersWidget.tsx`
- Teclado móvil (`visualViewport`): `src/hooks/useMobileKeyboardViewport.ts`
- Catálogo y métricas de avatares: `src/game/avatarCatalog.ts`, `src/components/AvatarSprite.tsx`
- Assets Diorama V2 aprobados: `src/assets/towers/`
- Referencia histórica de diseño y QA: `docs/tower-redesign/`
- Puente legacy (solo compatibilidad): `src/components/TowerVisual.tsx` (no usar en nuevas torres ni resultados).
