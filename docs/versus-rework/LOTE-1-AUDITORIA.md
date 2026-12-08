# ANIME TOWER — LOTE V1: AUDITORÍA Y ARQUITECTURA DEL REWORK DE VERSUS

> **Estado del documento:** Lote V1 — Auditoría, diagnóstico, diseño técnico-funcional y revisión independiente (Técnica + QA/Gameplay).  
> **Alcance:** Exclusivo para el modo **Versus Online (2 a 4 jugadores)**. No modifica código de producción, base de datos, sprites ni los modos Clásico, Infinito, Supervivencia o Versus Local.

---

## 1. Diagnóstico de la implementación actual

### 1.1 Panorama general: dos modos Versus coexistentes

El repositorio contiene actualmente **dos implementaciones separadas** bajo el nombre "Versus":

1. **Versus Local ("Rojo vs Azul")** — [`src/components/VersusSetupScreen.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/VersusSetupScreen.tsx), [`src/components/VersusPlayScreen.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/VersusPlayScreen.tsx), [`src/components/VersusResultsScreen.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/VersusResultsScreen.tsx):
   - Duelo pass-and-play en un solo dispositivo entre 2 equipos locales (`red` y `blue`).
   - Lógica en cliente (con llamadas HTTP a `/api/validate-answer` y `/api/infinite-next`), pantalla de `handoff` entre turnos y marcador local en `localStorage`.
   - **Decisión:** Permanece intacto y fuera del alcance de este rework.

2. **Versus Online (Salas WebSocket)** — [`src/components/OnlineRoomScreen.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/OnlineRoomScreen.tsx), [`src/services/roomClient.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/services/roomClient.ts), [`src/server/roomManager.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/server/roomManager.ts):
   - Limitado estrictamente a **2 jugadores** (`getMaxPlayersForMode('versus') === 2` en `roomManager.ts:160`), asignando `team: 'red' | 'blue'` y nombres por defecto `'Equipo Rojo'` / `'Equipo Azul'`.
   - Mecánica **por turnos alternos** (`activePlayerId`) sobre **una única torre compartida** (`activeFloorNumber`).
   - Preguntas de **texto libre** (`TowerQuestion`) validadas por `validateAnswerWithAI` + `matcher.ts`, con historial de respuestas bloqueadas (`usedAnswers`).
   - El jugador activo puede fallar múltiples veces dentro de sus 30s; solo pierde por **timeout**, **rendición (`room:forfeit`)** o **abandono explícito** (`removePlayerFromRoom` en `roomManager.ts:1598` termina la partida inmediatamente si cualquiera sale). No existe eliminación por fallo inmediato ni muerte súbita.

### 1.2 Qué lógica corre en el servidor vs. qué depende del cliente

| Área | Estado actual | Veredicto |
| --- | --- | --- |
| **Salas, turnos, reloj y validación** | Ejecutado en `RoomManager` (servidor). Mantiene `turnEndsAt`, valida `playerToken` con `safeSecretEquals` y vincula `player.socket === socket`. | **Autoritativo en servidor** (sólido). |
| **Sincronización de reloj** | `OnlineRoomClient` calcula `clockOffsetMs = serverNow - Date.now()` en `pong`, `room:joined` y `room:state`. | **Reutilizable** para UI; expiración es 100% del servidor. |
| **Persistencia de partidas** | `RoomManager.emitMatchFinished` llama `MatchRepository.recordServerVerifiedMatch` (`verification_source = 'server_verified'`), actualizando `matches`, `match_participants`, `player_stats`, `player_topic_stats` y `progressionRepo`. | **Autoritativo en servidor** (sólido, requiere archivo de participantes para `eliminated_left`). |
| **Avatares del jugador** | `useAvatarSelection` y `usePlayerEconomy` viven en cliente/REST; `OnlineRoomPlayer` **no tiene `avatarId`** y `createAppServer.ts` no pasa `economyRepo` a `RoomManager`. | **Brecha crítica**: requiere envío y validación de propiedad en servidor (`economyRepo`). |
| **Render de avatares en torre** | `TowerVisual.tsx:2159` deshabilita avatares chibi cuando `!isSoloMode` y usa un único controlador `rAF` (`climberNodeRef`). Su geometría (`140px` en Piso 7, `~44px` en móvil horizontal) no admite 4 chibis. | **Brecha**: requiere componente dedicado `VersusMultiTowerVisual.tsx`. |
| **Revancha (`room:rematch`)** | En `createAppServer.ts:986`, `room:rematch` simplemente llama `roomManager.startMatch(msg, ws)` (solo host). | **Brecha**: reemplazar por votación `versus:rematch-vote` con timeout. |

