# LOTE V4 — Resultados de QA Integral y Pulido de Versus Online

**Fecha:** 2026-12-06  
**Estado:** **APROBADO** (ambos revisores independientes emitieron veredicto final `APROBADO`)  
**Entorno:** Repositorio local (sin commits, sin push, sin migraciones, sin cambios en Neon ni despliegues en Render).

---

## 1. Resumen Ejecutivo de Verificación

| Verificación | Resultado |
| --- | --- |
| `npm run lint` (`tsc --noEmit`) | **OK (0 errores)** |
| `npm test` (`vitest run`) | **43/43 archivos · 275/275 pruebas pasando** |
| `npm run build` (`vite build`) | **OK (compilado en 580 ms)** |
| Pruebas multicliente WebSocket reales (`tests/lote4VersusOnlineQa.test.ts`) | **12/12 pasando** |
| Pruebas de UI / componentes (`tests/lote3VersusOnlineUi.test.ts`) | **19/19 pasando** |
| Pruebas de motor / cola / ranking (`versusMatchEngine`, `versusQuestionProvider`, `versusRanking`) | **23/23 pasando** |
| Inspección visual real en navegador (`http://localhost:3099`, `1280×800` y `390×844`) | **Completada (2 bugs visuales detectados y corregidos)** |
| **Revisor A (Ingeniería, Arquitectura y Seguridad)** | **`APROBADO`** (tras corregir 2 ALTOS, 3 MEDIOS y 1 BAJO) |
| **Revisor B (QA y Experiencia de Juego)** | **`APROBADO`** (0 críticos/altos/medios) |

---

## 2. Resultados por Fase y Escenario

| Fase | Escenarios probados | Resultado |
| --- | --- | --- |
| **Fase 1 — Partidas completas (2, 3 y 4 jugadores)** | Partidas completas sobre servidor Express + `/ws/rooms` real con 2, 3 y 4 clientes `ws` independientes: creación, preview HTTP (`maxPlayers: 4`), unión, inicio, `intro`, `round_open`, igualdad exacta de `questionId`/`prompt`/`level`/`difficulty`/`trapTier`/`roundId`/`currentFloor`, respuestas independientes, `round_reveal`, ascenso simultáneo, eliminación y `podium`. | **OK (3/3)** |
| **Fase 2 — Sistema global de respuestas selladas** | 3 jugadores envían 3 respuestas válidas distintas en Ronda 1 (sin bloquearse entre sí, con el anfitrión fallando para verificar independencia del host); respuestas incorrectas excluidas del historial global; agrupación canónica de alias (`Pain`/`nagato` -> `count: 2`); bloqueo global de las 3 entidades y sus alias en rondas posteriores (`duplicate`); rechazo de manipulación del payload cliente (`UNKNOWN_FIELD`). | **OK** |
| **Fase 3 — Temporizador y sincronización** | `ping`/`pong` con `serverNow`; envíos duplicados sin doble ascenso; respuesta con `roundId` atrasado rechazada (`ROUND_NOT_OPEN`); validación Gemini tardía que resuelve después del cierre de ronda no muta la ronda cerrada ni desbloquea validaciones de rondas siguientes; reloj congelado en `0s` durante `round_reveal`. | **OK** |
| **Fase 4 — Progresión y generación de preguntas** | Integración real con `VersusInfiniteQuestionQueue` en banco real (`naruto`, Pisos 1–4+ con prompts únicos e idénticos para todos los clientes), complementada con cobertura V2.1 (`versusQuestionProvider.test.ts`: pisos 1–3, 4–6 predictivo, 7 especial, 8–9, 10–15, 16+, descuento global con alias, revalidación post-reveal, Muerte Súbita dificultad máxima). | **OK** |
| **Fase 5 — Eliminaciones, empates y Muerte Súbita** | Caso C (3 activos fallan con 1 eliminado previo -> 3º compartido y 4º, sin Muerte Súbita); Caso D (4 fallan en Ronda 1 -> 1º compartido sin ganador individual, sin Muerte Súbita); salida voluntaria de espectador (`versus:spectate-leave`) conserva posición final; Muerte Súbita real con 2 activos que fallan (dificultad `Trampa extrema`, continúa cuando ambos aciertan o ambos fallan sin límite artificial, resuelve al acertar 1). | **OK (3/3)** |
| **Fase 6 — Desconexiones y reconexiones** | Desconexión tras respuesta aceptada (conservada y asciende); reconexión (`room:rejoin`) en ronda activa sin duplicar participantes ni reiniciar partida; reconexión tras eliminación (conserva estado `spectator`, `eliminatedAtRound` y piso); desconexión del anfitrión sin caerse la sala; rechazo de credenciales inválidas (`UNAUTHORIZED`) y sala expirada/inexistente (`NOT_FOUND`); reconexión durante `podium` incluso tras desconexión transitoria de todos los jugadores. | **OK** |
| **Fase 7 y 9 — Revancha, partidas consecutivas y limpieza** | Revancha parcial con 2 aceptando y 1 sin votar (arranca al vencer `rematchEndsAt` sin bloqueo indefinido); 2 partidas completas consecutivas en la misma sala con reinicio limpio de `globalUsedAnswers`, `roundId`, `currentFloor`, `reveal` y `placement`; limpieza total al salir (`getActiveRoomCount() === 0`). | **OK** |
| **Fase 8 — QA Visual y Responsive en navegador real** | Partida real de 2 jugadores en 2 pestañas independientes sobre `http://localhost:3099` en `1280×800` y `390×844` (Hub, Lobby 2–4, Intro 3s, Arena simultánea, feedback privado e input libre, Torre multijugador y Podio). `0` errores de consola y `0` fallos de red. | **OK (con 2 fixes visuales aplicados)** |

