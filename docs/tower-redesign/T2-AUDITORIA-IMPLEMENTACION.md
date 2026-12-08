# LOTE T2 — AUDITORÍA DE IMPLEMENTACIÓN Y PROTECCIÓN (FASE 0)

> **Fecha:** 2026-12-07  
> **Estado del repositorio:** Cambios locales previos preservados sin descartar (`git status` registrado); cero commits, cero push, cero cambios en Neon ni despliegues en Render.

---

## 1. Registro del estado inicial del repositorio (`git status`)

Cambios locales preexistentes antes de iniciar T2 (se conservan intactos):
- Modificados: `src/App.tsx`, `src/components/AvatarSprite.tsx`, `src/components/OnlineRoomScreen.tsx`, `src/game/avatarCatalog.ts`, `src/game/avatarPreviewDemo.ts`, `src/game/roomTypes.ts`, `src/server/createAppServer.ts`, `src/server/roomManager.ts`, `src/server/security/validators.ts`, `src/services/roomClient.ts`, `tests/regression.test.ts`, `tests/roomManager.test.ts`, `tests/serverIntegration.test.ts`.
- Sin seguimiento previos: `.agents/`, `avatar-concept-review.html`, `docs/`, `src/assets/avatars/_art_review/`, `src/components/versus-online/`, `src/server/versusMatchEngine.ts`, `src/server/versusQuestionProvider.ts`, `src/server/versusRanking.ts`, `tests/lote3VersusOnlineUi.test.ts`, `tests/lote4VersusOnlineQa.test.ts`, `tests/versusMatchEngine.test.ts`, `tests/versusQuestionProvider.test.ts`, `tests/versusRanking.test.ts`.

---

## 2. Auditoría de consumidores actuales de torres, intro y teclado móvil

| Modo / Pantalla | Componente actual | Torre actual | Intro actual | Teclado móvil |
|---|---|---|---|---|
| **Clásico (7 pisos)** | `src/components/GamePlayScreen.tsx` | `TowerVisual` (`vertical` desktop / `horizontal` móvil) | `TopicIntroCover` (tarjeta 3-2-1) | `useMobileKeyboardViewport(formRef)` |
| **Infinito** | `src/components/GamePlayScreen.tsx` (`gameMode === 'infinite'`) | `TowerVisual` (ventana de 7 bloques) | `TopicIntroCover` | `useMobileKeyboardViewport(formRef)` |
| **Supervivencia** | `src/components/SurvivalPlayScreen.tsx` | `TowerVisual` | `TopicIntroCover` tras ruleta | `useMobileKeyboardViewport(formRef)` |
| **Versus Local (2 jugadores)** | `src/components/VersusPlayScreen.tsx` | `TowerVisual` | `TopicIntroCover` + handoff | `useMobileKeyboardViewport(formRef)` |
| **Versus Online (2–4 jugadores)** | `src/components/versus-online/VersusArenaView.tsx` | `VersusMultiTowerVisual` (cajas rectangulares independientes) | `VersusIntroStage` (sincronizada por `introEndsAt`) | Sin `useMobileKeyboardViewport` aún |

### Hallazgos clave de compatibilidad y tests existentes
1. **`tests/lote3VersusOnlineUi.test.ts`** verifica `data-testid="versus-multi-tower"`, `data-current-floor`, `data-testid="versus-tower-floor-{n}"`, `data-lane-pct`, `data-avatar-animation="defeat"`, `data-avatar-defeat-fallback="true"`, y la deduplicación por `roundId` (`lastAnimatedRoundRef`, `climbTimerRef`, `matchPhase !== 'round_reveal'`, `lastAnimatedRoundRef.current !== roundId`) en `VersusMultiTowerVisual.tsx`.
   - **Decisión de diseño:** Evolucionar `VersusMultiTowerVisual.tsx` para que delegue el renderizado real de la torre al nuevo sistema compartido `TowerScene` (reemplazando las cajas rectangulares independientes por la arquitectura monumental compartida con `FLOOR_STEP = 76`, módulos infinitos, sombras ancladas y carriles para 2–4 jugadores), preservando al mismo tiempo todos los contratos `data-testid` y la deduplicación autoritativa por `roundId`.
2. **`src/hooks/useMobileKeyboardViewport.ts`** ya implementa un controlador compartido basado en `window.visualViewport` (`resize`, `scroll`, `--vv-height`, `--vv-offset-top`, `--vv-keyboard-inset`, `data-keyboard-open`) con tests de regresión propios.
   - **Decisión de diseño:** Reutilizar y ampliar suavemente `useMobileKeyboardViewport` para exponer también `keyboardInset` y `visibleHeight` (más un soporte opcional de simulación exclusiva de desarrollo/pruebas), integrándolo en el sistema compartido de preguntas y en `VersusArenaView`.
