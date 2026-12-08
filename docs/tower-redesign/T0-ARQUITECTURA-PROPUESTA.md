# LOTE T0 — Arquitectura Técnica Futura Compartida

**Fecha:** 2026-12-07  
**Objetivo:** Unificar los 5 modos de juego bajo un mismo sistema visual de torres, cámara y secuencia cinematográfica, conservando lo que ya funciona bien en `TowerVisual.tsx` y los motores de partida.

---

## 1. Separación de Responsabilidades (13 Capas del Sistema)

| # | Capa | Responsabilidad | Ubicación Propuesta |
|---|---|---|---|
| 1 | **Estructura arquitectónica** | Geometría continua de torre (base, cuerpo, pisos, terrazas, coronación, anclajes `feetY` y carriles `1..4`) | `src/tower/TowerMonument.tsx` (evolución de `TowerVisual`) |
| 2 | **Configuración temática** | Mapeo de las 36 temáticas a arquetipo, silueta, adornos, clima y localización | `src/pixel/towerThemes.ts` (ampliado) |
| 3 | **Recursos gráficos** | Tilesets/spritesheets PNG pixel art por arquetipo + pináculos + VFX | `src/assets/towers/<archetype>/` |
| 4 | **Materiales y paletas** | Rampas hue-shifted de 3–4 tonos por material compatibles con `PIXEL_PALETTE` | `src/pixel/palette.ts` + tokens por arquetipo |
| 5 | **Localización ambiental** | Cielo, horizonte, terreno de anclaje, edificios/vegetación y luz ambiental (Fase posterior) | `src/tower/LocationStage.tsx` (evolución de `PixelSceneBackdrop`) |
| 6 | **Personajes** | Render `AvatarSprite` (`64×96` V3.1 o clásico `12×14`), carriles no solapados y estado (`idle`/`climb`/`land`/`victory`/`defeat`) | `src/components/AvatarSprite.tsx` (conservar) |
| 7 | **Cámara 2D** | Transformación GPU (`scale`, `translateY`, paralaje por capa) sin reflow | `src/tower/TowerCameraRig.tsx` (`motion/react`) |
| 8 | **Capas de escena** | Orden Z estricto: Fondo → Torre trasera → Personajes/VFX → Barandillas primer plano → Scrim → HUD | `src/tower/TowerStageScene.tsx` |
| 9 | **Iluminación** | Scrim dinámico de oscurecimiento (`0%` en ascenso/intro, `~55%` en pregunta) + luces por piso | `src/tower/StageLightingOverlay.tsx` |
| 10 | **Paneles de interfaz** | Pregunta central, reloj, input, feedback, `SELLADAS` y roster compacto sobre el escenario oscurecido | `src/components/GamePlayScreen.tsx`, `VersusArenaView.tsx`, etc. |
| 11 | **Animaciones** | Motor rAF determinista de ascenso (`advanceAscentElapsedMs`, `footLiftNativePx`, `AvatarAscentVfx`) | `src/tower/ascentEngine.ts` (extraído de `TowerVisual`) |
| 12 | **Secuencias cinematográficas** | Máquina de estados visuales derivada del estado de juego y reloj sincronizado | `src/tower/useCinematicSequence.ts` |
| 13 | **Estados de juego** | Lógica competitiva, timers autoritativos, validación y puntuación (sin cambios en reglas) | `src/server/versusMatchEngine.ts`, `GamePlayScreen.tsx`, etc. |

---

## 2. Qué Conservar y Qué Evolucionar de `TowerVisual.tsx`

| Aspecto de `TowerVisual.tsx` | Decisión | Motivo |
|---|---|---|
| **Motor rAF de trayectoria (`advanceAscentElapsedMs`, `sampleAscentFrame`)** | **EVOLUCIONAR A MULTI-SESIÓN** | Conservar la matemática determinista (`MAX_ASCENT_FRAME_DELTA_MS = 50`, `footLiftNativePx`, `reducedMotion`), pero migrar de una sola `ascentSessionRef` a un **mapa de sesiones rAF concurrentes por `playerId`** (`Map<string, AscentSession>`) y un modelo unificado `TowerParticipant[]` (`floor`, `laneIndex`, `state`) |
| **Sistema VFX (`AvatarAscentVfx`, `AvatarAscentTetherSvg`)** | **CONSERVAR (POR CARRIL)** | Renderiza detrás de cada sprite independiente con perfiles únicos por personaje |
| **Ventana deslizante infinita (`> 7` pisos)** | **CONSERVAR** | Resuelve altura infinita manteniendo 7 pisos visibles alrededor del jugador líder |
| **Cálculo de carriles (validado en `PrototypeSharedTower.tsx`)** | **INTEGRAR NATIVAMENTE** | Permite 1–4 avatares simultáneos sin solapamiento, eliminando `VersusMultiTowerVisual.tsx` |
| **Variante `TowerVisual variant="horizontal"`** | **DEPRECAR** | Sustituida en móvil (`< 1024px`) por la torre vertical única con encuadre de cámara por punto focal y precarga de arquetipo al entrar a ruleta/sala |
| **Subcomponentes SVG `rect` (`ArchitectureRoofBar`, `ChamberWallBackdrop`, `FloorTerracePlatform`)** | **EVOLUCIONAR / REEMPLAZAR** | Sustituir geometría plana de rectángulos con gap de `3px` por piezas pixel art PNG continuas sin huecos y con volumen 16-bit |
| **Tamaño fijo lateral (`224px`) y ausencia de cámara** | **EVOLUCIONAR** | Pasar a escenario escalable con `TowerCameraRig` (vista completa `1.0×` en intro + zoom `1.5×/2.0×` al piso activo en el tercio superior visible) |

