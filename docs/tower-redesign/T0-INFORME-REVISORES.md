# LOTE T0 — Informe de Revisiones Independientes (Fase 10)

**Fecha:** 2026-12-07  
**Metodología:** Dos revisores independientes (`research` subagents) contrastaron todos los documentos de `docs/tower-redesign/` contra el código y assets reales del repositorio. Todas las observaciones críticas fueron incorporadas en los documentos de T0.

---

## 1. Resumen del Revisor A — Dirección Artística, Pixel Art y Animación 2D

| # | Hallazgo Concreto | Severidad | Resolución Aplicada en T0 |
|---|---|---|---|
| A1 | **Contradicción de escala nativa:** Un Chibi V3.1 (`64×96`, cuerpo `64px`) a `1:1` sobre un piso de `38–40px` taparía la cornisa superior (`TowerVisual` actual lo reduce a `40px`, `0.625×`) | **Crítica** | Se fijó en `T0-DIRECCION-ARTISTICA.md` la métrica nativa del tileset: piso de `64–72px` nativos de alto y `224–264px` de ancho, con avatar mostrado a `0.65×–0.75×` (~`42–48px` cuerpo) para garantizar holgura arquitectónica |
| A2 | **Uso real de `PIXEL_PALETTE` vs. `towerThemes.ts`:** `makePalette()` ya usa hexadecimales externos a los 28 colores base | **Media** | Aclarado en `T0-DIRECCION-ARTISTICA.md`: `PIXEL_PALETTE` ancla la UI y contornos (`#080B16`), mientras cada arquetipo usa rampas *hue-shifted* indexadas (3–4 tonos/material) |
| A3 | **Falta catálogo cerrado de arquetipos y tamaño de pináculos (`16×10`):** Las 19 categorías tenían propuestas dispersas y los pináculos `16×10` eran muy pequeños | **Alta** | Se cerró un catálogo de **8 arquetipos arquitectónicos maestros** en `T0-INVENTARIO-TORRES-TEMATICAS.md` y se definió el salto de pináculos a `32×24` / `48×28 px` |
| A4 | **Riesgo de contraste figura-fondo y oclusión de pies:** Fachadas detalladas y barandillas frontales pueden tapar `anchor.y: 91` o `AvatarAscentVfx` | **Alta** | Se añadieron reglas de **zona limpia de carril** (fondo desaturado/oscuro tras los avatares) y **altura máxima de barandilla (`<= 5px` nativos)** en `T0-DIRECCION-ARTISTICA.md` |
| A5 | **Riesgo de *mixels* en zoom fraccionario (`1.45–1.85×`) y luz de localizaciones:** El zoom fraccionario vibra en paneo y los ejemplos diurnos chocan con la UI nocturna `#080B16` | **Alta** | Se fijaron escalas limpias en reposo (`1.0×`, `1.5×`, `2.0×`) y la regla estricta de **iluminación nocturna, crepuscular o de tormenta** para todas las localizaciones futuras (`T0-LOCALIZACIONES-FUTURAS.md`) |
| A6 | **Pipeline offline de PixelForge:** Faltaba precisar que `pixel-art` corre pre-build, no en runtime | **Media** | Precisado en `T0-EVALUACION-SKILLS.md` dentro de `anime-tower-art-direction` |

---

## 2. Resumen del Revisor B — Arquitectura Técnica y UX de Videojuegos

| # | Hallazgo Concreto | Severidad | Resolución Aplicada en T0 |
|---|---|---|---|
| B1 | **Motor rAF único vs. ascensos simultáneos (1–4 jugadores):** `TowerVisual.tsx` solo maneja una `ascentSessionRef`, insuficiente para `round_reveal` en Versus Online | **Crítica** | Se especificó en `T0-ARQUITECTURA-PROPUESTA.md` un mapa de sesiones concurrentes (`Map<playerId, AscentSession>`) y el modelo unificado `TowerParticipant[]` |
| B2 | **Estados omitidos y `variant="horizontal"`:** Faltaban `handoff`, `roulette`, `podium` y `closed` en la tabla de traducción, y no se aclaraba el retiro de `variant="horizontal"` | **Alta** | Añadidos los 4 estados a `T0-ARQUITECTURA-PROPUESTA.md` y confirmada la **deprecación de `variant="horizontal"`** en favor de la torre vertical con cámara en móvil |
| B3 | **Fórmula de cámara (`transform-origin: center bottom`) y `filter: brightness()`:** `center bottom` falla en pisos `> 7`, y `brightness()` animado penaliza GPU móvil | **Alta** | Sustituido por cálculo de punto focal desacoplado (`translate(cx, targetY) scale(zoom) translate(-axisX, -floorY)`) y scrim compositor-only (`opacity` + foco emisivo en piso activo) |
| B4 | **Conflicto de `round_reveal` (`4,000 ms`) en Versus Online:** `VersusSealedAnswersPanel` competiría con la animación de ascenso si ambos ocupan el centro | **Crítica** | Definida coreografía dividida en `T0-EXPERIENCIA-CINEMATOGRAFICA.md`: `0–1.4s` ascenso iluminado (con tira compacta sin tapar torre) → `1.4–4.0s` foco en `VersusSealedAnswersPanel` (o inmediato si `advancedPlayerIds.length === 0`) |
| B5 | **`round_announcement` y reconexión tardía:** No debía bloquear foco/input en `round_open`, y faltaba umbral de reconexión en `introEndsAt` | **Media** | Declarado `pointer-events: none` no bloqueante y umbral de salto directo (`< 750ms` restantes) |
| B6 | **Oclusión en `1280×800` y presupuesto en `390×844` con teclado (`--vv-keyboard-inset`):** El diálogo central taparía el piso si se centra en pantalla, y `VersusArenaView.tsx` aún no usa `useMobileKeyboardViewport` | **Crítica** | Fijado encuadre en el **tercio superior visible**, colapso de `SELLADAS`/roster a chips/drawer en móvil con teclado abierto, e integración explícita de `useMobileKeyboardViewport` en `VersusArenaView.tsx` |
| B7 | **`prefers-reduced-motion` y precarga de assets:** Faltaba cubrir saltos de ventana `> 7`, `useShakeAnimation` y precarga al cambiar temática en ruleta | **Media** | Añadidos fundidos de `150ms` para ventana `> 7`, supresión de shake/partículas y estrategia de precarga por arquetipo en `T0-EXPERIENCIA-CINEMATOGRAFICA.md` y `T0-ARQUITECTURA-PROPUESTA.md` |