### 1.3 Brechas críticas detectadas en preguntas y progresión por pisos

1. **Formato de preguntas (Texto libre vs. Opción múltiple):**
   - `TowerQuestion` ([`src/game/types.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/game/types.ts)) y [`src/game/questionBank.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/game/questionBank.ts) contienen preguntas **abiertas** (*"Menciona un..."*) con 5–15 `knownAnswers` válidas y sin distractores.
   - No es seguro inyectar distractores al azar sobre prompts abiertos porque podrían coincidir con otra respuesta válida.
   - **Decisión:** El nuevo Versus requiere un servicio dedicado (`versusQuestionService.ts`) de **opción múltiple de respuesta única (4 opciones: A/B/C/D)** con validación anti-colisión contra `knownAnswers`/aliases y barajado con `crypto.randomInt` en el servidor.
2. **Aclaración: "Pisos distintos" vs. "Eliminación inmediata":**
   - Bajo las reglas definidas (*"Una respuesta incorrecta elimina al jugador"*), **todos los jugadores `active` siempre están en el mismo piso** (`currentFloor === roundNumber`), mientras que los jugadores **eliminados** permanecen congelados en el piso donde cayeron.
   - Por tanto, en cada ronda estándar todos los jugadores `active` reciben la **misma pregunta** (correspondiente al piso actual) y sus sellos se agrupan naturalmente por opción elegida.
   - Aun así, el protocolo de datos (`VersusQuestionPublic` por jugador y `VersusSealedGroup` indexado por `(questionId, optionId)`) queda preparado por diseño para soportar si en el futuro se añadieran mecánicas asimétricas (ej. vidas extra o saltos de piso).

---

## 2. Archivos y módulos relevantes

### 2.1 Ya existen y permanecen intactos (no modificar)
- **Versus Local:** `src/components/VersusSetupScreen.tsx`, `src/components/VersusPlayScreen.tsx`, `src/components/VersusResultsScreen.tsx`.
- **Modos Solo y Supervivencia:** `src/components/GamePlayScreen.tsx`, `src/components/ResultsScreen.tsx`, `src/components/SurvivalSetupScreen.tsx`, `src/components/SurvivalPlayScreen.tsx`, `src/components/SurvivalResultsScreen.tsx`, `src/game/infiniteEngine.ts`, `src/game/survivalEngine.ts`.
- **Torre existente:** `src/components/TowerVisual.tsx` (3,707 líneas — no se altera para evitar regresiones en Clásico, Infinito, Supervivencia y Versus Local).
- **Banco de datos solo:** `src/game/data/*`, `src/game/matcher.ts`.

### 2.2 Ya existen y pueden reutilizarse
- [`src/server/createAppServer.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/server/createAppServer.ts) — Handshake WS `/ws/rooms`, Origin policy, rate limiters, resolución de `accountPlayerId` desde cookie HttpOnly, keep-alive. *(Requiere inyectar `economyRepo` en `RoomManager`.)*
- [`src/services/roomClient.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/services/roomClient.ts) — Reconexión exponencial, cola de mensajes, cold-start wake-up para Render, `clockOffsetMs`.
- [`src/server/security/validators.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/server/security/validators.ts) — Validación por allowlist (`WS_ALLOWED_KEYS_BY_TYPE`).
- [`src/server/db/matchRepository.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/server/db/matchRepository.ts) — `recordServerVerifiedMatch` (soporta `seat_index` 0..7, empates en `placement` y sincronización de misiones/logros).
- [`src/server/db/roomSnapshotRepository.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/server/db/roomSnapshotRepository.ts) — Snapshots de sala para recuperación ante reinicios.
- [`src/game/economyRules.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/game/economyRules.ts) — `isAvatarUnlockedForPlayer`, `resolveSafeActiveAvatarId`.
- [`src/game/avatarCatalog.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/game/avatarCatalog.ts) y [`src/components/AvatarSprite.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/AvatarSprite.tsx).
- [`src/game/scoring.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/game/scoring.ts) y [`src/components/CountdownDisplay.tsx`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/CountdownDisplay.tsx).

### 2.3 Nuevos o a refactorizar para Versus Rework
- **Motor Versus Autoritativo (nuevo):** `src/server/versusMatchEngine.ts` (desacoplado de Supervivencia dentro de `RoomManager`).
- **Servicio de Preguntas Opción Múltiple (nuevo):** `src/server/versusQuestionService.ts` (selección por nivel + generación segura de 4 opciones con IDs opacos por partida).
- **Tipos y Protocolo (extensión):** `src/game/roomTypes.ts` + `src/server/security/validators.ts`.
- **UI Versus Online (nuevos componentes):**
  - `src/components/versus-online/VersusIntroStage.tsx` (presentación ~3s izquierda/derecha para 2–4 avatares).
  - `src/components/versus-online/VersusMultiTowerVisual.tsx` (**obligatorio como componente separado** para 2–4 avatares simultáneos con carriles sin superposición y controladores `rAF` independientes).
  - `src/components/versus-online/VersusArenaView.tsx` (rondas simultáneas, opciones A/B/C/D, barra discreta de espectador/salir).
  - `src/components/versus-online/VersusSealedAnswersPanel.tsx` (sellos agrupados + bloque separado `"Sin respuesta"`).
  - `src/components/versus-online/VersusPodiumView.tsx` (podio 2–4 jugadores con empates + botones Revancha / Salir).

---

## 3. Diagrama de la máquina de estados

### 3.1 Estados de la Partida (Sala Versus en Servidor)

Para evitar ambigüedades y estados bloqueables:
- `roulette` se mantiene si `topicMode === 'roulette'` antes de `intro` (igual que el flujo actual).
- `isSuddenDeath: boolean` es un **flag de la partida**, no un estado paralelo: tanto las rondas normales como las de Muerte Súbita ejecutan exactamente el mismo ciclo atómico `RoundOpen -> RoundReveal`.
- La evaluación de eliminaciones ocurre **síncronamente al finalizar `RoundReveal`** (tras ~4000 ms donde se muestran sellos, ascenso y animación `defeat`), evitando un estado intermedio sin temporizador.

```mermaid
stateDiagram-v2
    [*] --> Lobby: room:create

    Lobby --> Roulette: room:start (topicMode = roulette)
    Lobby --> Intro: room:start (topicMode = manual)
    Roulette --> Intro: Fin ruleta (3600ms)

    Intro --> RoundOpen: Fin presentacion (3000ms)
    Intro --> Podium: Abandono deja <= 1 activo

    RoundOpen --> RoundReveal: Todos activos respondieron OR roundTimer = 0

    RoundReveal --> RoundOpen: Quedan >= 2 activos (normal o isSuddenDeath=true)
    RoundReveal --> RoundOpen: Quedan 2 activos y ambos fallaron (activa isSuddenDeath=true)
    RoundReveal --> Podium: Queda <= 1 activo OR doble timeout consecutivo en SuddenDeath

    Podium --> Intro: Revancha iniciada (>= 2 conectados aceptaron)
    Podium --> Lobby: Host ejecuta room:return-lobby OR < 2 aceptan al expirar timer
    Podium --> Closed: Todos salen / TTL inactividad

    Lobby --> Closed: Todos salen / TTL inactividad
```

### 3.2 Estados Individuales del Jugador (ortogonales a conexión)

La conectividad (`connected: boolean`) se mantiene **estrictamente ortogonal** al estado de juego para no perder contexto ante reconexiones:

- `status: 'active' | 'eliminated_spectating' | 'eliminated_left'`
- `hasAnsweredCurrentRound: boolean` (bloquea envíos duplicados en `round_open` sin duplicar estados)
- `connected: boolean` (si cae el WS de un jugador `active` durante `round_open` y no reconecta antes de `roundEndsAt`, el cierre de ronda lo resuelve como `"Sin respuesta"`).

---

## 4. Arquitectura propuesta

### 4.1 Flujo autoritativo y síncrono de ronda

1. **Mapeo sobre `OnlineRoomState`:** `RoomManager` conserva `phase` macro (`lobby | roulette | intro | playing | finished`) para compatibilidad con `emitSnapshot`, y cuando `mode === 'versus'` expone `versusState` con `matchPhase: 'lobby' | 'roulette' | 'intro' | 'round_open' | 'round_reveal' | 'podium' | 'closed'`.
2. **Presentación (`intro`, 3000 ms):**
   - Bloquea participantes (`2..4`), inicializa `currentFloor = 1` y `introEndsAt = Date.now() + 3000`.
   - Si un jugador abandona (`room:leave`) durante `intro` y quedan `<= 1` activos, cancela `phaseTimer` y transiciona inmediatamente a `podium`.
3. **Apertura de Ronda (`round_open`, 30s comunes):**
   - La pregunta de la ronda (de `currentFloor` o dificultad máxima si `isSuddenDeath`) ya está **pre-cargada síncronamente** antes de abrir la ronda (`versusQuestionService`), eliminando cualquier `await` durante la ventana del `roundTimer`.
   - El servidor genera `roundId` monotónico, baraja las 4 opciones (`A/B/C/D`) con `crypto.randomInt`, fija `roundEndsAt = Date.now() + 30_000` y emite `room:state` **sin `correctOptionId` ni `answersByPlayer`**. Solo expone `hasAnsweredCurrentRound: boolean` por jugador.
4. **Envío y bloqueo (`versus:submit-answer`):**
   - Validación **100% síncrona**: `matchPhase === 'round_open'`, `roundId === currentRoundId`, `player.status === 'active'`, `!player.hasAnsweredCurrentRound`, `Date.now() <= roundEndsAt`, y `optionId` válido.
   - Si tras registrar el voto `activePlayers.every(p => p.hasAnsweredCurrentRound)`, cancela `roundTimer` y ejecuta `closeRoundAndReveal()` en el mismo tick (cero condiciones de carrera con el timer).
   - Cualquier envío duplicado, tardío o de otro `roundId` es ignorado de forma idempotente.
5. **Cierre y Revelación (`round_reveal`, 4000 ms):**
   - Evalúa respuestas contra `correctOptionId` privado. Quien no respondió queda con `optionId = null` (`"Sin respuesta"`).
   - Construye `sealedGroups` agrupando por `(questionId, optionId)` (excluyendo `null`, que va en un bloque separado `noAnswerPlayerIds`).
   - Actualiza `currentFloor += 1` para acertantes, marca `eliminated_spectating` y `eliminatedAtRound` para quienes fallaron, calcula `placement` si corresponde y emite `room:state` con `revealEndsAt = Date.now() + 4000` (tiempo suficiente para leer sellos + ver animaciones de ascenso/derrota).
   - Al vencer los `4000 ms`, evalúa transición a siguiente `round_open` (normal o `isSuddenDeath`) o `podium`.

### 4.2 Seguridad multijugador

- **Anti-spoofing de avatares:** `createAppServer.ts` inyectará `economyRepo` en `RoomManager`. En `room:create`, `room:join` y `room:select-avatar`:
  - Usuarios autenticados (`accountPlayerId !== null`): se verifica `isAvatarUnlockedForPlayer(avatarId, unlockedAvatarIds)` desde `economyRepo`. Si no está desbloqueado, se rechaza o hace fallback a `classic_climber`.
  - Invitados (`accountPlayerId === null`): política explícita — solo avatares con `unlockedByDefault === true` (`classic_climber`), evitando equipar avatares de pago vía WS manipulado.
  - `room:select-avatar` hace no-op si `player.avatarId === avatarId` y no dispara escritura innecesaria a PostgreSQL en cada cambio cosmético.
- **Anti-leakage de preguntas:** Las preguntas de Versus usan `questionId` opaco por ronda/sala (no los IDs predecibles de `src/game/data/*`) y el cliente nunca recibe `correctOptionId` antes de `round_reveal`.
- **Aislamiento de eventos:** `RoomManager` rechaza `room:rematch` en modo `versus` y rechaza eventos `versus:*` en modo `survival`.
- **Rechazo de rejoin tras salida:** `rejoinRoom` rechaza explícitamente a jugadores con `status === 'eliminated_left'`.

---

## 5. Diseño de eventos WebSocket

Todos los eventos nuevos se añaden a `WS_ALLOWED_KEYS_BY_TYPE` y `parseAndValidateWsMessage` en [`src/server/security/validators.ts`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/server/security/validators.ts).

### 5.1 Eventos Cliente -> Servidor (`ClientRoomMessage`)

| Evento | Campos permitidos y validación | Propósito |
| --- | --- | --- |
| `room:create` | *(existentes)* + `avatarId?: string` (bounded 1..64, `isValidAvatarId`) | Crear sala Versus (máx. 4 jugadores). |
| `room:join` | *(existentes)* + `avatarId?: string` (bounded 1..64, `isValidAvatarId`) | Unirse a sala con avatar validado. |
| `room:select-avatar` | `code, playerId, playerToken, avatarId` | Cambiar avatar en `lobby`. |
| `versus:submit-answer` | `code, playerId, playerToken, roundId` (int >= 1), `optionId` (`'A'\|'B'\|'C'\|'D'`) | Enviar respuesta única en `round_open`. |
| `versus:spectate-leave` | `code, playerId, playerToken` | Jugador eliminado sale voluntariamente conservando su puesto. |
| `versus:rematch-vote` | `code, playerId, playerToken, accept` (`boolean`) | Aceptar o rechazar revancha en `podium`. |

### 5.2 Eventos Servidor -> Cliente (`ServerRoomMessage`)

- `room:joined` / `room:state` — Incluye `versusState` completo para reconstruir el 100% de la UI tras `room:rejoin` en cualquier fase (incluyendo `sealedGroups` durante `round_reveal`, y `rematchEndsAt` + `podium` durante `podium`).
- `room:kicked` — Se envía también a jugadores que no aceptaron una revancha parcial cuando la sala inicia la nueva partida con quienes sí aceptaron.

---

## 6. Modelo de datos para la partida y cada participante

### 6.1 Modelo en TypeScript (`roomTypes.ts`)

```typescript
export type VersusMatchPhase =
  | 'lobby'
  | 'roulette'
  | 'intro'
  | 'round_open'
  | 'round_reveal'
  | 'podium'
  | 'closed';

export type VersusPlayerStatus =
  | 'active'
  | 'eliminated_spectating'
  | 'eliminated_left';

export interface VersusQuestionOptionPublic {
  id: 'A' | 'B' | 'C' | 'D';
  label: string;
}

export interface VersusQuestionPublic {
  questionId: string; // ID opaco por ronda
  floor: number;
  difficulty: DifficultyLabel;
  prompt: string;
  options: VersusQuestionOptionPublic[];
}

export interface VersusSealedGroup {
  questionId: string;
  optionId: 'A' | 'B' | 'C' | 'D';
  optionLabel: string;
  isCorrect: boolean;
  playerIds: string[];
  count: number;
}

export interface VersusRoundRevealPublic {
  roundId: number;
  correctOptionByQuestionId: Record<string, 'A' | 'B' | 'C' | 'D'>;
  sealedGroups: VersusSealedGroup[];
  noAnswerPlayerIds: string[]; // Separado visualmente como "Sin respuesta"
  eliminatedPlayerIds: string[];
  advancedPlayerIds: string[];
  revealEndsAt: number;
}

export interface VersusPlayerState {
  id: string;
  slot: 0 | 1 | 2 | 3;
  name: string;
  avatarId: string;
  isHost: boolean;
  connected: boolean;
  status: VersusPlayerStatus;
  currentFloor: number;
  hasAnsweredCurrentRound: boolean;
  eliminatedAtRound: number | null;
  placement: number | null; // 1..4 (soporta empates)
  score: number;
  correctAnswers: number;
  wins: number;
  rematchVote: 'pending' | 'accepted' | 'declined';
}
```

### 6.2 Persistencia y Base de Datos (PostgreSQL / Neon)

- **Sin migraciones requeridas:** En [`001_initial_schema.sql`](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/server/db/migrations/001_initial_schema.sql), `matches.mode` ya admite `'versus'`, `match_participants.seat_index` admite `0..7` y `UNIQUE(match_id, seat_index)` permite múltiples filas con el mismo `placement`.
- **Archivo de participantes (`matchParticipantsArchive`):** Cuando un eliminado ejecuta `versus:spectate-leave`, pasa a `eliminated_left` y se conserva su snapshot en `matchParticipantsArchive` para que `podium` y `emitMatchFinished` incluyan siempre a todos los participantes iniciales (`floorReached = p.currentFloor`, no `room.activeFloorNumber`).
- **Extensión de `OnlineRoomResult`:** Añadir `winnerPlayerIds: string[]` e `isTie: boolean` para representar empates en `1º` sin romper UI ni DB.
- **Fragmentos de Torre (`economyRules.ts`):** Actualmente `ECONOMY_ELIGIBLE_MODES = ['classic', 'infinite']`. Versus Online otorga estadísticas verificadas (`verified_*`) y progreso de misiones/logros (`progressionRepo`). Cualquier recompensa de Fragmentos en Versus se deja como extensión futura separada.

---

## 7. Tratamiento de las posiciones y empates (Reglas Definitivas Lote V2)

1. **Caso A — Ganador único:** Si tras `round_reveal` queda `1` jugador `active`, obtiene `placement = 1` (`won = true`) y los eliminados en esa ronda obtienen `placement = 2` (`won = false`).
2. **Caso B — Muerte Súbita (2 jugadores):** Si quedan exactamente `2` jugadores `active` y ambos fallan simultáneamente en ronda normal, **no hay eliminación**: se activa `sudden_death` con dificultad máxima (`Trampa extrema`), sin límite fijo de rondas y sin ganador artificial tras fallos dobles repetidos. Si ambos aciertan o ambos fallan/agotan tiempo, continúa otra ronda de `sudden_death`. Si 1 acierta y 1 falla, gana quien acertó (`1º`, `won = true`).
3. **Caso C — 3 jugadores restantes fallan simultáneamente:** Los 3 quedan eliminados, **comparten el 3er puesto (`placement = 3`)**, reciben `won = false`, y no existe ganador (`isTie = true`). Cualquier eliminado previo conserva el `4º` puesto (o inferior).
4. **Caso D — 4 jugadores fallan simultáneamente en ronda 1:** Los 4 quedan eliminados, **comparten el 1er puesto (`placement = 1`)**, reciben `won = false`, y se registra como empate múltiple sin ganador individual (`isTie = true`).
5. **Caso E — Eliminaciones simultáneas anteriores:** Si caen `K` jugadores en una ronda mientras sobreviven `S >= 2`, los `K` eliminados comparten `placement = S + 1` (`won = false`). Los eliminados en rondas previas conservan sus posiciones inferiores.
6. **Abandonos y desconexiones:**
   - `room:leave` de jugador `active` durante `round_open` / `sudden_death`: lo elimina en la ronda actual y re-evalúa cierre inmediato si todos los demás activos ya respondieron.
   - `room:leave` durante `intro` que deje `<= 1` activo: salta directo a `podium`.
   - Si ambos jugadores en `sudden_death` se desconectan, se aplica el mecanismo de desconexión/reconexión sin inventar ganador.

---

## 8. Gestión de espectadores y revancha

### 8.1 Modo espectador no invasivo
- Al ser eliminado (`eliminated_spectating`), no se muestran modales ni popups.
- En la zona inferior de controles aparece una barra discreta: `"Eliminado en Piso X · Observando"` con un único botón **`Salir de la partida`** (`versus:spectate-leave`).
- Mientras observa, ve la pregunta actual (controles deshabilitados), indicadores `hasAnsweredCurrentRound` durante `round_open`, los sellos en `round_reveal` y la Muerte Súbita.

### 8.2 Revancha sin bloqueo de sala
En `podium` se muestran **Revancha** (`versus:rematch-vote { accept: true }`) y **Salir** (`room:leave`):
- Al entrar a `podium` arranca un `rematchTimer` de **20 segundos** (`rematchEndsAt`).
- **Desconexión en podio:** Si un jugador vota `accepted` y luego se desconecta, su voto se revierte a `'pending'` (solo cuentan jugadores con `connected === true`).
- **Inicio anticipado:** Si todos los jugadores conectados en sala votaron `accepted` y son `>= 2`, inicia `intro` inmediatamente.
- **Expiración de `rematchTimer` (20s):**
  - Si hay `>= 2` jugadores conectados con `accepted`: los no-aceptantes son removidos limpiamente de la sala (`room:kicked` con motivo informativo), si el host no aceptó se transfiere `isHost` al primer jugador aceptante, y la sala inicia `intro`.
  - Si hay `< 2` aceptaciones: la sala vuelve a `lobby` con los jugadores conectados (reasignando host si el host está desconectado/AFK) o pasa a `closed` si no queda nadie.
- Si el host ejecuta `room:return-lobby` en `podium`, cancela `rematchTimer` y regresa a todos los conectados a `lobby`.

---

## 9. Cambios necesarios en los avatares y la Torre

### 9.1 Catálogo y animación `defeat`
- Los 7 avatares (`classic_climber` + 6 chibi `64x96` en `src/assets/avatars/*`) tienen únicamente `idle`, `climb`, `land`, `victory`.
- En `src/game/avatarCatalog.ts`: extender `AvatarAnimationName` con `'defeat'`, manteniendo **`defeat?: AvatarAnimationSpec` opcional** en `AvatarSpritesheetSpec.animations` para no romper TypeScript en los 6 spritesheets existentes.
- **Fallback en `AvatarSprite.tsx`:**
  - `classic_climber`: añadir `CLASSIC_DEFEAT_FRAMES` (12x14).
  - Chibi `64x96` sin fila `defeat`: aplicar filtro de desaturación/tinte oscuro + hundimiento suave (o rotación con `transform-origin` anclado estrictamente a los pies `(anchorX, anchorY)`) + badge de derrota.

### 9.2 Presentación inicial (3s) y `VersusMultiTowerVisual.tsx`
- **Presentación (`VersusIntroStage.tsx`):**
  - Desktop (`>= sm`): jugador local destacado a la izquierda; `1`, `2` o `3` rivales distribuidos a la derecha con nombre y animación de entrada (`land -> idle`).
  - Móvil (`< sm`, ~375 px): jugador local arriba/izquierda y rivales en grilla compacta 2x2 o apilada para evitar solapamiento de nombres de hasta 18 caracteres.
- **Torre Multi-Jugador (`VersusMultiTowerVisual.tsx`, componente dedicado):**
  - `TowerVisual.tsx` mide `140px` en Piso 7 (`~44px` por columna en móvil horizontal), lo cual causa colisión física con 4 chibis de `40px`.
  - `VersusMultiTowerVisual.tsx` ampliará el ancho de plataforma en desktop (`240–280 px`) o escalará sprites en 3–4 jugadores (`28–32 px`), asignará carriles horizontales fijos por `slot` (`0..3`), usará diseño vertical compacto o grilla 2x2 por piso en móvil, y tendrá un controlador `rAF` independiente por jugador para que los activos asciendan sin esperar a los eliminados.

---

## 10. Riesgos y compatibilidad

| Riesgo | Impacto | Mitigación |
| --- | --- | --- |
| **Colisión de modos en `RoomManager`** | Romper Supervivencia online o Versus Local. | Encapsular en `VersusMatchEngine` solo para `mode === 'versus'`. Limpiar `team: 'red'\|'blue'` solo en Versus Online sin tocar `survival`. |
| **Spoofing de avatares** | Jugadores equipan avatares no comprados. | Inyectar `economyRepo` en `RoomManager` y validar propiedad por `accountPlayerId` + política estricta para invitados. |
| **Condiciones de carrera en `roundTimer`** | Doble evaluación o bloqueo de ronda. | Transición `submit-answer -> round_reveal` 100% síncrona, sin `await` en `round_open`. |
| **Agotamiento de banco en Muerte Súbita** | Preguntas repetidas en rondas largas. | Pre-carga de preguntas por sala, IDs opacos, anti-colisión de distractores y cierre por doble timeout consecutivo. |
| **Regresión en `TowerVisual.tsx`** | Romper Clásico, Infinito o Supervivencia. | `VersusMultiTowerVisual.tsx` obligatorio como componente separado. |

---

## 11. Matriz de pruebas

| # | Escenario | Resultado esperado |
| --- | --- | --- |
| 1 | Partida de 2, 3 y 4 jugadores | Distribución responsiva en intro y carriles sin superposición en `VersusMultiTowerVisual`. |
| 2 | Todos aciertan | Todos suben +1 piso; sin revelación previa al cierre. |
| 3 | Un participante falla | Reproduce `defeat`, queda en su piso, pasa a `eliminated_spectating`; los demás avanzan. |
| 4 | Varios fallan simultáneamente (3–4 jug.) | Comparten `placement = S + 1` en podio y DB. |
| 5 | Todos fallan simultáneamente (3–4 jug.) | Empate `placement = 1`, `isTie = true` sin colgar la sala. |
| 6 | Tiempo agotado | Jugadores sin respuesta aparecen en `noAnswerPlayerIds` (`"Sin respuesta"`), no como opción elegida. |
| 7 | Respuestas duplicadas, tardías o `roundId` viejo | Ignoradas síncronamente sin alterar estado ni puntaje. |
| 8 | Condición de carrera en borde de `roundTimer` | El primer callback transiciona a `round_reveal`; el segundo es no-op atómico. |
| 9 | Muerte súbita (últimos 2 fallan) | `isSuddenDeath = true`, dificultad máxima; 1 acierta -> gana; doble acierto/fallo -> continúa; 2 timeouts dobles seguidos -> cierre en empate. |
| 10 | Eliminado sigue observando | Barra discreta sin modales; ve preguntas bloqueadas, sellos y muerte súbita. |
| 11 | Eliminado abandona (`versus:spectate-leave`) | Conserva su `placement` y estadísticas en `matchParticipantsArchive` y DB; `rejoinRoom` lo rechaza. |
| 12 | Abandono en `intro` o `round_open` tras responder | En `intro` con `<= 1` vivo -> directo a `podium`; en `round_open` -> re-evalúa cierre inmediato. |
| 13 | Desconexión y reconexión (`room:rejoin`) | Restaura `round_open` (sin respuestas ajenas), `round_reveal` (con `sealedGroups`) o `podium`. |
| 14 | Revancha parcial, desconexión en podio y cambio de host | Desconexión revierte voto; al expirar 20s inicia con `>= 2` aceptados, expulsa no-aceptantes y reasigna host si falta. |
| 15 | Manipulación de cliente y spoofing de avatar | `validators.ts` rechaza campos extra/inválidos; `RoomManager` bloquea `avatarId` no desbloqueado y `versus:*` en `survival`. |
| 16 | Anti-colisión de distractores | Ningún distractor coincide con `knownAnswers` o aliases de la pregunta en `versusQuestionService`. |

---

## 12. Plan de implementación dividido en lotes posteriores

1. **Lote V2 — Protocolo, Máquina de Estados y Motor Autoritativo (`RoomManager` + `VersusMatchEngine`)**:
   - Extender `roomTypes.ts`, `validators.ts`, inyectar `economyRepo` en `RoomManager`, implementar `VersusMatchEngine` (salas 2–4, `intro` 3s, `round_open`, `round_reveal`, `isSuddenDeath`, `podium`, `rematchVote`, `spectate-leave`) y pruebas unitarias/seguridad.
2. **Lote V3 — Servicio de Preguntas de Opción Múltiple (`versusQuestionService.ts`)**:
   - Pool de respuesta única por nivel/dificultad + dificultad máxima para Muerte Súbita, IDs opacos, barajado con `crypto.randomInt`, validación anti-colisión de distractores y pruebas.
3. **Lote V4 — Avatares en Sala, Presentación 3s y `VersusMultiTowerVisual`**:
   - Sincronizar `avatarId` validado en sala, `defeat?: AvatarAnimationSpec` + fallback en `AvatarSprite`, `VersusIntroStage` responsivo y `VersusMultiTowerVisual` (2–4 carriles sin superposición).
4. **Lote V5 — UI de Rondas Simultáneas, Sellos, Espectador y Podio con Revancha**:
   - `VersusArenaView`, `VersusSealedAnswersPanel` (separando `"Sin respuesta"`), banner discreto de espectador y `VersusPodiumView` integrados en `OnlineRoomScreen`.
5. **Lote V6 — QA End-to-End, Integración WebSocket, DB y Regresión**:
   - Ejecutar la matriz completa de 16 escenarios en Vitest + integración HTTP/WS + PGlite y verificar cero regresiones en Clásico, Infinito, Supervivencia y Versus Local.

---

## 13. Síntesis de revisiones independientes incorporadas

- **Revisión Técnica y de Seguridad Multijugador:** Se corrigió la ortogonalidad de `connected: boolean` frente a `status`, se eliminaron estados ambiguos (`answered_locked`, `SuddenDeath` separado, `PlayerElimination` sin timer), se especificó la inyección de `economyRepo` contra spoofing de avatares, el archivo `matchParticipantsArchive` para `eliminated_left`, la obligatoriedad de `VersusMultiTowerVisual.tsx` separado, el carácter opcional de `defeat?` en `AvatarSpritesheetSpec` y la transición síncrona `round_open -> round_reveal`.
- **Revisión de QA y Sistemas de Juego:** Se resolvió la contradicción entre pisos distintos y eliminación inmediata, se corrigió el bucle de `SuddenDeath` y se añadió protección contra doble timeout infinito, se especificó la geometría real de `TowerVisual.tsx` (140 px vs 4 chibis), el `transform-origin` del fallback `defeat`, el layout móvil de la intro 3s, la separación visual de `"Sin respuesta"` y las reglas de desconexión/transferencia de host en revancha parcial.