---

## 3. Diferencias de Comportamiento entre 2, 3 y 4 Jugadores

- **Lobby e Intro (`VersusIntroStage`):**
  - 2 jugadores: duelo 1v1 con tarjetas simétricas (`minmax(240px,320px)` a cada lado del emblema `VS`, sprites `76px`).
  - 3 y 4 jugadores: tarjeta local fija a la izquierda y grilla adaptable de 2 o 3 rivales a la derecha (`68px` / `60px`).
- **Torre multijugador (`VersusMultiTowerVisual`):**
  - 2 jugadores: carriles en `30%` y `70%` (`38px`).
  - 3 jugadores: carriles en `20%`, `50%` y `80%` (`34px`).
  - 4 jugadores: carriles en `14%`, `38%`, `62%` y `86%` (`30px`) dentro del área desplazada `pl-8 sm:pl-9` libre del badge `P{floorNum}`.
- **Reglas competitivas:**
  - Con 2 activos que fallan simultáneamente -> activa **Muerte Súbita** (dificultad máxima, abierta sin límite artificial).
  - Con 3 o 4 activos que fallan simultáneamente -> **NO** activa Muerte Súbita; finaliza en empate en la posición correspondiente (`3º (Empate)` o `1º (Empate)` sin ganador individual).

---

## 4. Problemas Detectados y Corregidos en Lote V4

### A. Hallazgos de Inspección Visual Real (Fase 8)
1. **Desbordamiento horizontal del botón `Salir` en móvil `390×844` (`src/components/versus-online/VersusArenaView.tsx`):** El header superaba los `390px` al mostrar el emblema completo junto al badge de temática y los 3 botones. Corregido ocultando el emblema compacto en `<sm`, aplicando `min-w-0 flex-1` + `truncate` al badge de temática y compactando espaciados; añadido `pb-12 sm:pb-6` en `<main>` para evitar roce con la etiqueta fija `v1.2.0` en móvil.
2. **Asimetría de tarjetas en 1v1 (`src/components/versus-online/VersusIntroStage.tsx`):** La tarjeta derecha ocupaba `1fr` (doble de ancho y menor altura que la local). Corregido usando grilla simétrica y mismas dimensiones de tarjeta/avatar cuando `opponents.length <= 1`.

