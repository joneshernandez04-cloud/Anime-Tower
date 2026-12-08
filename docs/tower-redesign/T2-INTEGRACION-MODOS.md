# LOTE T2 — INTEGRACIÓN EN LOS CINCO MODOS DE JUEGO

---

## 1. Matriz de integración por modalidad

| Modalidad | Archivo modificado | Torre integrada | Intro cinematográfica | Reglas / Motores tocados |
|---|---|---|---|---|
| **Clásico (7F)** | [GamePlayScreen.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/GamePlayScreen.tsx) | `TowerScene` (`mode="classic"`, `layout="stage"`, 7 pisos exactos) | `TowerCinematicIntro` (`0.5s` + `1.0s` difuminado + `2.0s` + zoom + `¡COMIENCEN!`) | Ninguno |
| **Infinito** | [GamePlayScreen.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/GamePlayScreen.tsx) | `TowerScene` (`mode="infinite"`, ventana deslizante sin techo) | `TowerCinematicIntro` | Ninguno |
| **Supervivencia** | [SurvivalPlayScreen.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/SurvivalPlayScreen.tsx) | `TowerScene` (`mode="infinite"`, multipersonaje `1–4` carriles + eliminados en `defeat`) | `TowerCinematicIntro` tras ruleta | Ninguno (`survivalEngine.ts` intacto) |
| **Versus Local** | [VersusPlayScreen.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/VersusPlayScreen.tsx) | `TowerScene` (`mode="infinite"`, 2 carriles diferenciados sobre una sola torre) | `TowerCinematicIntro` con nota de bando inicial | Ninguno |
| **Versus Online** | [VersusMultiTowerVisual.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/versus-online/VersusMultiTowerVisual.tsx) y [VersusArenaView.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/versus-online/VersusArenaView.tsx) | `VersusMultiTowerVisual` delega en `TowerScene` (`mode="infinite"`, `2–4` carriles autoritativos del servidor) | `VersusIntroStage` sincronizada con `introEndsAt` del servidor | Ninguno (`versusMatchEngine.ts`, `versusQuestionProvider.ts`, `versusRanking.ts` intactos) |

---

## 2. Composición de preguntas, feedback verde y selladas

- **Feedback original conservado (Fase 9.1):** En `GamePlayScreen`, al aceptar una respuesta se mantiene la misma tarjeta de pregunta, se rellena el `<input>` con el nombre canónico completo en verde claro (`#86EFAC` / borde `#166534` / texto `#080B16` en negrita), suena `soundEngine.play('correct')`, se mantiene `~1.15 s`, y después se retiran tarjeta y panel sellado para mostrar el ascenso despejado del personaje.
- **Selladas escritorio vs móvil:** `TowerSealedAnswersWidget` renderiza el panel lateral `RESPUESTAS SELLADAS` en escritorio y el botón compacto `Selladas · N` con cajón desplegable en móvil.
- **Autoridad del servidor en Versus Online:** Los ascensos en `VersusMultiTowerVisual` siguen estrictamente deduplicados por `roundId` dentro de `matchPhase === 'round_reveal'`; ningún jugador asciende anticipadamente antes del cierre de ronda.

---

## 3. Teclado virtual y `visualViewport` (Fase 10)

- [useMobileKeyboardViewport.ts](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/hooks/useMobileKeyboardViewport.ts) reutilizado y ampliado de forma retrocompatible para exponer `keyboardInset`, `visibleHeight`, `offsetTop`, `isKeyboardOpen` y `ensureFormVisible`.
- **Cámara independiente:** `TowerScene` ignora reducciones verticales puras de altura en anchos móviles para que la cámara de la torre nunca salte ni baje al abrir el teclado.
- **Elevación de tarjeta:** `GamePlayScreen`, `SurvivalPlayScreen`, `VersusPlayScreen` y `VersusArenaView` aplican `keyboardInset` al contenedor de la pregunta para mantener enunciado, campo `<input>` y botón de confirmar por encima del teclado.
- **Auto-cierre de selladas:** `TowerSealedAnswersWidget` cierra automáticamente su cajón móvil cuando `isKeyboardOpen` pasa a `true`.
- **Simulación de desarrollo:** El botón `⌨ Teclado móvil` permanece exclusivamente dentro del prototipo de pruebas (`docs/tower-redesign/prototypes/t1/`), nunca en los controles de producción.
