# Changelog

Todos los cambios notables de **ANIME TOWER** se documentan en este archivo.

## [1.4.2] - 2026-12-28

### Added
- Nuevo modo online **Capitán Otaku** (`capitan_otaku`): juego por turnos de apuestas y capitanía con formato configurable por rondas (`5` a `10`) o meta de puntos (`15`, `20`, `25`, `30`), tiempo por turno (`15s` a `30s`), transición por paneo entre rondas, animaciones de barco, salvavidas por deserción y podio unificado.
- Directorios públicos de **Salas Online** para Versus, Supervivencia, Tower Rush y Capitán Otaku, incluyendo botón de **Partida Rápida**, creación con parámetros y listado de salas públicas activas.
- **Reto Diario dual**: soporte para modo **Clásico** además del modo **Experto**, reutilizando la interfaz del modo Clásico con temáticas diarias diferenciadas.
- **Chat en tiempo real** dentro del lobby online y en el encabezado de partida (con selector de 20 emojis) sin interferir con la interfaz de juego.
- Filtro de ruleta `poolFilter` (`Todas`, `Animes`, `Géneros`) en los modos online Versus y Tower Rush.

### Improved
- Acceso directo a salas online y Partida Rápida sin paso intermedio ni parpadeo visual al unirse.
- Lectura nítida del dígito `5` mediante subset numérico de la fuente `Silkscreen`.
- Limpieza visual general de textos de relleno, etiquetas redundantes y alineación de botones e íconos en el HUD de Capitán Otaku (`reload`, sonido y chat integrados en el encabezado).
- Revisión y depuración del banco de preguntas numéricas de Capitán Otaku para evitar pistas implícitas o sobreexplicaciones.

### Fixed
- Corrección de alineación del sombrero de capitán, recorte de animaciones en el podio y avance automático tras finalizar tiempos de turno y resultados.

### Technical
- Nuevas migraciones SQL `014_capitan_otaku.sql` (tablas `capitan_otaku_match_participants`, `capitan_otaku_rounds` y restricción de modo en `matches`) y `015_daily_challenge_modes.sql` (soporte de columna `mode` en `daily_challenges` y `daily_challenge_attempts`).

## [1.4.1] - 2026-12-23

### Added
- **Reto Diario Experto** reutilizando la interfaz del modo Clásico, con pre-generación anticipada del horizonte diario, validación autoritativa en servidor y registro de abandono.
- **Torneos Online** de eliminación directa para 4 jugadores reutilizando la UI de Versus.
- Tutoriales animados con video v2 para los modos de juego.

### Technical
- Migraciones SQL `011_daily_challenge.sql`, `012_tournaments.sql` y `013_tournament_min_4.sql`.

## [1.4.0] - 2026-12-18

### Added
- Nuevo modo online **Tower Rush** con podio actualizado.
- Escenario oficial **Konoha V6** integrado en el juego online.

## [1.3.4] - 2026-12-18

### Improved
- Actualización oficial de **Konoha V6**, pipeline `img2img` y soporte de laboratorio DEV.

### Fixed
- Eliminación de `package-lock.json` generado en Windows para corregir el build en Render.

## [1.3.3] - 2026-12-17

### Added
- Integración de 36 íconos pixel-art `48x48` para franquicias y categorías, más íconos `16-bit` en `PixelIcon`.
- Reglas de UI (`ui-copy-budget`), transiciones arcade, retratos `64x64`, fondo pixel-art de Konoha y Stage Lab DEV.

### Improved
- Centrado de portada en `TopicIntroCover` eliminando la cabecera superior.

## [1.3.2] - 2026-12-14

### Identidad, bienvenida y experiencia de usuario (M1)

