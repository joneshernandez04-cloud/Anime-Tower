---
name: anime-tower-art-direction
description: "Estándar oficial de dirección de arte, arquitectura, integración y validación técnica de torres para ANIME TOWER. Actívala siempre que se diseñe, genere, modifique, integre o revise una torre del proyecto ANIME TOWER en cualquiera de sus modos (Classic, Infinite, Survival, Versus Local y Versus Online)."
---

# ANIME TOWER — Dirección de Arte y Construcción de Torres

Esta skill establece el estándar obligatorio para diseñar, producir, integrar y validar cualquier torre nueva de **ANIME TOWER**, preservando la coherencia con el estilo **Diorama Monumental 16-bit**, los personajes **Chibi JRPG V3.1** y el sistema compartido de `TowerScene`, sin repetir los errores resueltos en T0–T2.

> [!IMPORTANT]
> **Fuente de verdad del código:** Inspecciona siempre los archivos reales del repositorio antes de asumir rutas, props o APIs. No crees implementaciones paralelas de `TowerScene`, motores de ascenso alternativos ni constantes de separación vertical por torre.

---

## 1. Skills complementarias obligatorias

Antes de ejecutar una tarea de torres, comprueba que estas skills locales ya están disponibles en `.agents/skills/` y consulta su `SKILL.md` (no reinstales ni descargues copias duplicadas):

- **Siempre obligatorias para producción de torres:**
  - `pixel-art` (`.agents/skills/pixel-art/SKILL.md`): producción, paletas, transparencia binaria, nearest-neighbor y auditoría de pixel art.
  - `sprite-animation` (`.agents/skills/sprite-animation/SKILL.md`): evaluación de ciclos, tiempos, agarres, anclajes y relación personaje–arquitectura.
- **Obligatorias cuando la tarea incluya composición o integración de UI:**
  - `game-ui-design` (`.agents/skills/game-ui-design/SKILL.md`): jerarquía visual, HUD, tarjetas, lectura en partida y móvil.
  - `frontend-design` (`.agents/skills/frontend-design/SKILL.md`): integración visual y acabado de componentes React/Tailwind.

---

## 2. Documentos de referencia de esta skill

Consulta el documento específico según la etapa en curso:

1. **Estándares visuales, 8 familias y calidad pixel art:**
   [references/visual-architecture-standards.md](references/visual-architecture-standards.md)
2. **Constantes técnicas (`FLOOR_STEP = 76`, `64×96`, Luffy `40f`), intro y componentes reutilizables:**
   [references/technical-specs-and-reuse.md](references/technical-specs-and-reuse.md)
3. **12 errores históricos (T0–T2) que no deben repetirse y lista de comprobación final:**
   [references/known-pitfalls-and-checklist.md](references/known-pitfalls-and-checklist.md)
4. **Pipeline obligatorio para editar o mejorar torres mediante image-to-image (img2img):**
   [references/img2img-tower-pipeline.md](references/img2img-tower-pipeline.md) — **Consúltalo siempre** antes de generar, limpiar, extraer transparencia o normalizar a `264×668 RGBA` una ilustración completa de torre mediante IA.

---

## 3. Flujo de trabajo obligatorio para cada torre (11 pasos)

**Nunca des por terminada una torre únicamente porque su PNG estático se vea bien.**

1. **Auditoría:** inspeccionar el código actual, `TowerScene.tsx`, `towerSceneRegistry.ts`, recursos en `src/assets/towers/`, `AVATAR_CATALOG` y antecedentes en `docs/tower-redesign/`.
2. **Concepto arquitectónico:** definir silueta propia, estructura continua, 7 pisos jugables en Classic, módulos infinitos, base apoyada en el suelo, corona y materiales acordes a la temática y su familia de referencia.
3. **Validación del concepto:** confirmar que no es una mera recoloración de otra torre y que su geometría encaja exactamente con `FLOOR_STEP = 76`.
4. **Producción:** generar y auditar los recursos 16-bit con `pixel-art` y `sprite-animation` (cuadrícula consistente, sin mixels, sin antialiasing ni halos).
5. **Integración aislada:** probar primero en escena aislada o laboratorio DEV (`DevAvatarPreviewModal` / prototipo) sin alterar motores de producción.
6. **Validación técnica:** verificar los 7 pisos de aterrizaje en Classic (`±1 px` sobre la superficie sólida de madera, nunca sobre el pasamanos), continuidad modular en Infinite, base apoyada a ras del suelo (`y = 668`), anclajes de pies, sombras duales ancladas, espacio libre para el sombrero de Luffy (`40f`) y ausencia de colisiones con techos.
7. **Validación visual y simultánea:** comprobar sobre 4 fondos contrastantes (ajedrez, `#0B0E1A`, `#FF00FF`, `#FFFFFF`) y en partida real en escritorio (`1792×850`) y móvil (`390×844` con y sin teclado virtual), ejecutando una prueba **simultánea con 4 personajes distintos** (p. ej. Goku, Luffy, Naruto y Zoro) en los 7 pisos (`28` combinaciones).
8. **Revisión independiente:** solicitar revisiones de ingeniería, gameplay y arte/UX cuando corresponda.
9. **Corrección:** resolver todos los hallazgos críticos y altos antes de integrar en producción.
10. **Integración en producción:** registrar en `towerSceneRegistry.ts` y renderizar mediante `TowerScene` compartido sin duplicar motores.
11. **Regresión completa:** ejecutar `npm run lint`, `npm test` y `npm run build`.

---

## 4. Restricciones permanentes

- **No modificar reglas de juego, puntuación, clasificación ni motores competitivos** por una tarea artística.
- **No modificar economía, Fragmentos de Torre, precios ni propiedad/inventario de avatares.**
- **No alterar `FLOOR_STEP = 76`** ni crear constantes verticales paralelas por torre.
- **No modificar motores de ascenso ni la anatomía de los personajes** (p. ej., nunca añadir un tercer brazo a Luffy) para compensar errores arquitectónicos.
- **No reemplazar recursos previamente aprobados** (`Atalaya Konoha`, `Mástil Sunny`, spritesheets V3.1) sin autorización expresa.
- **No rediseñar fondos ambientales** en tareas centradas únicamente en arquitectura de torres.
- **No modificar Neon, Render, ni realizar commits, push o despliegues** sin autorización expresa; mantener el trabajo en local.
