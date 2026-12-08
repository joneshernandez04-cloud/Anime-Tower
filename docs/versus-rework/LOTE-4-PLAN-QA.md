# LOTE V4 — Plan de QA Integral y Pulido de Versus Online

**Fecha:** 2026-12-06  
**Alcance:** Estabilización y auditoría end-to-end de Versus Online (Lotes V2, V2.1 y V3) en entorno local.  
**Restricciones:** Sin nuevas funcionalidades, sin modificar reglas competitivas aprobadas, sin commits, push, migraciones, Neon ni Render.

---

## 1. Auditoría de Cobertura Actual (Fase 0)

### 1.1 Módulos inspeccionados
- Backend autoritativo: `src/server/versusMatchEngine.ts`, `src/server/versusQuestionProvider.ts`, `src/server/versusRanking.ts`, `src/server/roomManager.ts`, `src/server/createAppServer.ts`, `src/server/security/validators.ts`, `src/server/db/matchRepository.ts`.
- Contrato y cliente: `src/game/roomTypes.ts`, `src/services/roomClient.ts`.
- Interfaz visual: `src/components/OnlineRoomScreen.tsx`, `src/components/AvatarSprite.tsx`, y los 5 componentes de `src/components/versus-online/`.

### 1.2 Pruebas ya existentes (42 archivos, 263 tests)
| Archivo | Cobertura actual | Tipo |
|---|---|---|
| `tests/versusRanking.test.ts` (6 tests) | Casos A, B, C, D, E y reglas puras de Muerte Súbita | Unitario puro |
| `tests/versusQuestionProvider.test.ts` (6 tests) | Límites por piso (1–3, 4–7, 8–9, 10–15, 16+), descuento de alias, predicción 4–7, revalidación post-reveal, continuidad pisos 1–20, pre-carga Muerte Súbita | Unitario / Cola |
| `tests/versusMatchEngine.test.ts` (11 tests) | Reglas principales del motor con `MockSocket` en memoria y PGlite | Integración in-memory |
| `tests/lote3VersusOnlineUi.test.ts` (19 tests) | Renderizado SSR de los 5 componentes visuales, `AvatarSprite` `defeat`, contratos de integración en `OnlineRoomScreen`/`App` | Unitario UI (SSR) |
| `tests/serverIntegration.test.ts` | Servidor Express + `/ws/rooms` real (enfocado en API/Survival/salas generales) | Integración WS real |

### 1.3 Brechas detectadas para el Lote V4
1. **Falta de pruebas multicliente WebSocket reales para Versus Online** usando `createAnimeTowerServer` y clientes `ws` independientes en partidas completas de 2, 3 y 4 jugadores.
2. **Validación en red real del historial global de respuestas selladas** (3 jugadores con 3 respuestas distintas en la misma ronda, alias bloqueados en rondas futuras, no dependencia del anfitrión, intentos de manipulación por cliente).
3. **Resiliencia en red real de temporizadores y eventos fuera de orden** (`ping`/`pong`, envíos duplicados, `roundId` atrasados, validación Gemini tardía que no muta rondas cerradas).
4. **Ciclo de vida real de desconexiones/reconexiones WebSocket** (desconexión antes/después de responder, en `round_reveal`, en `podium`/revancha, reconexión tras eliminación, desconexión de anfitrión, expiración de sala, credenciales inválidas).
5. **Partidas consecutivas con revancha en la misma sala** verificando cero arrastre de `globalUsedAnswers`, preguntas, pisos, posiciones ni temporizadores.
6. **Inspección visual real en navegador (escritorio y móvil/tablet)** del flujo de Versus Online (Hub, Lobby 2–4, Intro, Arena, Revelación, Podio) y verificación de animaciones y responsive.

---

## 2. Matriz de Escenarios del Plan de QA

| Fase | Escenarios clave | Estrategia |
|---|---|---|
| **Fase 1** | Partidas completas de 2, 3 y 4 jugadores sobre `/ws/rooms`; igualdad exacta de `questionId`, `prompt`, `level`, `difficulty`, `trapTier`, `roundId` y `currentFloor` en todos los clientes | Automatizada WS multicliente (`tests/lote4VersusOnlineQa.test.ts`) |
| **Fase 2** | 3 jugadores con 3 respuestas válidas distintas en la misma ronda; agrupación canónica de alias; bloqueo global de entidades y alias en rondas posteriores; exclusión de respuestas incorrectas; independencia del anfitrión; rechazo de manipulación del cliente | Automatizada WS multicliente |
| **Fase 3** | Sincronización `ping`/`pong`; respuestas simultáneas; respuesta de ronda anterior ignorada; validación Gemini tardía que no altera ronda cerrada; mensajes duplicados sin doble ascenso; `round_reveal` con reloj en `0s` | Automatizada WS multicliente + verificación UI |
| **Fase 4** | Progresión integrada real de `VersusInfiniteQuestionQueue` (pisos 1–3, 4–6, 7, 8–9, 10–15, 16+), descuento global con alias, revalidación post-reveal, Muerte Súbita dificultad máxima, fallback transparente sin Gemini | Automatizada integración + cobertura V2.1 |
| **Fase 5** | Eliminación individual y simultánea; espectador y salida sin alterar posición; 3 fallan + 1 eliminado previo (3º empatado y 4º); 4 fallan en Ronda 1 (1º empatado sin ganador); Muerte Súbita solo con 2 activos que fallan (nunca 3 o 4), sin límite artificial | Automatizada WS multicliente |
| **Fase 6** | 10 escenarios de desconexión/reconexión real sobre WS: durante respuesta, tras respuesta aceptada, en reveal, reconexión en ronda activa, reconexión tras eliminación, desconexión de anfitrión, abandono voluntario, expiración de sala, credenciales inválidas, reconexión en podio/revancha | Automatizada WS multicliente |
| **Fase 7** | Flujo completo de revancha (voto parcial, timeout sin bloqueo indefinido, rechazo, salida desde podio) y 2 partidas completas consecutivas en la misma sala con estado reiniciado limpiamente | Automatizada WS multicliente |
| **Fase 8** | Inspección visual real en escritorio (1280×800) y móvil (390×844) con navegador real conectado al servidor local: Hub, Lobby 2–4, partida real de 2 jugadores en pestañas independientes (Intro, Arena, Revelación, Podio) | Inspección visual real vía navegador |
| **Fase 9** | Verificación de limpieza de timers/listeners al desmontar y tras abandonar sala, estabilidad en partidas largas sin fugas de memoria ni crecimiento anómalo | Automatizada + auditoría de código |
| **Fase 10** | Dos revisiones independientes: Revisor A (Ingeniería, Arquitectura y Seguridad) y Revisor B (QA y Experiencia de Juego) | Subagentes independientes |
| **Fase 11** | `npm run lint`, `npm test`, `npm run build` y auditoría de no regresión sobre Versus Local, Classic, Infinite, Survival, Avatares y Economía | Verificación integral final |
