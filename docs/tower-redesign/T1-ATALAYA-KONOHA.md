# LOTE T1 — Atalaya Konoha: Torre Modelo, Coherencia Visual y Experiencia Cinematográfica

**Fecha:** 2026-12-07  
**Dirección Artística Implementada en Prototipo:** Propuesta A — *Diorama Monumental 16-bit de Fachada Continua*  
**Estado:** Prototipo aislado completado y verificado visualmente en `1280×800` y `390×844` (sin modificar componentes de producción).

---

## 1. Sistema de Coherencia Visual: Personajes + Torre + Fondo (Fase 1)

Para garantizar que **Personajes V3.1 + Torre + Fondo** parezcan creados para el mismo videojuego de 16 bits, se verificaron visualmente `naruto_uzumaki/spritesheet.png`, `goku_saiyan/spritesheet.png` y `luffy_strawhat/spritesheet.png` (`64×96`, cuerpo visual `64px`, `anchor.y: 91`, `lightDirection: "top-left"`) y se aplicaron estas 12 reglas estrictas:

1. **Escala de píxeles nativa (cero *mixels*):** Todos los recursos están dibujados pixel a pixel sobre rejillas nativas (`240×464` para torres, `480×270` para fondos 16:9), renderizados con `image-rendering: pixelated` y sin escalados arbitrarios con suavizado.
2. **Proporción personaje-arquitectura:** Cada piso de la torre tiene un paso vertical nativo de `66 px` (`balcony` + cámara + cornisa), mientras el Chibi V3.1 se muestra a `46 px` de ancho (`~0.72×`), logrando que la cabeza nunca toque las vigas superiores y los pies descansen con sombra de contacto sobre la terraza.
3. **Contornos unificados:** Contorno exterior estricto de `1 px` `#080B16` en las torres, idéntico al trazo exterior de Naruto, Goku y Luffy.
4. **Iluminación `top-left` compartida:** Luz cálida superior-izquierda en tejas, pilares, madera, velas, nubes y montañas; sombras frías hacia azul/violeta en caras inferiores-derechas.
5. **Paletas 16-bit acotadas y *hue-shifting*:** `konoha_tower.png` usa **29 colores**, `konoha_backdrop.png` **30 colores**, `sunny_tower.png` **22 colores** y `sunny_backdrop.png` **18 colores** — cero degradados continuos de IA, solo bandas con *dithering* Bayer 4×4.
6. **Contraste figura-fondo:** Cada piso de Atalaya Konoha incluye un nicho central de madera/yeso más oscuro (`#4E403B` / `#342A2C`) flanqueado por ventanas shoji cálidas, de modo que el contorno `#080B16` y los trajes vivos de Naruto y Goku resaltan limpiamente sin parecer pegados.
7. **Barandillas no oclusivas:** Las barandillas decorativas de los balcones flanquean el carril central y miden `<= 5 px` nativos, sin tapar jamás los pies ni la animación `climb`/`land`.

---

## 2. Producción y Auditoría QA de Recursos (Fases 2, 3, 4 y 8)

> **Nota técnica:** El generador de imágenes (`image-generator`) devolvió `HTTP 503` por capacidad temporal; siguiendo la misma arquitectura determinista con la que se crearon los sprites V3.1 (`buildNarutoSprites.mjs`), se creó el generador pixel-a-pixel [buildT1PixelAssets.mjs](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/docs/tower-redesign/prototypes/t1/buildT1PixelAssets.mjs) con dos pasadas de refinamiento visual y auditoría automatizada ([qa_report.json](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/docs/tower-redesign/prototypes/t1/qa_report.json)).

| Recurso | Ubicación | Resolución Nativa | Colores Únicos | Alfa Semitransparente | Resultado QA |
|---|---|---|---|---|---|
| **Atalaya Konoha** | `prototypes/t1/konoha/assets/konoha_tower.png` | `240 × 464 px` | 29 | 0 | **PASS** |
| **Fondo Konoha (Ocaso)** | `prototypes/t1/konoha/assets/konoha_backdrop.png` | `480 × 270 px` | 30 | 0 | **PASS** |
| **Mástil Sunny** | `prototypes/t1/sunny/assets/sunny_tower.png` | `240 × 464 px` | 22 | 0 | **PASS** |
| **Fondo Grand Line** | `prototypes/t1/sunny/assets/sunny_backdrop.png` | `480 × 270 px` | 18 | 0 | **PASS** |

