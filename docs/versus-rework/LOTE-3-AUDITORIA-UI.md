# ANIME TOWER — LOTE V3: AUDITORÍA DE INTERFAZ Y PLAN DE INTEGRACIÓN VISUAL DE VERSUS ONLINE

> **Alcance:** Exclusivo para la capa visual e integración cliente-servidor de **Versus Online (2 a 4 jugadores)** conectado al motor autoritativo de los Lotes V2 y V2.1.  
> **Restricción:** No modifica Versus Local, Clásico, Infinito, Supervivencia, motor de preguntas, clasificación, base de datos ni producción.

---

## 1. Arquitectura visual actual

- [`src/components/OnlineRoomScreen.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/OnlineRoomScreen.tsx) gestiona actualmente las 5 vistas de salas online: Hub (Crear/Unirse), Lobby, Ruleta, Intro (`TopicIntroCover`), Arena por turnos (`TowerVisual` único) y Resultados (`room:rematch` solo host).
- [`src/App.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/App.tsx) (L1077–1097) monta `OnlineRoomScreen` sin pasar `activeAvatarId`, por lo que al crear o unirse a una sala no se envía el avatar equipado del jugador.
- [`src/components/TowerVisual.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/TowerVisual.tsx) (L2159) deshabilita los avatares chibi cuando `!isSoloMode` y utiliza un único controlador `rAF` (`140 px` en Piso 7), siendo inadecuado para 2–4 avatares simultáneos sin superposición.

---

## 2. Componentes reutilizables

- [`src/components/AvatarSprite.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/AvatarSprite.tsx) y [`src/game/avatarCatalog.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/game/avatarCatalog.ts) — Render de los 7 avatares (`classic_climber` + 6 chibi `64x96`) con ciclos `idle`, `climb`, `land`, `victory`. *(Requiere extensión mínima opcional `defeat?` con fallback visual en `AvatarSprite`.)*
- [`src/components/AvatarAscentVfx.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/AvatarAscentVfx.tsx) — Efectos de ascenso por personaje.
- [`src/components/CountdownDisplay.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/CountdownDisplay.tsx) — `OnlineCountdownDisplay` sincronizado con `clockOffsetMs` y `serverNow`.
- [`src/pixel/towerThemes.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/pixel/towerThemes.ts), [`src/pixel/PixelSceneBackdrop.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/pixel/PixelSceneBackdrop.tsx), [`src/pixel/PixelIcons.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/pixel/PixelIcons.tsx), [`src/pixel/TopicPixelIcons.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/pixel/TopicPixelIcons.tsx) — Temas arquitectónicos, íconos y fondos pixel-art.
- [`src/game/survivalEngine.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/game/survivalEngine.ts) — `SURVIVAL_SEAT_META` para colores/insignias distintivas de los 4 asientos (`0..3`).
- [`src/services/roomClient.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/services/roomClient.ts) — `OnlineRoomClient` con reconexión exponencial, `clockOffsetMs`, `submitVersusAnswer`, `spectateLeaveVersus`, `voteVersusRematch`, `selectAvatar` y `onVersusAnswerFeedback`.

---

## 3. Componentes nuevos a crear (`src/components/versus-online/`)

1. **`VersusIntroStage.tsx`** (Fase 1): Presentación sincronizada de ~3 segundos (`introEndsAt` del servidor). Jugador local destacado a la izquierda y 1–3 rivales distribuidos a la derecha con avatar (`land` → `idle`), nombre e indicador de asiento. Responsivo en desktop y móvil.
2. **`VersusMultiTowerVisual.tsx`** (Fase 3): Torre multijugador compartida e infinita (ventana deslizante sin techo en Piso 7) para 2–4 avatares simultáneos en carriles horizontales dedicados por `slot` (`0..3`). Los ascensos solo ocurren cuando el servidor confirma `round_reveal` (`advancedPlayerIds`), deduplicados por `roundId` para evitar animaciones repetidas; los eliminados permanecen derrotados en su piso.
3. **`VersusSealedAnswersPanel.tsx`** (Fase 4): Resumen visual al cierre de ronda (`versus.reveal`). Muestra respuestas aceptadas agrupadas por entidad canónica (`sealedGroups`), jugadores sin respuesta (`noAnswerPlayerIds` → *"Sin respuesta"*), conteo de fallos (`wrongAttemptsByPlayerId`, nunca texto crudo de errores) y respuestas de referencia válidas (`validReferenceAnswers`).
4. **`VersusArenaView.tsx`** (Fases 2, 5 y 6): Interfaz de ronda simultánea dividida en (1) encabezado + pregunta compartida + `OnlineCountdownDisplay`, (2) `VersusMultiTowerVisual` + tira de estados por jugador (`Respondiendo`, `Respuesta aceptada`, `Eliminado`, `Espectador`), y (3) formulario de texto libre con reintentos, bloqueo tras acertar, feedback privado (`versus:answer-feedback`), banner discreto y minimizable de espectador (observar / salir) y banner diferenciado de Muerte Súbita controlado exclusivamente por `versus.isSuddenDeath`.
5. **`VersusPodiumView.tsx`** (Fase 7): Podio para 2–4 participantes con avatares (`victory` para ganador individual, `defeat` para el resto), soporte explícito de empates en 1º u otras posiciones sin inventar ganador, contador de revancha (`rematchEndsAt`) y botones **Revancha** (`versus:rematch-vote`) y **Salir** (`room:leave`).

---

## 4. Eventos y datos disponibles del servidor

| Fase / Evento | Fuente en cliente | Datos verificados |
| --- | --- | --- |
| Inicio / Intro (~3s) | `roomState.versus.matchPhase === 'intro'` | `introEndsAt`, `players[]` (con `avatarId`, `name`, `slot`) |
| Ronda abierta | `matchPhase === 'round_open'` | `roundId`, `currentFloor`, `currentQuestion` (`prompt`, `level`, `difficulty`, `trapTier`), `roundEndsAt`, `players[]` (`hasAnsweredCurrentRound`, `isValidatingCurrentRound`, `effectiveDeadlineAt`, `participationState`), `globalUsedAnswers` |
| Feedback privado de intento | `ServerRoomMessage` `versus:answer-feedback` | `roundId`, `status` (`accepted\|invalid\|duplicate\|error`), `message`, `canonicalAnswer?`, `points?` |
| Cierre y revelación | `matchPhase === 'round_reveal'` | `reveal` (`sealedGroups`, `noAnswerPlayerIds`, `wrongAttemptsByPlayerId`, `validReferenceAnswers`, `eliminatedPlayerIds`, `advancedPlayerIds`, `revealEndsAt`) |
| Muerte Súbita | `matchPhase === 'sudden_death'` / `isSuddenDeath === true` | `suddenDeathRound`, `currentQuestion.difficulty === 'Trampa extrema'` (sin límite de rondas) |
| Espectador | `localPlayer.participationState === 'eliminated' \| 'spectator'` | Deshabilita envío; permite `spectateLeaveVersus()` |
| Podio y Revancha | `matchPhase === 'podium'` | `players[]` (`placement`, `currentFloor`, `score`, `rematchVote`), `isTie`, `hasWinner`, `winnerPlayerIds`, `rematchEndsAt` |

---

## 5. Incompatibilidades detectadas y resolución mínima

1. **`OnlineRoomScreen` no enviaba `avatarId`:** Se pasará `activeAvatarId` desde `App.tsx` hacia `OnlineRoomScreen`, enviándolo en `createRoom` y `joinRoom`.
2. **Etiquetas de capacidad en Lobby (`OnlineRoomScreen.tsx`):** Mostraban `VERSUS (2)` y `maxPlayers = mode === 'versus' ? 2 : 4`. Se actualizará a `VERSUS (2–4)` y `maxPlayers = 4` (manteniendo Supervivencia intacto).
3. **Listener `onVersusAnswerFeedback` no suscrito:** Se conectará en `OnlineRoomScreen` limpiando el feedback al cambiar de `roundId`.
4. **Animación `defeat` ausente en `AvatarAnimationName`:** Se añadirá `'defeat'` opcional en `avatarCatalog.ts` + `CLASSIC_DEFEAT_FRAMES` y fallback visual grounded en `AvatarSprite.tsx`, sin alterar ningún spritesheet ni modo existente.
5. **No se requiere ningún cambio en `versusMatchEngine.ts` ni `versusQuestionProvider.ts`** — el contrato del servidor de V2/V2.1 ya expone todas las propiedades necesarias.

---

## 6. Plan de implementación

1. Extender `avatarCatalog.ts` y `AvatarSprite.tsx` con soporte opcional `defeat`.
2. Crear `VersusIntroStage.tsx`, `VersusMultiTowerVisual.tsx`, `VersusSealedAnswersPanel.tsx`, `VersusPodiumView.tsx` y `VersusArenaView.tsx`.
3. Integrar las vistas de Versus Online en `OnlineRoomScreen.tsx` (cuando `roomState.mode === 'versus' && roomState.versus`) y pasar `activeAvatarId` desde `App.tsx`.
4. Crear suite de pruebas de UI e integración (`tests/lote3VersusOnlineUi.test.tsx`), ejecutar `npm run lint`, `npm test` y `npm run build`.
5. Ejecutar dos revisiones independientes (Ingeniería/Seguridad y QA/Gameplay), corregir hallazgos críticos/altos y obtener aprobación final.
