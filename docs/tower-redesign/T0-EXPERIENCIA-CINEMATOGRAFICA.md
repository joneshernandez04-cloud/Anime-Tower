# LOTE T0 — Experiencia Cinematográfica de la Partida

**Fecha:** 2026-12-07  
**Alcance:** Diseño conceptual y viabilidad técnica de la secuencia cinematográfica común a los 5 modos (sin implementación en T0).

---

## 1. Principio Rector

La torre deja de ser un indicador lateral estático para convertirse en el **escenario central** de toda la partida. La secuencia debe ser **única en su lenguaje** y **adaptable** en número de personajes y reglas a:
- **Clásico** (1 jugador, 7 niveles)
- **Infinito** (1 jugador, pisos `1..N` con ventana deslizante)
- **Supervivencia** (2–4 jugadores por turnos con vidas)
- **Versus Local** (2 bandos por turnos)
- **Versus Online** (2–4 jugadores simultáneos sincronizados por servidor)

---

## 2. Flujo Cinematográfico Unificado (Ciclo Completo)

```
[1. TORRE COMPLETA]
        │  (1.5s–2.2s: plano general centrado, clima y pináculo activos)
        ▼
[2. ZOOM AL PUNTO DE PARTIDA]
        │  (0.7s–0.9s: paneo + zoom suave hacia la base / piso inicial y avatares)
        ▼
[3. ESCENA OSCURECIDA + RONDA Y PREGUNTA] ◄──────────────────────────┐
        │  (Brillo/opacidad reducidos en torre/avatares;              │
        │   anuncio "RONDA N" en centro -> entra pregunta central)    │
        ▼                                                             │
[4. RESOLUCIÓN DE RESPUESTA]                                          │
        │  (Se retira el panel de pregunta)                           │
        ▼                                                             │
[5. ESCENA ILUMINADA + ASCENSO]                                       │
        │  (Torre recupera 100% luz; animación climb + VFX +          │
        │   desplazamiento de cámara al piso destino)                 │
        ▼                                                             │
[6. ASENTAMIENTO Y TRANSICIÓN] ───────────────────────────────────────┘
           (Land pose -> oscurece de nuevo -> siguiente ronda/pregunta)
```

### Detalle por Fase

1. **Presentación inicial (`tower_intro`):**
   - La torre completa aparece **centrada en pantalla** (ocupando ~60–75% de la altura útil del viewport), sobre su fondo atmosférico y con su título/temática.
   - Sustituye o unifica la función actual de `TopicIntroCover.tsx` y `VersusIntroStage.tsx`: en lugar de tarjetas aisladas sin torre, la torre **es** la portada viva.
   - En modos multijugador (Versus Online, Supervivencia, Versus Local), los participantes ya aparecen formados en la base/pedestal.
2. **Acercamiento al punto de partida (`camera_zoom`):**
   - La cámara virtual 2D realiza un *ease-in-out* por punto focal (`translate(viewportCenterX, focalTargetY) scale(zoom) translate(-towerAxisX, -floorFocusY)`) desde la vista completa (`zoom = 1.0`) hasta el encuadre cercano (`1.5×` o `2.0×` según viewport, usando escalas limpias en reposo para evitar *mixels* y *shimmering* sobre el pixel art).
   - **Encuadre vertical descentrado:** En `question_active`, `focalTargetY` sitúa el piso activo y sus avatares en el **tercio superior visible** (encima del diálogo de pregunta, nunca centrados detrás de él).
3. **Presentación de ronda y pregunta (`round_announcement` → `question_active`):**
   - La torre y los personajes **permanecen visibles en el centro detrás de la interfaz** (no se sustituyen por un modal opaco).
   - Se aplica un *dimming* compositor-only mediante `LightingScrimLayer` (`opacity` sobre `#080B16` entre `0%` y `~52%`, **sin** `filter: brightness()` animado para no penalizar GPUs móviles), acompañado de una viñeta suave o foco emisivo que mantiene legible el piso activo y los avatares.
   - Aparece el cartel central **«RONDA N»** (`pointer-events: none`, no bloquea foco ni entrada de texto cuando `roundEndsAt` ya está activo) y da paso inmediato al diálogo central de pregunta + reloj + input libre.
   - En desktop (`1280×800`), los paneles secundarios (`SELLADAS`, roster) se ubican en los márgenes sin tapar el núcleo central. En móvil (`390×844`) con teclado abierto (`--vv-keyboard-inset`), `SELLADAS` y el roster se colapsan a chips/drawer desplegable para reservar el tercio superior visible al piso activo (integrando `useMobileKeyboardViewport` también en `VersusArenaView.tsx`).
4. **Respuesta y ascenso (`answer_resolved` → `tower_climb`):**
   - Al confirmarse el avance (local o por `round_reveal` del servidor en Online):
     1. El panel de pregunta se repliega/desvanece (`180–220 ms`).
     2. La iluminación de la torre vuelve al `100%` (scrim `opacity -> 0`).
     3. Los personajes que avanzan ejecutan concurrentemente su secuencia `anticipation → climb + AvatarAscentVfx → land` hacia el piso superior.
     4. Si la cámara sigue a la altura actual (pisos `> 4` o Infinito), realiza un paneo vertical suave acompañando el ascenso.
   - **Coreografía dividida en `round_reveal` de Versus Online (`4,000 ms` autoritativos):**
     - Si `advancedPlayerIds.length > 0`: `0–1.4s` ascenso iluminado en torre (con resumen compacto de ronda en borde inferior sin tapar los carriles); `1.4s–4.0s` foco en `VersusSealedAnswersPanel` para lectura clara de sellos y errores antes de la siguiente ronda.
     - Si `advancedPlayerIds.length === 0` (nadie sube): transición directa e inmediata a `VersusSealedAnswersPanel`.