### B. Hallazgos de Ingeniería y Seguridad (Revisor A — Fase 10)
3. **`[ALTO]` Abandono durante la fase `roulette` en Versus Online (`src/server/roomManager.ts`):** Caía en el flujo legacy 1v1 cuando `room.versusEngine === null`, abortando partidas de 3–4 jugadores o generando un `room.result` legacy incompatible con la votación de revancha. Corregido con manejo explícito de `mode === 'versus' && phase === 'roulette' && !versusEngine` (rebalancea y continúa si quedan `>= 2`; vuelve limpiamente a `lobby` si queda `< 2`).
4. **`[ALTO]` Carrera de validación Gemini tardía sobre `isValidatingCurrentRound` (`src/server/versusMatchEngine.ts`):** Una promesa Gemini rezagada de Ronda N limpiaba `player.isValidatingCurrentRound = false` en el guard de `STALE_VALIDATION`, pudiendo desbloquear prematuramente una validación activa en Ronda N+1. Corregido eliminando la mutación del objeto `player` dentro del guard obsoleto.
5. **`[MEDIO]` Autoridad en `room:return-lobby` (`src/server/roomManager.ts`):** El anfitrión podía abortar partidas en curso sin derrota ni persistencia. Restringido con `room:error` (`INVALID_ACTION`) cuando `room.phase !== 'finished'`.
6. **`[MEDIO]` Doble `broadcastState` y `room:state` previo a `room:joined` (`src/server/roomManager.ts`):** Corregido en `rejoinRoom`, `handleDisconnect` y `spectateLeaveVersus`.
7. **`[MEDIO]` Cierre inmediato de sala en `podium` ante desconexión transitoria (`src/server/versusMatchEngine.ts`):** Ahora `evaluateEarlyRematch()` solo cierra inmediatamente si todos los jugadores abandonaron explícitamente (`hasLeftSpectator`), permitiendo reconexión durante la ventana de `rematchTimer`.
8. **`[BAJO]` Limpieza de `socketMembership` y aviso `ROOM_EXPIRED` en `cleanupIdleRooms` (`src/server/roomManager.ts`):** Añadidos al expirar salas inactivas.

---

## 5. Escenarios No Probados Visualmente en Vivo y Mejoras Menores Pendientes

### Limitaciones de la inspección visual manual en navegador (documentadas explícitamente)
- La partida visual en navegador real (`http://localhost:3099`) se ejecutó con **2 jugadores** (2 pestañas independientes); los escenarios de **3 y 4 jugadores simultáneos**, **empate en podio** y **pulsación activa de Revancha** se validaron íntegramente mediante pruebas automatizadas multicliente WebSocket reales (`tests/lote4VersusOnlineQa.test.ts`) y renderizado SSR (`tests/lote3VersusOnlineUi.test.ts`), pero no fueron observados visualmente en vivo con 4 pestañas simultáneas.
- En viewport móvil `390×844` se inspeccionaron Lobby, Arena y Podio; el formulario inicial del Hub (crear/unirse) se verificó en `1280×800`.
- Los 6 spritesheets chibi aún utilizan el fallback visual de `defeat` (desaturado/oscurecido) a falta de una fila de frames de derrota dibujada en un lote de arte posterior.

### Mejoras menores no bloqueantes señaladas por Revisor B (`BAJO`)
- Auto-foco de escritorio (`focusAnswerInputIfDesktop`) al abrir una nueva ronda en `VersusArenaView.tsx` (actualmente se re-enfoca tras errores/duplicados).
- Micro-ajuste de copy del subtítulo general del Hub (`"(30s por turno)"` -> `"(30s por ronda/turno)"`).
- Micro-simetría de tamaño tipográfico (`text-sm` vs `text-xs`) del nombre del oponente en 1v1 en `VersusIntroStage.tsx`.

---

## 6. Veredictos de Revisores Independientes

- **Revisor A (Ingeniería, Arquitectura y Seguridad):** **`APROBADO`** — Verificó las 6 correcciones aplicadas en `roomManager.ts`, `versusMatchEngine.ts` y `tests/lote4VersusOnlineQa.test.ts`; 0 hallazgos críticos, altos ni medios pendientes.
- **Revisor B (QA y Experiencia de Juego):** **`APROBADO`** — Verificó el flujo completo de 2–4 jugadores, reglas competitivas, responsive y ausencia de regresiones; 0 hallazgos críticos, altos ni medios pendientes.

---

## 7. Confirmación de No Regresión

- **Versus Local** (`VersusSetupScreen.tsx`, `VersusPlayScreen.tsx`, `VersusResultsScreen.tsx`): **intacto**, sin modificaciones.
- **Modo Clásico** y **Modo Infinito**: **intactos**, todas sus pruebas en verde.
- **Supervivencia Online**: **intacto**, pruebas de `roomManager.test.ts` y `serverIntegration.test.ts` en verde.
- **Sistema de Avatares, Economía y Progresión**: **sin regresiones** (`etapa5Fase2PilotAvatar`, `avatarAssetsProduction`, `economyPersistence`, `economyApiAndSync`, `lote4EconomyUi`, `lote2mGoogleAuth` todos en verde).
