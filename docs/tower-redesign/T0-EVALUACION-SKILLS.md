# LOTE T0 — Evaluación de Skills, Herramientas y Propuesta de Skill Propia

**Fecha:** 2026-12-07  
**Nota de cumplimiento:** No se instaló ninguna skill externa, no se ejecutaron scripts externos y no se añadieron dependencias en `package.json`.

---

## 1. Skills ya Presentes en el Repositorio (`.agents/skills/`)

| Nombre | Origen / Licencia | Especialidad | Archivos Clave Inspeccionados | Utilidad para ANIME TOWER |
|---|---|---|---|---|
| `pixel-art` (PixelForge v1.0.0) | Local en `.agents/skills/pixel-art/` · **MIT** (`LICENSE.txt`) | Motor Python (Pillow) completo para pixel art: personajes por capas, tilesets (16-tile Wang, 47-tile Blob, isométrico 2:1), VFX, 9-slice UI, limpieza AI, QA automático (`quality_audit.py`) y paletas | `SKILL.md`, `engine/*.py`, `scripts/tileset_gen.py`, `scripts/quality_audit.py`, `palettes/*.json`, `references/tileset_rules.md` | **Crítica (Categoría B):** Permite generar, auditar (cero anti-aliasing, cero píxeles huérfanos, *seamless wrap*, conformidad de paleta) y exportar tilesets arquitectónicos de torres en PNG determinista |
| `sprite-animation` | Local en `.agents/skills/sprite-animation/` | Principios de animación 2D: *timing & spacing*, anticipación, *squash & stretch*, ciclos de salto/escalada, pivotes y spritesheets | `SKILL.md`, `references/core-cycles.md`, `references/timing-and-spacing.md`, `references/spritesheets-and-export.md` | **Alta (Categoría C):** Base directa para sincronizar animaciones de ascenso, aterrizaje y efectos ambientales de las torres |

---

## 2. Evaluación de Skills Externas (Categorías A, B, C, D)

### Categoría A — Game UI y Experiencia Visual

| Skill | Autor / Repo / URL | Licencia y Riesgos | Compatibilidad y Actividad | Utilidad Concreta y Conflictos | Veredicto |
|---|---|---|---|---|---|
| `game-ui-design` | `omer-metin/skills-for-antigravity` (`https://github.com/omer-metin/skills-for-antigravity`) | **Apache-2.0** (origen Vibeship). Sin dependencias ni uso de red. Riesgo bajo | Compatible con Antigravity (`SKILL.md` + `references/`). Inspeccionada en repo | **Alta:** Aporta jerarquía HUD en acción (*Clarity in chaos*, *Safe Zones*, visibilidad contextual). **Conflicto parcial:** Su enfoque *controller-first* (overscan TV 5–10%) y regex rígido `< 14px` no aplica literalmente a web con teclado ni micro-etiquetas de torre | **RECOMENDADA (criterio metodológico)** |
| `frontend-design` | Anthropic (`https://github.com/anthropics/skills/tree/main/skills/frontend-design`) | **Apache-2.0** (`LICENSE.txt`). Puramente instructiva, sin scripts ni red | Oficial, compatible con Antigravity (`SKILL.md`). Activa | **Media-Alta:** Excelente contra diseños genéricos (*anti-slop*), fomenta dirección estética intencional y composición. **Conflicto:** No es específica de videojuegos ni pixel art; debe supeditarse a los tokens JRPG de ANIME TOWER | **RECOMENDADA como apoyo de composición** |
| `pixel-design` | `umfhero/skills` (`https://github.com/umfhero/skills`) | **Sin archivo `LICENSE` en raíz** (riesgo legal si se copia código verbatim). No indexada públicamente bajo esa ruta en búsquedas recientes; verificada previamente en Lote V5 | Parcial (CSS/TSX opinado) | **Baja / Conflictiva:** Aporta la regla de reutilizar tokens existentes (`adoption.md`), pero su paleta clara (`#f6f7fb`), `border-radius: 5px–8px` e iconos propios chocan frontalmente con la estética nocturna 16-bit de ANIME TOWER | **DESCARTADA (conflicto visual + falta de licencia clara)** |

### Categoría B — Pixel Art y Escenarios 2D

| Skill | Autor / Repo / URL | Licencia y Riesgos | Utilidad y Conflictos | Veredicto |
|---|---|---|---|---|
| `codixel` | `mankidev/codixel` (`https://github.com/mankidev/codixel`) | **MIT**. Sin riesgo legal | Metodología sólida de checklist para sprites y VFX por código, pero redundante frente a `pixel-art` (PixelForge) que ya está instalado y tiene motor Python + QA | **OPCIONAL / NO NECESARIA** (cubierta por `pixel-art`) |
| `summer` (`pixel-art`) | `SummerEngine/summer` (`https://github.com/SummerEngine/summer`) | Repo de motor externo | Reglas básicas de grid y paleta; inferior en profundidad técnica a `pixel-art` local | **DESCARTADA** (redundante) |
| `pixel-art-animator` | `willibrandon/pixel-art-animator` (`https://github.com/willibrandon/pixel-art-animator`) | Repo comunitario | Enfocada en ciclos de sprites; ya cubierto por `sprite-animation` local | **DESCARTADA** (redundante) |

