# LOTE T1 — Informe de Revisiones Independientes (Fase 11)

**Fecha:** 2026-12-07  
**Metodología:** Dos revisores independientes (`research` subagents) inspeccionaron directamente los PNGs, el `qa_report.json`, el código del prototipo y las capturas reales en `1280×800` y `390×844`.

---

## 1. Revisor A — Arte, Pixel Art y Coherencia Estética

### Veredicto General
- **Diferenciación estructural real confirmada:** Atalaya Konoha (pagoda cerrada de mampostería, madera, shoji y tejados curvos) y Mástil Sunny (casco curvo, mascarón solar-león, mástil central, jarcias y velas) representan arquitecturas genuinamente distintas, no un recolor.
- **Coherencia Personajes + Torre + Fondo:** Muy cercana a un mismo videojuego 16-bit (proporciones chibi coherentes, lectura excelente de Naruto y Goku sobre el nicho oscuro de Konoha, buena separación cromática).

### Hallazgos Concretos y Plan de Resolución

| # | Hallazgo del Revisor A | Estado / Acción |
|---|---|---|
| A1 | **`qa_report.json` vacío por ejecución al importar `processPixelAssets.mjs`** | **CORREGIDO EN T1:** Se protegió `processAll()` con guard de ejecución directa y se regeneró `qa_report.json` con las 4 métricas PASS verificadas |
| A2 | **Base de Konoha "flotando" al hacer zoom en Piso 1** (el fondo tiene menor paralaje que la torre) | **Planificado para Lote T2:** Añadir faldón/extensión inferior de terreno solidaria al pedestal de la torre para que nunca se despegue del suelo en zoom |
| A3 | **Mixels de relación fondo/torre en zoom** (al ampliar la torre `1.65×` mientras el fondo solo escala `1.10×`) | **Planificado para Lote T2:** Evaluar renderizado en buffer lógico común con escalado entero *nearest-neighbor* (`1×` / `2×`) |
| A4 | **Dithering ancho 50/50 en cielo/mar e integración casco–mar en Sunny** | **Planificado para Lote T2:** Acortar bandas de dithering, añadir oleaje orgánico y línea de flotación con espuma en la base del Sunny |
| A5 | **Iluminación `top-left` más marcada en fachada y *sel-out* en velas blancas** | **Planificado para Lote T2:** Sombrear el flanco derecho de Konoha/casco Sunny y suavizar contorno negro puro en velas crema con *sel-out* |

---

## 2. Revisor B — Cámara, Experiencia Cinematográfica y UX

### Veredicto General
- Presentación monumental de torre completa, punto focal configurable desde `anchors.json`, scrim compositor-only (sin `filter: brightness()`), excelente legibilidad de preguntas largas en `1280×800` y `390×844` sin tapar al personaje.

### Hallazgos Concretos y Plan de Resolución

| # | Hallazgo del Revisor B | Estado / Acción |
|---|---|---|
| B1 | **Bug de salto a Piso 1 durante `land` tras `climb` + colisión de `autoTimerRef`** | **CORREGIDO EN T1:** `climbProgress` permanece en `1` durante `land`, y se separó `landTimerRef` de `autoTimerRef` |
| B2 | **Solapamiento inferior en `390×844` (`bottom: 98px`), `LOTE T1` partido en 2 líneas e `<input>` de `14px` (auto-zoom iOS)** | **CORREGIDO EN T1:** Ajustado `bottom: 134px` en móvil, `whitespace-nowrap` en badge `LOTE T1`, títulos compactos móvil, `<input>` en `text-base` (`16px`) y `min-h-[44px]` |
| B3 | **Banner de ronda hardcodeado (`ATALAYA KONOHA · PISO 1 / RONDA 1`) y falta de `aria-live` / listener `matchMedia`** | **CORREGIDO EN T1:** Banner dinámico según escena y piso, región `aria-live="polite"` y listener `change` de `prefers-reduced-motion` |
| B4 | **Seguimiento de cámara por `rAF` con `setState` vs. `MotionValue` y `top` → `transform`** | **Planificado para Lote T2:** Migrar seguimiento de ascenso y beacon a `useMotionValue` + `translate3d` en el componente compartido de producción |
| B5 | **Integración con `100dvh` + `useMobileKeyboardViewport` en producción** | **Planificado para Lote T2:** Adoptar `useMobileKeyboardViewport` y `.keyboard-safe-main` en los 5 modos (incluyendo `VersusArenaView.tsx`) |
