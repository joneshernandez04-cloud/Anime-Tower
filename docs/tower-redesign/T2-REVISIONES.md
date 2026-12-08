# LOTE T2 — REVISIONES INDEPENDIENTES

> **Fecha:** 2026-12-07
> **Alcance auditado:** Sistema compartido de torres (`TowerScene`, `TowerCinematicIntro`, `TowerSealedAnswersWidget`, `towerSceneRegistry.ts`, `useMobileKeyboardViewport.ts`), migración de recursos Diorama V2 (`src/assets/towers/`), e integración en los 5 modos (`GamePlayScreen`, `SurvivalPlayScreen`, `VersusPlayScreen`, `VersusMultiTowerVisual`, `VersusArenaView`).
> **Estado global:** **APROBADO** por los 3 revisores independientes (0 hallazgos críticos o altos pendientes).

---

## Resumen Ejecutivo

| Revisor | Especialidad | Ronda 1 | Ronda 2 (Post-correcciones) | Bloqueantes |
| :--- | :--- | :--- | :--- | :---: |
| **Revisor A** | Arquitectura, rendimiento y renderizado | **APROBADO CON OBSERVACIONES** | Observación `rAF` corregida | 0 |
| **Revisor B** | Arte, coherencia pixel art y animaciones | **APROBADO CON OBSERVACIONES** | Observación etiqueta Luffy corregida | 0 |
| **Revisor C** | Gameplay, UX y dispositivos móviles | **RECHAZADO** (4 hallazgos ALTO) | **APROBADO CON OBSERVACIONES** | 0 |

---

## 1. Revisor A — Arquitectura, Rendimiento y Renderizado

- **Dictamen:** **APROBADO CON OBSERVACIONES** *(sin bloqueantes)*
- **Verificaciones clave:**
  - Registro completo de las **36 temáticas reales** de `src/game/catalog.ts` mapeadas a los 8 arquetipos maestros de T0; `naruto` y `one-piece` resuelven al motor Diorama V2 (`src/assets/towers/`), y las 34 restantes al adaptador `CompatTowerFacade` sin romper ninguna temática.
  - `FLOOR_STEP = 76` unificado entre modo finito (7 pisos reales en Clásico) y modo infinito (ventana deslizante con suelo base + módulos continuos para 30+ pisos sin desalineación).
  - Separación estricta respetada: cero cambios en motores de juego, reglas competitivas, `versusMatchEngine.ts`, `versusQuestionProvider.ts`, `versusRanking.ts`, `scoring.ts` ni `survivalEngine.ts`.
  - Múltiples carriles concurrentes (1–4 jugadores) con sesiones independientes en `TowerScene` y deduplicación autoritativa por `roundId` preservada en `VersusMultiTowerVisual`.
- **Observación atendida:**
  - **Estabilidad del bucle `requestAnimationFrame` en `TowerScene.tsx`:** Se reemplazó la dependencia directa del objeto `sessions` en el `useEffect` del bucle `rAF` por un booleano derivado `hasActiveClimb` + refs estables (`sessionsRef`, `participantsRef`), eliminando cancelaciones y reinicios innecesarios de `rAF` por frame.

---

## 2. Revisor B — Arte, Coherencia Pixel Art y Animaciones

- **Dictamen:** **APROBADO CON OBSERVACIONES** *(sin bloqueantes)*
- **Verificaciones clave:**
  - Los 15 recursos migrados a `src/assets/towers/` (`konoha_tower.png`, `konoha_backdrop.png`, `konoha_inf_base.png`, `konoha_inf_mod_0..3.png`, `sunny_tower.png`, `sunny_backdrop.png`, `sunny_inf_base.png`, `sunny_inf_mod_0..3.png`, `luffy_climb_40f.png` de `2560×192`) conservan píxeles exactos y `image-rendering: pixelated`.
  - Los spritesheets Chibi V3.1 en `src/assets/avatars/` permanecen intactos.
  - Animación de Luffy de 40 frames (`luffy_climb_40f.png`): sombrero sin recortes (`overflow-visible`), dos brazos originales anclados en tracción continua durante el ascenso y aterrizaje limpio.
  - Sombras ancladas duales en `TowerScene.tsx`: la sombra de origen se desvanece progresivamente en la plataforma de partida mientras la sombra destino emerge en la plataforma superior antes del aterrizaje (sin sombra flotante viajando en el aire).
  - Intro cinematográfica (`TowerCinematicIntro.tsx`): `0–0.5 s` torre completa → `0.5–1.5 s` difuminado de entrada exacto de `1.0 s` (`cubic-bezier(0.37, 0, 0.63, 1)`, nunca acortado a `0.45 s` bajo `reduced motion`) → `1.5–3.5 s` permanencia de `2.0 s` → zoom y salida suave → `¡COMIENCEN!`.