- **Nombre de usuario permanente y cambio gratuito único (`009_username_identity.sql`)**: configuración inicial obligatoria tras autenticación con Google cuando corresponde, actualización atómica vía `POST /api/profile/username` (`SELECT ... FOR UPDATE`, unicidad `409 USERNAME_TAKEN`) y opción en `StatsModal` para usar el único cambio gratuito disponible.
- **Identidad autoritativa y sincronización WebSocket**: propagación de `accountUsername` en salas online (solo lectura para cuentas autenticadas), resguardo `USERNAME_SETUP_REQUIRED` y revalidación de sesión por cookie `HttpOnly` en `room:create` y `room:join` sin requerir reinicio manual.
- **Pantalla de bienvenida y simplificación de interfaz**: resolución previa de `/api/auth/me` (`authResolved`) con `WelcomeScreen` y `AuthPanel` compartido, compatibilidad con enlaces `?room=XXXXXX`, `ModeSelector` limpio solo con nombres e iconos de los cuatro modos, y `SettingsModal` simplificado a los tres controles de audio conservando las preferencias internas.

### Calidad del validador y normalización del catálogo (M2)

- **Rigor semántico del validador y protección de `alias_candidates`**: rechazo de títulos, cargos y descripciones genéricas no identificativas (como «segundo rey mago») tanto en el juez Gemini como en el filtro `isDescriptiveOrRoleNonAlias` antes de proponer candidatos de alias.
- **Normalización determinista**: equivalencia determinista de variantes de *Re:ZERO* en `usedAnswers` y catálogo, corrección de entidades/acentos (*KonoSuba*, *Übel*, *Capitán Ginyu*) y revalidación de colisiones en caché de respuestas.

### Recompensas online en Fragmentos de Torre (M3-B y Preproducción R1)

- **Liquidación atómica para Versus Online y Survival Online (`010_online_rewards.sql`)**: concesión exclusiva en Fragmentos de Torre (`OnlineMatchSettlementService` + `EconomyRepository.grantOnlineMatchRewardsInTx`) con clave de idempotencia global `online_reward:${matchId}:${playerId}`, bloqueos ordenados de `player_wallets` y exclusión de invitados.
- **Elegibilidad, rondas y límites antiabuso**: mínimo 2 participantes, al menos 1 cuenta autenticada, duración >= 20s, >= 2 rondas reales (`room.roundNumber` en Survival Online) y >= 1 acierto; cero Fragmentos por `forfeit` o `disconnected`; ventanas móviles de 300 Fragmentos/24h, 10 partidas/hora, 45s de enfriamiento y 3 partidas/24h por pareja canónica.
- **Endurecimiento de `POST /api/matches/record`**: rechazo explícito (`400 MODE_NOT_ELIGIBLE`) para envíos cliente de `versus` y `survival`, manteniendo intacto el registro autoritativo del servidor.

## [1.3.1] - 2026-12-13

> **Nota de activación:** Los componentes persistentes introducidos en esta versión dependen de las migraciones `005`–`008` en PostgreSQL/Neon. Hasta que se apliquen en producción, el servidor opera de forma segura con degradación automática sin bloquear partidas.

### Aprendizaje de respuestas

- **Registro persistente de candidatos de alias (`005_answer_learning.sql`)**: captura asíncrona de variantes desconocidas validadas por Gemini, asociadas inequívocamente a `topic_id` y `canonical_id`.
- **Evidencias y aprobación automática controlada**: requiere al menos 3 cuentas autenticadas independientes, 2 partidas verificadas distintas y confianza media >= `0.85`; excluye invitados de votos de aprobación y bloquea variantes contradictorias como `conflicted`.
- **Registro contextual de respuestas incorrectas**: almacenamiento por `(topic_id, question_key, wrong_normalized)` con protección PII, sin convertir errores puntuales en prohibiciones globales.

### Reconocimiento inteligente

- **Reconocimiento ortográfico local**: normalización Unicode, plegado controlado de caracteres repetidos, distancia Damerau-Levenshtein y reglas conservadoras por longitud con protección contra falsos positivos en nombres cortos o ambiguos (`Mai`/`Maki`, `Gon`/`Ging`).
- **Alias dinámicos aprobados**: índice en memoria (`ApprovedAliasIndex`) separado por temática que carga exclusivamente alias en estado `approved` y retira revocados.
- **Resolución contextual de respuestas**: priorización de entidades válidas dentro del contexto de cada pregunta antes de recurrir a Gemini, respetando `usedAnswers` y preguntas abiertas/cerradas.

### Estadísticas

