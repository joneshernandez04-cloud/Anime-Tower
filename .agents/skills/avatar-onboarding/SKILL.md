---
name: avatar-onboarding
description: Pipeline oficial para generar, post-procesar, registrar y validar retratos pixel-art nativos 64x64 (portrait.png) de nuevos avatares en ANIME TOWER usando PixelLab MCP y scripts/processAvatarPortrait.mjs. Actívala siempre que se agregue un nuevo personaje o se regenere su portrait.png.
---

# Avatar Onboarding — Pipeline de Retratos Pixel-Art (`64×64` nativo)

Este flujo garantiza que cualquier avatar futuro de **ANIME TOWER** mantenga exactamente la misma estética de retrato que los 6 personajes base (`goku_saiyan`, `luffy_strawhat`, `zoro_santoryu`, `naruto_uzumaki`, `sasuke_uchiha`, `vegeta_prince`), sin *mixels*, sin reescalados fraccionarios y con transparencia binaria limpia.

---

## 1. Generación nativa con PixelLab MCP (`create_image_pro_flash`)

Genera siempre a resolución nativa **`64×64`** con fondo transparente (`no_background: true`). Prohibido generar a otra resolución para luego reescalar.

### Parámetros congelados

- **Herramienta MCP:** `pixellab / create_image_pro_flash`
- **`width`:** `64`
- **`height`:** `64`
- **`no_background`:** `true`
- **`style_image` (ancla de estilo únicamente, sin contaminar silueta):**
  ```json
  {
    "source_image_id": "8e457723-bb98-5efe-9c61-5a16f566a394",
    "usage_description": "Match 32-bit GBA/DS anime portrait line weight, shading depth, and framing scale only; draw a completely different character."
  }
  ```
- **`style_options`:**
  ```json
  {
    "color_palette": false,
    "detail": true,
    "outline": true,
    "shading": true
  }
  ```
- **`seed`:** entero único por personaje (ej. `4207`, `4208`, ...).

### Plantilla obligatoria de `description`

Incluye siempre el encabezado de estilo congelado + rasgos visuales explícitos (cabello, ojos, expresión, accesorios, cuello/vestimenta):

```text
32-bit GBA/DS anime pixel-art bust portrait of <PERSONAJE>, 3/4 angle facing slightly right, filling 85% of canvas with clean top margin, crisp 1px dark outline #080B16, rich 3-tone hue-shifted shading, high contrast for dark navy UI, transparent background. <RASGOS VISUALES DETALLADOS: cabello, ojos, expresión, cicatrices/marcas, vestimenta/cuello>.
```

> **Nota sobre cuota y concurrencia:** en plan `trial` (`concurrent_jobs: 0 of 1`), espera cada trabajo con `wait_for_jobs({ min_finished: 1, timeout_seconds: 55 })` y descárgalo con `get_image({ job_id })` antes de lanzar el siguiente.

---

## 2. Post-procesamiento sin reescalar (`scripts/processAvatarPortrait.mjs`)

Pasa la imagen generada por `scripts/processAvatarPortrait.mjs`:

```bash
node scripts/processAvatarPortrait.mjs "<ruta_o_url_png>" <avatar_id>
```

Qué hace exactamente este script:
1. Verifica que la imagen sea **`64×64` nativa** (lanza error si no lo es; **nunca reescala**).
2. Aplica **alfa binario** (`alpha = 0` o `255`), eliminando halos blancos residuales en bordes exteriores.
3. Elimina píxeles huérfanos aislados (sin vecinos opacos 4-conectados).
4. Centra el *bounding box* opaco dentro del lienzo `64×64` sin cortar píxeles y escribe `src/assets/avatars/<avatar_id>/portrait.png`.

> **Protección de retratos:** `src/assets/avatars/_shared/buildV3_1Portraits.mjs` omite cualquier `portrait.png` existente a menos que se pase `--force`, evitando sobrescribir retratos generados con este pipeline.

---

## 3. Registro en `src/game/avatarCatalog.ts` y assets

1. Coloca los archivos del avatar en `src/assets/avatars/<avatar_id>/`:
   - `portrait.png` (`64×64 RGBA` generado en los pasos 1–2)
   - `spritesheet.png`
   - `metadata.json` (`portrait: { width: 64, height: 64 }`)
2. Importa `metadata.json`, `portrait.png` y `spritesheet.png` en `src/game/avatarCatalog.ts` y registra su `AvatarDefinition` (`id`, `name`, `title`, `franchiseId`, `franchiseLabel`, `rarity`, `price`, `unlockedByDefault`, `pilotPreviewAvailable`, `renderKind`, `accentHex`, `badgeHex`, `description`, `licenseStatus`, `ascentProfile`, `previewProfile`, `spritesheet`).
3. Todo el copy visible en `avatarCatalog.ts` debe cumplir `.agents/rules/ui-copy-budget.md` (español claro y conciso).

---

## 4. Validación obligatoria

Ejecuta y verifica 0 errores antes de cerrar:

```bash
npm run lint
npm test
npm run build
```

Confirma en `tests/etapa5Fase2PilotAvatar.test.ts` que el retrato tiene transparencia real, dimensiones exactas y se renderiza nítido (`image-rendering: pixelated`) en `AvatarStoreScreen` (tarjetas y cabecera de detalle) y `TitleScreen`.