### Arquitectura de Atalaya Konoha
- **Bastión de piedra en talud** (`y=386..458`) con sillares biselados, musgo, portal shinobi en madera con tachuelas, placa dorada, escalones y dos linternas de piedra encendidas.
- **5 pisos continuos sin huecos**, unidos por 4 columnas bermellón continuas con collares dorados, tejados curvos japoneses de teja jade-pizarra con remates dorados, faroles colgantes, variación por piso (celosías alternas, estandartes en pisos 1 y 4, emblema central en piso 3) y coronación con observatorio y espiral dorada.
- **Iluminación propia de Konoha:** Ocaso dorado-crepúsculo cálido (no nocturno cerrado) que realza la madera, la piedra y el naranja/dorado de Naruto y Goku manteniendo armonía con los paneles RPG oscuros.

### Exploración Secundaria: Mástil Sunny (One Piece)
- **Silueta radicalmente distinta:** Casco curvo de galeón con ojos de buey de latón y mascarón solar-león dorado en la base, mástil central grueso con aros de hierro, jarcias y escalas de cuerda diagonales, 5 cubiertas/cofas con barriles y faroles, velas crema hinchadas con pliegues sombreados y banderín pirata carmesí en la cima.
- Demuestra que el sistema no depende de «recolorear una pagoda».

---

## 3. Experiencia Cinematográfica Interactiva (Fases 5, 6, 7 y 9)

Implementada de forma aislada en [TowerCinematicPrototype.tsx](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/docs/tower-redesign/prototypes/t1/konoha/components/TowerCinematicPrototype.tsx) reutilizando `AvatarSprite.tsx` y `avatarCatalog.ts` en modo solo lectura:

1. **Estado 1 (`full`):** Torre completa centrada y anclada al patio de piedra; personaje en Piso 1.
2. **Estado 2 (`zoom`):** Acercamiento suave por punto focal configurable (`anchors.json`) + paralaje `16%` en el fondo.
3. **Estado 3 (`dimmed`):** Scrim compositor-only (`opacity`, sin `filter: brightness()`) + foco superior en el piso activo + banner **«RONDA 1»** (`pointer-events: none`) sin tapar al personaje.
4. **Estado 4 (`question`):** Pregunta larga de Naruto en panel `rpg-panel-cyan` en la mitad inferior, dejando a Naruto y el Piso 1 completamente visibles arriba.
5. **Estado 5 (`climb`):** Retiro del panel, iluminación al 100%, ascenso real con `AvatarSprite animation="climb"` + estela de chakra/ki + aterrizaje (`land`) en Piso 2.
6. **Estado 6 (`round2`):** Nuevo oscurecimiento, **«RONDA 2»** y segunda pregunta con Naruto ya situado en el Piso 2.
7. **Controles y accesibilidad:** Reproducción automática (`▶ AUTO CICLO`) y manual paso a paso, selector de personaje (`NARUTO` / `GOKU` en Konoha, `LUFFY` en Sunny), cambio de torre (`KONOHA` / `SUNNY`) y toggle de `prefers-reduced-motion`.

---

## 4. Capturas Verificadas (`1280×800` y `390×844`)

- **Atalaya Konoha (`prototypes/t1/konoha/screenshots/`):**
  - `konoha-1-full-{1280x800,390x844}.png` + `konoha-1b-goku-1280x800.png`
  - `konoha-2-zoom-{1280x800,390x844}.png`
  - `konoha-3-dimmed-{1280x800,390x844}.png`
  - `konoha-4-question-{1280x800,390x844}.png`
  - `konoha-5-climb-{1280x800,390x844}.png`
  - `konoha-6-round2-{1280x800,390x844}.png`
- **Mástil Sunny (`prototypes/t1/sunny/screenshots/`):**
  - `sunny-1-full-{1280x800,390x844}.png`
  - `sunny-2-detail-{1280x800,390x844}.png`

## 5. Instrucciones para Abrir la Demostración

Ver [prototypes/t1/README.md](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/docs/tower-redesign/prototypes/t1/README.md):
1. Ejecutar `npm run dev`.
2. Abrir `http://localhost:3000/docs/tower-redesign/prototypes/t1/index.html`.
