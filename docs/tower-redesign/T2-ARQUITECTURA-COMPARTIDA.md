# LOTE T2 — ARQUITECTURA COMPARTIDA (`TowerScene`)

> **Estado:** Implementado y verificado en producción local (`lint`, `build`, `44/44` suites de `vitest`).

---

## 1. Módulos creados y responsabilidades

| Archivo | Responsabilidad principal |
|---|---|
| [towerSceneRegistry.ts](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/game/towerSceneRegistry.ts) | Constante global `FLOOR_STEP = 76`, registro maestro de las 36 temáticas reales de `catalog.ts` con los 8 arquetipos de T0, metadatos cinematográficos (`CINEMATIC_INTRO_TIMINGS`), cálculo de pisos finitos (`1..7`) e infinitos (`1..N`), carriles horizontales (`1..4` jugadores) y referencias a los assets migrados de T1.3. |
| [TowerScene.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/tower/TowerScene.tsx) | Componente central compartido de torres: sistema de capas (fondo separado, base/plaza, arquitectura finita/infinita, marcadores, sombras duales ancladas, personajes multipersonaje 1–4 carriles, VFX, scrim), sesiones concurrentes `rAF` independientes por `playerId`, soporte nativo de Luffy 40f y cámara estable independiente del teclado móvil. |
| [TowerCinematicIntro.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/tower/TowerCinematicIntro.tsx) | Secuencia cinematográfica compartida de 5 estados (`0–0.5 s` torre completa → `0.5–1.5 s` difuminado de `1.0 s` exacto con `cubic-bezier(0.37, 0, 0.63, 1)` → `1.5–3.5 s` permanencia de `2.0 s` → `3.5 s+` zoom + disolución temática → «¡COMIENCEN!» → Pregunta 1). |
| [TowerSealedAnswersWidget.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/src/components/tower/TowerSealedAnswersWidget.tsx) | Panel compartido `RESPUESTAS SELLADAS` (escritorio a la derecha, deduplicado por entidad canónica) y botón compacto `Selladas · N` con cajón colapsable en móvil que se repliega automáticamente al abrirse el teclado virtual. |

---

## 2. Sistema de capas y separación arquitectura / fondo

1. **Capa 0 — Fondo ambiental (`z-0`):** `konoha_backdrop.png` / `sunny_backdrop.png` para `diorama-v2`, o `PixelSceneBackdrop` para `compat-adapter`. Separado del contenedor de la torre para incorporar localizaciones ambientales en lotes futuros sin tocar `TowerScene`.
2. **Capa 1 — Base/terreno solidario (`z-0` interno):** `tower-ground-apron` para Konoha (plaza empedrada solidaria bajo el zócalo).
3. **Capa 2 — Arquitectura (`z-[1..3]`):**
   - **Clásico (finito):** `konoha_tower.png` / `sunny_tower.png` (`264×668`, 7 pisos exactos con `FLOOR_STEP = 76`, base + coronación diferenciadas).
   - **Infinito / Supervivencia / Versus:** base modular (`100 px`) + ventana deslizante de módulos (`88 px`, paso `76 px`) mediante `getInfiniteModuleIndexForFloor(lvl)` sin techo visual (validado 35+ pisos).
   - **Adaptador de compatibilidad (34 temáticas):** `CompatTowerFacade` construye base, cámaras, balcones, cornisas y pináculo animado usando `FLOOR_STEP = 76` y la paleta real de `TowerThemeConfig`, sin imágenes erróneas ni errores de carga.
4. **Capa 3 — Sombras ancladas al suelo (`z-18`):** `computeAnchoredShadows` mantiene la sombra en el piso de origen al despegar (`0..0.38`), invisible en el aire (`0.38..0.62`), y apareciendo en el piso destino antes de `land` (`0.62..1.00`).
5. **Capa 4 — Personajes y VFX (`z-20..26`):** `1..4` carriles no solapados (`getMultiLaneOffsetsPx`), sesiones `rAF` independientes por `playerId`, hoja de 40 fotogramas `luffy_climb_40f.png` (sombrero intacto + agarre continuo de 2 brazos) y animaciones individuales V3.1 (`AvatarSprite` + `AvatarAscentVfx`) para Naruto, Goku, Zoro, Sasuke y Vegeta.
6. **Capa 5 — Scrim compositor (`z-20` externo):** Atenuación radial durante tarjetas de pregunta y «¡COMIENCEN!».

---

## 3. Recursos migrados desde T1.3 (`src/assets/towers/`)

- **Atalaya Konoha (`naruto`):** `konoha_tower.png`, `konoha_backdrop.png`, `konoha_inf_base.png`, `konoha_inf_mod_0.png`..`3.png`.
- **Mástil Sunny (`one-piece`):** `sunny_tower.png`, `sunny_backdrop.png`, `sunny_inf_base.png`, `sunny_inf_mod_0.png`..`3.png`.
- **Luffy 40 fotogramas:** `luffy_climb_40f.png` (`2560×192`, 40 frames de `64×192`, ancla `{ x: 32, y: 187 }`, cero cambios sobre `src/assets/avatars/luffy_strawhat/spritesheet.png`).

---

## 4. Escalabilidad para las 34 temáticas restantes

Añadir una nueva torre Diorama V2 en lotes futuros consiste únicamente en:
1. Colocar sus PNG (`tower`, `backdrop`, `inf_base`, `inf_mod_0..3`) en `src/assets/towers/`.
2. Registrar su `TowerDioramaAssetSet` en `src/game/towerSceneRegistry.ts`.

No se requiere modificar `TowerScene.tsx` ni ninguna de las 5 pantallas de modo de juego.