---

## 3. Sistema de Estados Cinematográficos y Traducción por Modo

La capa visual **consume** el estado autoritativo del juego; nunca lo modifica ni retiene timers competitivos:

| Estado Visual | Clásico / Infinito / Supervivencia / Versus Local | Versus Online (`VersusMatchPhase`) |
|---|---|---|
| `tower_intro` | `phase === 'intro'` (sustituye `TopicIntroCover` opaco por torre viva) | `matchPhase === 'intro'` (primeros ~65% de `introEndsAt`; salto directo si `< 750ms`) |
| `camera_zoom` | Últimos ~750ms de `intro` (acercamiento al Piso 1 / punto de partida) | Últimos ~35% de `introEndsAt` (derivado de `clockOffsetMs`) |
| `roulette_focus` | `phase === 'roulette'` (Supervivencia: ruleta sobre fondo; precarga arquetipo elegido) | N/A (`OnlineRoomPhase === 'roulette'` en sala previa) |
| `handoff_focus` | `phase === 'handoff'` (Supervivencia / Versus Local: torre visible con foco al jugador entrante) | N/A |
| `round_announcement` | Primeros ~500ms al entrar a `playing` (banner «RONDA N / PISO N», `pointer-events: none`) | Inicio de `round_open` / `sudden_death` (`~500ms` no bloqueante) |
| `question_active` | `phase === 'playing'` (escena oscurecida, pregunta central activa) | `matchPhase === 'round_open'` o `'sudden_death'` |
| `answer_resolved` | Respuesta aceptada; se retira el panel de pregunta | `matchPhase === 'round_reveal'` (coreografía dividida en `4,000 ms`) |
| `tower_climb` | `ascendingLevel !== null` (escena iluminada 100% + ascenso rAF) | `matchPhase === 'round_reveal'` (`0–1.4s` cuando `advancedPlayerIds.length > 0`) |
| `next_round_transition` | `land` completado → oscurece para siguiente pregunta o `handoff` | Fin de `round_reveal` (`1.4–4.0s` lectura de `VersusSealedAnswersPanel`) → `round_open` |
| `match_podium` | Pantalla de resultados finales con cima celebrada | `matchPhase === 'podium'` o `'closed'` |

---

## 4. Diagrama de Arquitectura Compartida

```mermaid
flowchart TB
    subgraph GameLogic["Motores de Juego (Sin cambios de reglas)"]
        L1["Clásico / Infinito (GamePlayScreen)"]
        L2["Supervivencia / Versus Local"]
        L3["Versus Online (versusMatchEngine + clockOffsetMs)"]
    end

    subgraph CinematicAdapter["Capa Adaptadora Visual"]
        CS["useCinematicSequence (estados visuales)"]
        AD["TowerParticipantsAdapter (1 a 4 avatares + carriles)"]
    end

    subgraph SharedScene["Escena Compartida de Torre"]
        CAM["TowerCameraRig (zoom + paneo + paralaje)"]
        LOC["LocationStage (cielo + entorno futuro)"]
        MON["TowerMonument (arquitectura continua 16-bit + ventana >7)"]
        CHR["AvatarSprite + AvatarAscentVfx"]
        LIT["StageLightingOverlay (dimming dinámico)"]
    end

    subgraph HUD["Interfaz Contextual"]
        QHUD["Pregunta Central + Reloj + Input"]
        SIDE["Selladas + Roster Compacto"]
    end

    L1 --> CS
    L2 --> CS
    L3 --> CS
    L1 --> AD
    L2 --> AD
    L3 --> AD
    CS --> CAM
    CS --> LIT
    CAM --> LOC
    CAM --> MON
    AD --> CHR
    MON --> CHR
    LIT --> QHUD
    LIT --> SIDE
```

---

## 5. Diagrama de Secuencia Cinematográfica (Ronda Tipo)

```mermaid
sequenceDiagram
    participant Engine as Motor de Partida (Local / Server)
    participant Seq as useCinematicSequence
    participant Cam as TowerCameraRig + Lighting
    participant Tower as TowerMonument + Avatars
    participant HUD as QuestionHUD

    Engine->>Seq: phase = intro (introEndsAt)
    Seq->>Cam: zoom = 1.0, dim = 0%
    Cam->>Tower: Mostrar torre completa + participantes en base
    Note over Seq,Cam: Últimos 800ms de intro
    Seq->>Cam: zoom -> 1.65 (foco en Piso 1)

    Engine->>Seq: phase = playing / round_open
    Seq->>Cam: dim -> 55% (escena oscurecida)
    Seq->>HUD: Mostrar "RONDA 1" -> Pregunta central (torre visible detrás)

    Engine->>Seq: Respuesta aceptada / round_reveal (advancedPlayerIds)
    Seq->>HUD: Ocultar panel de pregunta
    Seq->>Cam: dim -> 0% (escena iluminada 100%)
    Seq->>Tower: Ejecutar climb + AvatarAscentVfx + desplazamiento cámara
    Tower-->>Seq: land completado
    Seq->>Cam: dim -> 55% para siguiente ronda
```