3. **36 temáticas reales:** Verificadas en `src/game/catalog.ts` (`19` categorías + `17` franquicias = `36`) y `src/pixel/towerThemes.ts`. Todas se registrarán en un catálogo maestro `src/game/towerSceneRegistry.ts` vinculado a los 8 arquetipos de T0:
   - `naruto` → **Atalaya Konoha** (recursos completos migrados de T1.3: `konoha_tower.png`, `konoha_backdrop.png`, `konoha_inf_base.png`, `konoha_inf_mod_0..3.png`).
   - `one-piece` → **Mástil Sunny** (recursos completos migrados de T1.3: `sunny_tower.png`, `sunny_backdrop.png`, más soporte modular infinito para modos infinitos).
   - Otras `34` temáticas → adaptador de compatibilidad que conserva su `TowerThemeConfig` (paleta, pináculo, clima y arquitectura) sin imágenes erróneas ni errores de carga.
4. **Recursos de Luffy (40 fotogramas):** Migración de `luffy_climb_t13.png` (`2560×192`, 40 frames de `64×192`, ancla `{ x: 32, y: 187 }`) a `src/assets/towers/luffy_climb_40f.png`, sin tocar `src/assets/avatars/luffy_strawhat/spritesheet.png`.

---

## 3. Plan de archivos a crear / modificar en T2

### Archivos nuevos (sistema compartido y assets migrados)
- `src/assets/towers/` — Assets finales aprobados en T1.3:
  - `konoha_tower.png`, `konoha_backdrop.png`, `konoha_inf_base.png`, `konoha_inf_mod_0.png`..`3.png`
  - `sunny_tower.png`, `sunny_backdrop.png`, `sunny_inf_base.png`, `sunny_inf_mod_0.png`..`3.png` (módulos infinitos coherentes para Sunny en Infinito/Supervivencia/Versus)
  - `luffy_climb_40f.png` (hoja de 40 fotogramas de agarre continuo de 2 brazos y sombrero intacto)
- `src/game/towerSceneRegistry.ts` — Constante global `FLOOR_STEP = 76`, registro completo de las 36 temáticas con los 8 arquetipos de T0, configuración cinematográfica y adaptador de compatibilidad.
- `src/components/tower/TowerScene.tsx` — Componente central compartido (capas, torres finitas 7F e infinitas 30+, multipersonaje 1–4 carriles, sesiones concurrentes por `playerId`, sombras ancladas al suelo, Luffy 40f + animaciones V3.1, cámara estable independiente del teclado).
- `src/components/tower/TowerCinematicIntro.tsx` — Presentación cinematográfica compartida de 5 estados (`0–0.5 s` torre completa → `0.5–1.5 s` difuminado de 1 s con `cubic-bezier(0.37, 0, 0.63, 1)` → `1.5–3.5 s` permanencia de 2 s → `3.5 s+` zoom + salida temática → `¡COMIENCEN!` → Pregunta 1).
- `src/components/tower/TowerQuestionOverlay.tsx` — Composición unificada estilo referencia `1792×850` (tarjeta abajo-izquierda, solo `<input>` verde claro con nombre canónico en acierto, `RESPUESTAS SELLADAS` a la derecha en escritorio / botón compacto `Selladas · N` en móvil, adaptación `visualViewport` al teclado virtual).
- `tests/loteT2TowerScene.test.ts` — Batería de pruebas unitarias y de integración T2 (36 temáticas, `FLOOR_STEP = 76`, 7 pisos finitos, 30+ pisos infinitos, multipersonaje 1–4 carriles, tiempos cinematográficos, teclado virtual y renderizado en los 5 modos).

### Archivos existentes a evolucionar (sin tocar reglas ni motores)
- `src/hooks/useMobileKeyboardViewport.ts` — Exponer `keyboardInset` y `visibleHeight` junto a `isKeyboardOpen` y `ensureFormVisible` (retrocompatible 100 %).
- `src/components/TowerVisual.tsx` — Re-exportar `FLOOR_STEP` y mantener compatibilidad con utilidades (`sampleAscentFrame`, `advanceAscentElapsedMs`, etc.).
- `src/components/GamePlayScreen.tsx` — Integrar `TowerScene` + `TowerCinematicIntro` + composición de preguntas/selladas/teclado para Clásico e Infinito.
- `src/components/SurvivalPlayScreen.tsx` — Integrar `TowerScene` (infinito multipersonaje) + `TowerCinematicIntro` + adaptación móvil/teclado.
- `src/components/VersusPlayScreen.tsx` — Integrar `TowerScene` (infinito 2 carriles) + `TowerCinematicIntro` + adaptación móvil/teclado.
- `src/components/versus-online/VersusMultiTowerVisual.tsx` y `src/components/versus-online/VersusArenaView.tsx` — Sustituir la torre rectangular independiente por `TowerScene` compartido (2–4 jugadores autoritativos del servidor) e integrar adaptación móvil/teclado + `Selladas · N`.