5. **Siguiente ronda (`next_round_transition`):**
   - Al finalizar `land` (~250 ms), el escenario vuelve a atenuarse suavemente y emerge el anuncio de la siguiente ronda y su pregunta.

---

## 3. Adaptación entre Modos Sin Alterar Reglas de Juego

| Modo | Comportamiento de la Secuencia | Regla de Autoridad |
|---|---|---|
| **Clásico (7 niveles)** | 1 personaje asciende del Piso 1 al 7. En error/timeout no hay ascenso; en Piso 7 culmina en `victory` en la cima | Motor local `GamePlayScreen` |
| **Infinito** | 1 personaje. A partir del Piso 5–7 la cámara/ventana deslizante acompaña verticalmente sin límite de altura | Motor local `GamePlayScreen` + `infiniteEngine` |
| **Supervivencia** | 2–4 participantes visibles; cuando cambia la temática por ruleta (`SurvivalRouletteStage`), se presenta la nueva torre; en `handoff`, la cámara encuadra al jugador entrante | Motor local `SurvivalPlayScreen` |
| **Versus Local** | 2 bandos (Rojo/Azul) visibles en carriles o terrazas opuestas; el turno activo tiene foco visual; `handoff` no oculta la torre | Motor local `VersusPlayScreen` |
| **Versus Online** | **Crítico:** En `round_open`, si un jugador responde bien, recibe feedback privado *sin* activar el ascenso aún. El ascenso cinematográfico (`tower_climb`) se dispara **únicamente** cuando el servidor emite `matchPhase === 'round_reveal'` con `reveal.advancedPlayerIds` | **100% autoritativo del servidor** (`versusMatchEngine.ts` / `roomTypes.ts`). Las animaciones nunca bloquean ni extienden los timers del servidor |

---

## 4. Investigación Técnica con el Stack Actual

1. **Cámara 2D (Zoom + Paneo):**
   - **Tecnología existente:** `motion` (`^12.23.24`, ya instalado en `package.json`) + CSS `transform: translate3d(x, y, 0) scale(s)` con `transform-origin: center bottom` (o punto de anclaje calculado).
   - **Ventaja:** Aceleración GPU compositor-only (`transform` + `opacity`), sin reflows de DOM. Para conservar nitidez pixel art durante el zoom, mantener `image-rendering: pixelated` en sprites/canvases y usar escalas limpias siempre que sea posible.
2. **Capas e Iluminación / Oscurecimiento:**
   - **Capas:**
     1. `BackdropLayer` (cielo/localización — zoom `0.15×` paralaje).
     2. `TowerStageLayer` (torre + avatares + VFX — zoom `1.0×`).
     3. `LightingScrimLayer` (oscurecimiento dinámico entre `0%` en `tower_intro`/`tower_climb` y `~55%` en `question_active`).
     4. `CinematicBannerLayer` («RONDA N»).
     5. `QuestionHudLayer` (pregunta, reloj, input, feedback).
   - **Nota de contraste (WCAG AA):** El oscurecimiento de la capa 3 garantiza que el texto de la pregunta central sea 100% legible aunque detrás haya colores vivos de la torre.
3. **Sincronización Multijugador y Animaciones Interrumpidas:**
   - En Versus Online, `introEndsAt` (~3s) y `revealEndsAt` (~4s) son deadlines del servidor. La secuencia visual debe **derivarse del reloj sincronizado (`clockOffsetMs`)**: si un jugador reconecta tarde en medio de `intro` (ej. `< 750ms` restantes) o `round_reveal`, salta directamente al estado asentado sin reproducir animaciones recortadas.
   - Si el servidor pasa a `round_open` antes de que termine un *bounce* decorativo, la capa visual aborta limpiamente la cola de transición y pasa a `question_active`.
4. **Adaptación Responsive:**
   - **Desktop (`>= 1024px`):** Torre centrada horizontalmente; en `question_active`, el piso activo se encuadra en el tercio superior visible y el diálogo central flota en la mitad inferior (`max-w-2xl`), dejando visibles la cima, el piso activo y los flancos.
   - **Móvil (`< 1024px`):** Se **depreca `variant="horizontal"`** en favor de la torre vertical con cámara enfocada. Con teclado virtual abierto (`useMobileKeyboardViewport` / `--vv-keyboard-inset`), el piso activo sube al tercio superior visible y `SELLADAS`/roster pasan a chips/drawer colapsable.
5. **Preferencias de Movimiento Reducido (`prefers-reduced-motion: reduce`):**
   - Desactivar zoom continuo y paneos largos: `tower_intro → camera_zoom` y el desplazamiento de ventana en pisos `> 7` se resuelven mediante fundido rápido (`opacity` en `150ms`).
   - Suprimir `useShakeAnimation` y partículas de estallido de `AvatarAscentVfx`, usando el modo `reducedMotion` ya existente en `TowerVisual.tsx` (deslizamiento calmo).
