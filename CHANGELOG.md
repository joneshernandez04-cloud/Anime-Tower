# Changelog

Todos los cambios notables de **ANIME TOWER** se documentan en este archivo.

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