- **Observación atendida:**
  - **Etiqueta de jugador en multijugador sobre Luffy 40f:** Se añadió el badge de nombre con `accentHex` sobre `LuffyProductionClimbSprite` en `TowerScene.tsx` cuando `participants.length > 1`, igualando el comportamiento del resto de avatares.

---

## 3. Revisor C — Gameplay, UX y Dispositivos Móviles

### Ronda 1 — **RECHAZADO** (4 hallazgos ALTO)
1. **ALTO — Feedback de respuesta correcta inconsistente en Versus Local y Supervivencia:** Ambos modos seguían mostrando el banner verde heredado (`rpg-panel-green`) en lugar de iluminar únicamente el `<input>` en verde claro con el nombre canónico y retirar la tarjeta antes de iniciar el ascenso.
2. **ALTO — `TowerSealedAnswersWidget` incompleto en 3 modos:** `VersusPlayScreen` y `SurvivalPlayScreen` mantenían paneles `<aside>` propios sin botón compacto móvil `Selladas · N`, y `VersusArenaView` mostraba un historial móvil duplicado debajo de la tarjeta.
3. **ALTO — Desmontaje de `TowerScene` al abrir el teclado virtual móvil:** `VersusPlayScreen` y `SurvivalPlayScreen` desmontaban la torre embebida al activarse `isKeyboardOpen`.
4. **ALTO — `VersusArenaView` no sustituía el valor del `<input>` por `canonicalAnswer` ni suprimía el banner verde redundante en estado `accepted`.**

### Correcciones aplicadas antes de Ronda 2
- **`src/components/VersusPlayScreen.tsx` y `src/components/SurvivalPlayScreen.tsx`:**
  - `TowerScene` (`layout="stage"`) montada permanentemente en `absolute inset-0 z-0`, completamente independiente de `isKeyboardOpen`; el formulario inferior se eleva con `keyboardInset`.
  - Al aceptar respuesta: `setInputValue(verdict.canonicalAnswer)`, `<input>` en verde claro (`bg-[#86EFAC]`, `border-[#166534]`, `text-[#080B16]`, `readOnly`, `data-correct="true"`), sin banner verde. Tras `950 ms`, se oculta la tarjeta (`setIsCardDismissedForAscent(true)`) y se ejecuta el ascenso (`1050 ms`) antes de pasar a `handoff`.
  - Integración completa de `TowerSealedAnswersWidget` (`variant="desktop"` en escritorio y `variant="mobile"` con `isKeyboardOpen` en móvil).
- **`src/components/versus-online/VersusArenaView.tsx`:**
  - Sincronización de `answerInput` con `privateFeedback.canonicalAnswer` cuando `status === 'accepted'`, `<input>` en verde claro, supresión del banner verde redundante en `accepted` (preservando el `label` accesible y los banners de `duplicate`/`invalid`), y clase `hidden lg:block` en `HISTORIAL GLOBAL SELLADO` para evitar duplicación móvil.
- **`src/components/tower/TowerSealedAnswersWidget.tsx`:**
  - Deduplicación corregida (recorrido forward + `.reverse()`) para preservar la capitalización canónica original.

### Ronda 2 — **APROBADO CON OBSERVACIONES** *(sin bloqueantes)*
- Los 4 hallazgos ALTO fueron verificados directamente en código fuente y confirmados como **RESUELTOS**.
- Reglas y motores de juego confirmados sin alteraciones.
- **Observaciones menores de seguimiento (no bloqueantes para cierre de T2):**
  1. Limpiar `ascentTimeoutRef.current` y resetear `setIsCardDismissedForAscent(false)` en el efecto de reinicio por `runKey` de `VersusPlayScreen.tsx`.
  2. Cambiar `disabled={!canSubmit}` a `readOnly` en el estado `accepted` del `<input>` de `VersusArenaView.tsx` para evitar `disabled:opacity-75` sobre `#86EFAC`.
  3. Ocultar el botón móvil `Selladas · N` en `SurvivalPlayScreen.tsx` durante `isCardDismissedForAscent` para despejar al 100% la escena de ascenso.
  4. Mostrar `tagLabel` (Rojo/Azul y P1–P4) también dentro del drawer móvil de `TowerSealedAnswersWidget.tsx` y capturar evidencia visual móvil adicional en las pantallas reales en el siguiente lote.
