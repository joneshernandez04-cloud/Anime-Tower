# LOTE T1 — Skills Instaladas y Entorno de Producción Artística

**Fecha:** 2026-12-07  
**Fase:** T1 — Fase 0 (Auditoría e instalación de skills recomendadas en T0)

---

## 1. Inventario de Skills Activas en `.agents/skills/`

| Skill | Estado | Origen / Repositorio | Licencia | Dependencias | Uso en Lote T1 |
|---|---|---|---|---|---|
| **`pixel-art`** (PixelForge v1.0.0) | Ya disponible localmente | `.agents/skills/pixel-art/` | **MIT** (`LICENSE.txt`) | Python + Pillow (scripts CLI) | Referencia metodológica de disciplina pixel art (rampas *hue-shifted*, cero AA, 1-bit alpha, `selout` `#080B16`, auditoría QA) adaptada en Node 22 para procesamiento y QA determinista de los PNGs |
| **`sprite-animation`** (v1.0.0) | Ya disponible localmente | `.agents/skills/sprite-animation/` | Local | Ninguna | Timing, anticipación, *squash & stretch*, anclaje de pies (`anchor.y: 91`, `footLiftNativePx`) y transición `idle → climb → land` |
| **`game-ui-design`** | **Instalada en T1** | `omer-metin/skills-for-antigravity` (`skills/game-ui-design/`) | **Apache-2.0** | Ninguna (puro Markdown) | Jerarquía HUD sobre escenario oscurecido, visibilidad contextual, zonas seguras (`1280×800` y `390×844`) y lectura rápida de preguntas |
| **`frontend-design`** | **Instalada en T1** | `anthropics/skills` (`skills/frontend-design/`) | **Apache-2.0** (`LICENSE.txt`) | Ninguna (puro Markdown) | Dirección estética intencional, composición sin plantillas genéricas y presentación limpia del prototipo interactivo |

---

## 2. Skills Descartadas (Sin Instalar, según T0)

- **`pixel-design`** (`umfhero/skills`): Descartada por incompatibilidad de paleta clara (`#f6f7fb`), `border-radius` no retro y ausencia de archivo `LICENSE`.
- **`GSAP` / `summer` / `pixel-art-animator`**: Descartadas por redundancia frente a `motion` (`^12.23.24` ya en `package.json`), `pixel-art` y `sprite-animation`.

---

## 3. Herramientas y Entorno Verificados

- **Node.js `v22.23.5`:** Disponible en el entorno; se utiliza para los scripts aislados de limpieza pixel art, cuantización de paleta, recorte de transparencia 1-bit y auditoría QA en `docs/tower-redesign/prototypes/t1/` (sin añadir dependencias a `package.json`).
- **Python / Pillow:** No instalado en el `PATH` del host Windows (solo alias de Microsoft Store). Para no alterar el entorno global ni instalar paquetes innecesarios, las reglas de PixelForge (`sprite_clean.py` y `quality_audit.py`) se aplican mediante un procesador determinista en Node.js puro (`zlib` + PNG encoder/decoder) dentro de la carpeta aislada del prototipo.
- **`image-generator` (Antigravity):** Utilizado como apoyo para generar arte conceptual 16-bit de Atalaya Konoha, Fondo Konoha y Mástil Sunny, seguido de limpieza estricta de píxeles, reducción a resolución nativa pixel art, endurecimiento de alfa (0/255), contorno `#080B16` y verificación visual + QA automatizada.

---

## 4. Aislamiento Garantizado

- Todas las skills externas instaladas residen exclusivamente en `.agents/skills/` y contienen solo documentación Markdown sin scripts ejecutables.
- Ningún archivo de producción (`src/`, `package.json`, `server.ts`) fue modificado.