- **Rendimiento por pregunta (`006_question_analytics.sql`)**: métricas agregadas por temática, piso, origen (`local`, `gemini_live`, `ai_bank`) y nivel de confianza (`server_verified` vs `low_confidence`).
- **Exposiciones únicas y resultados por jugador (`007_question_analytics_players.sql`)**: separación entre intentos individuales y resoluciones por jugador (`exposures_count`, `solved_players_count`, `failed_players_count`, `no_response_players_count`) y tiempos de resolución.
- **Patrones de respuestas canónicas y siete pisos iniciales**: conteo agregado de entidades más utilizadas y análisis específico de los pisos 1–7.
- **Reportes locales y Survival Online**: endpoint endurecido `/api/stats/local-report` (clasificado estrictamente como `low_confidence`) e integración verificada en Survival Online y Versus Online.

### Banco inteligente

- **Persistencia de preguntas generadas y auditadas (`008_ai_question_bank.sql`)**: almacenamiento asíncrono de preguntas de pisos 8+ que superan validación estructural y auditoría factual independiente.
- **Promoción de preguntas candidatas**: transición controlada de `candidate` a `approved` tras acumular evidencia en partidas verificadas (al menos 20 exposiciones en 5 partidas distintas).
- **Recuperación y reutilización en partidas**: índice en memoria (`AiQuestionBankIndex`) integrado en Modo Infinito, Survival Online y Versus Online, verificando compatibilidad con `usedAnswers`, reglas del piso y prevención de duplicados conceptuales antes de servir cada pregunta.

## [1.3.0] - 2026-12-08

### Novedades principales

- **Skill permanente de construcción y dirección de arte de torres (`anime-tower-art-direction`)**: estándar oficial y documentación técnica para diseñar, integrar y validar torres en todos los modos del juego.
- **Nueva torre general «Anime Tower»**: integrada en el menú principal, las demostraciones de la tienda de avatares y los modos o temáticas sin torre dedicada.
- **Sistema unificado de torres (`TowerScene`)**: integración compartida de **Anime Tower**, **Atalaya Konoha** y **Mástil Sunny** en juego y pantallas de resultados, manteniendo la referencia común `FLOOR_STEP = 76`.
- **Selector de torre compartida en Versus Online**: el anfitrión puede elegir la torre compartida de la sala desde el lobby.
- **Selección de avatares poseídos**: cada jugador puede elegir y probar exclusivamente los avatares que posee desde la preparación/lobby de partida.
- **Mejoras cinematográficas y de presentación**: portada temática inicial (`TopicIntroCover`) separada del título de la torre sobre la cima en `TowerCinematicIntro`, con animaciones `idle`, `climb`, `victory` y `defeat` en `AvatarSprite`.
- **Selector visual en cuadrícula para «Tema fijo» en sala online**: muestra las tarjetas e íconos (`TopicPixelIcon`) de animes y categorías igual que en el modo clásico.

### Versus Online y jugabilidad

- **Nueva coreografía de respuestas selladas (`VersusSealedAnswersPanel`)**: aparición individual (incluyendo jugadores sin respuesta), tachado simultáneo, vuelo secuencial al panel y transición directa a la animación de ascenso en la torre.
- **Podio y regreso al lobby mejorados**: botón `VOLVER A LA SALA` junto a `REVANCHA` y `SALIR`, confirmación al salir al menú, aviso de qué jugadores pulsaron revancha y eliminación del temporizador automático de salida en el podio.
- **Recorrido de caídas y posibles respuestas**: debajo de los botones del podio se muestran únicamente las rondas en las que cayeron jugadores (o empate decisivo), destacando la respuesta más obvia, las demás respuestas válidas y las respuestas canónicas de cada participante.
- **Muerte súbita refinada**: límite máximo de 3 rondas con desempate y victoria inmediata del primer jugador en responder correctamente (ocultando la tarjeta de pregunta, mostrando la escalada y pasando al podio).
- **Botón rojo «Rendirse» con confirmación en todos los modos**: disponible debajo de `CONFIRMAR` en Clásico, Infinito, Survival Local, Versus Local, Survival Online y Versus Online.
- **Sincronización, reconexión y estabilidad**: prevención de doble animación de ascenso por ronda, ajuste de tiempos post-escalada, detección de desconexión/reingreso en sala y validación estricta de mensajes WebSocket.