### Categoría C — Animación 2D, Cámara 2D y Cinemáticas

| Skill | Autor / Repo / URL | Licencia y Riesgos | Utilidad y Conflictos | Veredicto |
|---|---|---|---|---|
| `framer-motion` / `framer-motion-skill` | `Mindrally/skills` / `jonathanhatchi/framer-motion-skill` (`https://github.com/jonathanhatchi/framer-motion-skill`) | Revisar licencia por repo antes de copiar; guía de uso `motion/react` v12+ | **Alta:** ANIME TOWER ya tiene `"motion": "^12.23.24"` instalado en `package.json`. Útil para orquestar `AnimatePresence`, `useMotionValue` y secuencias de cámara sin re-renders | **RECOMENDADA (referencia de patrones `motion`)** |
| `dot-skills` (Framer Motion perf) | `pproenca/dot-skills` | Experimental | Reglas de rendimiento (`LazyMotion`, GPU-only transforms) muy útiles para no degradar FPS en móviles con 4 avatares + fondo canvas | **RECOMENDADA como guía de rendimiento** |

### Categoría D — Dirección Artística y Sistemas Visuales
No existe en el catálogo público una skill externa que combine específicamente *arquitectura de torres anime Chibi JRPG 16-bit + cámara cinematográfica por rondas + reglas de 36 temáticas*. Por ello, la **skill propia `anime-tower-art-direction`** es la pieza faltante clave.

---

## 3. Evaluación de Herramientas y Bibliotecas (Sin Instalar en T0)

| Categoría | Herramienta / Librería | Licencia | Rol Recomendado en ANIME TOWER | Necesidad |
|---|---|---|---|---|
| **Editor Pixel Art** | **PixelForge (`.agents/skills/pixel-art`)** + **Pixelorama** (web/desktop, **MIT**) o **Aseprite** (propietario ~$20, exporta JSON/PNG) | MIT / EULA | PixelForge permite generación y QA automatizado por Python; Pixelorama/Aseprite sirven si el propietario desea retoque manual de tilesets | **PixelForge ya disponible**; Pixelorama opcional |
| **Tilesets / Mapas 2D** | **LDtk** (**MIT**) o **Tiled** (GPLv2+ app, mapas propios BSD/JSON) | MIT / GPLv2+ | Solo útiles si en Lote T2+ las localizaciones o torres complejas se editan como tilemaps JSON multi-capa | **No necesaria en T1** (evaluar en fase de localizaciones) |
| **Animación React / Cámara** | **`motion` (`^12.23.24`, ya instalada)** + **CSS Transitions/Keyframes** + **`requestAnimationFrame` existente** | MIT (ya en `package.json`) | `motion` gestiona la cámara 2D (`scale`, `y`), *dimming* de capas y entrada/salida del panel de pregunta sin añadir dependencias | **LISTA PARA USAR (0 dependencias nuevas)** |
| **GSAP** | GreenSock (licencia estándar restrictiva para ciertos usos comerciales) | Propietaria / Standard | Potente para timelines, pero innecesaria teniendo `motion` v12 + rAF nativo ya integrados | **DESCARTADA** (redundante + licencia) |

---

## 4. Propuesta de Skill Propia: `anime-tower-art-direction`

Se propone crear (en Lote T1, tras aprobación) una skill interna del proyecto bajo `.agents/skills/anime-tower-art-direction/`:

```text
.agents/skills/anime-tower-art-direction/
├── SKILL.md                          # Flujo obligatorio, reglas de escala, luz top-left, checklist QA
└── references/
    ├── character-coherence.md        # Escala 64x96 Chibi V3.1, contornos #080B16, hue-shifting, contraste
    ├── tower-architecture-bible.md   # Anatomía continua (base/cuerpo/terrazas/coronación) y arquetipos
    ├── themes-and-materials.md       # Paletas y materiales por temática (madera, piedra, acero, neón)
    ├── scene-composition-camera.md   # Capas, cámara 2D, secuencia cinematográfica y oscurecimiento HUD
    ├── anti-patterns.md              # Errores prohibidos (cajas CSS, gaps entre pisos, blur, paneles opacos)
    └── visual-qa-checklist.md        # Revisión obligatoria mediante capturas desktop (1280x800) y móvil (390x844): métricas nativas (piso 64-72px), contraste de carril, ausencia de mixels y pipeline offline con PixelForge (quality_audit.py pre-build)
```
