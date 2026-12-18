# Pipeline de Ilustración de Torres mediante Image-to-Image — ANIME TOWER

Procedimiento obligatorio para generar, editar, limpiar, normalizar y validar ilustraciones completas de torres de **ANIME TOWER** mediante edición *image-to-image* (img2img).

> [!IMPORTANT]
> **Relación con las skills existentes (sin duplicar reglas):**
> - **Autoridad arquitectónica, métricas y flujo:** [SKILL.md](../SKILL.md) y [technical-specs-and-reuse.md](technical-specs-and-reuse.md).
> - **Estándares visuales 16-bit y familias:** [visual-architecture-standards.md](visual-architecture-standards.md).
> - **Producción y limpieza pixel art:** [pixel-art/SKILL.md](../../pixel-art/SKILL.md) (`sprite_clean.py` y `quality_audit.py`).
> - **Criterios de inspección y QA:** [pixel-art/references/critique_and_qa.md](../../pixel-art/references/critique_and_qa.md) y [known-pitfalls-and-checklist.md](known-pitfalls-and-checklist.md).

---

## 1. Principio fundamental: ilustración continua

Toda torre Classic debe generarse y tratarse como **una sola ilustración completa y continua**.

Queda estrictamente **prohibido**:
- Fabricar 7 pisos cortando y duplicando una imagen generada con 6 pisos (o menos).
- Utilizar `blitBand` para reconstruir, reordenar o parchear la torre por franjas.
- Comprimir o estirar franjas individuales para forzar su coincidencia con coordenadas del juego.
- Recortar individualmente los 7 niveles y ensamblarlos por separado.
- Eliminar o cercenar aleros, faroles, remates o detalles arquitectónicos que sobresalgan.
- Dar por válida una variante únicamente porque el PNG final mida `264×668`.

**Regla de rechazo inmediato:** si la salida img2img no contiene **exactamente los 7 pisos jugables** requeridos (excluyendo la base de cimentación y la corona/remate superior), se rechaza y se regenera.

---

## 2. Preparación de la generación image-to-image

Antes de invocar el generador, prepara y especifica explícitamente:
1. **Referencia estructural primaria:** el recurso arquitectónico original del proyecto (ej. `src/assets/towers/konoha_tower.png` para Konoha).
2. **Referencia artística/ambiental:** el fondo aprobado del escenario (ej. `src/assets/towers/konoha_backdrop.png`) y, si existe, la pieza de dirección artística aprobada, para igualar densidad de píxeles, grosor de contornos, paleta nocturna/diurna, materiales, sombreado y temperatura de luz.
3. **Guía de los 7 pisos jugables:** indicar explícitamente la secuencia exacta de 7 niveles (incluyendo ubicación de ventanas/puertas/balcones de cada piso) y prohibir inventar otra arquitectura o fusionar pisos.
4. **Área segura y relación de aspecto:** trabajar en formato vertical (~`9:16` o `1:2.53`) dejando margen limpio del fondo sólido (`#FFFFFF` puro, sin escenario alrededor) en los 4 lados para que los aleros curvos y faroles colgantes no toquen el borde.
5. **Escala de trabajo y resolución final:** el generador puede producir a mayor resolución (`~756×1344` o múltiplo limpio); la normalización a `264×668 RGBA` se realiza después en un único paso proporcional sobre la ilustración completa.

> La edición img2img debe mejorar genuinamente materiales, iluminación, contornos y profundidad respecto al original — no limitarse a aplicar tintes planos ni autorizar al generador a inventar un edificio distinto.

---

## 3. Preservación de la geometría jugable

Las constantes de `src/game/towerSceneRegistry.ts` son **inmutables** durante todo el proceso:

```ts
TOWER_STAGE_WIDTH = 264;
CLASSIC_TOWER_HEIGHT = 668;
FLOOR_STEP = 76;
CLASSIC_FLOOR_FEET_Y = [576, 500, 424, 348, 272, 196, 120];
```

- **Personajes y anclajes:** celdas V3.1 `64×96` ancladas a pies (`AvatarSprite.tsx` / `getAvatarDisplayMetrics`) y caso especial `LUFFY_CLIMB_40F_META` (`64×192`, `anchorX: 32`, `anchorY: 187`, sombrero sin recortes).
- **Guía estructural previa a la generación:** trazar o verificar las 7 líneas horizontales correspondientes a `CLASSIC_FLOOR_FEET_Y` (`P1=576` hasta `P7=120`, separadas `76px` entre sí) y el eje central (`TOWER_STAGE_AXIS_X = 132`) para confirmar que la puerta/balcón de cada piso queda despejado.
- **Decoración vs. jugabilidad:** faroles, cuerdas *shimenawa*, barandillas y escalinatas en la base pueden enriquecer la silueta, pero **nunca** deben invadir las líneas de apoyo ni crear plataformas falsas que desplacen a los personajes.

---

## 4. Composición y normalización a `264×668 RGBA`

1. **Escalado uniforme de imagen completa:** calcular una única escala proporcional sobre el bounding box completo ya limpio (`Math.min(264 / bw, 668 / bh)`), preservando la relación de aspecto (prohibido escalar X e Y de forma independiente).
2. **Sin topes artificiales de anchura:** aprovechar el ancho real del escenario (`TOWER_STAGE_WIDTH = 264`, manteniendo un margen lateral mínimo acorde al recurso original, típicamente `0–2 px`, sin imponer topes artificiales como `<= 258 px` que reducen la altura y generan desfase acumulativo entre pisos).
3. **Diferencia entre pasamanos y superficie real de apoyo:** medir siempre la **superficie sólida de madera del suelo del balcón** donde pisan las botas del personaje, **nunca** el borde superior de la baranda/pasamanos (que suele quedar `4–6 px` más arriba).
4. **Alineación vertical y contacto de la base con el terreno:** centrar horizontalmente sobre `TOWER_STAGE_AXIS_X = 132` y verificar que las 7 superficies sólidas de madera coincidan dentro de `±1 px` con `CLASSIC_FLOOR_FEET_Y = [576, 500, 424, 348, 272, 196, 120]`. Si la base generada es unos píxeles más corta y requiere un pequeño desplazamiento hacia arriba (`shiftUp`), extender limpiamente el escalón inferior de piedra hasta `y = 667` (`H = 668`) para que el pedestal apoye a ras del suelo sin espacios transparentes ni deformar los pisos.
5. **Incompatibilidad sin cortes destructivos:** si con escala uniforme la separación entre pisos no es compatible con `FLOOR_STEP = 76` o el dibujo no cabe en `264×668`, se ajusta la composición en la generación o se regenera; nunca se recorta ni comprime por franjas para forzar el encaje.
6. **Método de remuestreo:** exclusivamente *nearest-neighbor* (`Image.Resampling.NEAREST` o muestreo de centro de píxel entero).

---

## 5. Transparencia y máscara alfa propia

La máscara alfa debe construirse **a partir del propio dibujo nuevo**, nunca recortando con la máscara rígida de `konoha_tower.png` (lo que mutilaría aleros, faroles o adornos nuevos).

Procedimiento ordenado:
1. **Fondo exterior por conectividad:** eliminar el fondo sólido exterior (`#FFFFFF`) mediante *flood-fill* conectado desde los 4 bordes del lienzo (nunca por umbral global de color).
2. **Huecos interiores legítimamente transparentes:** inspeccionar manualmente (y/o mediante detección acotada por conectividad) huecos cerrados entre faroles, barandillas o bajo aleros que correspondan a fondo atrapado. No asumir automáticamente que un hueco bajo un alero es un defecto ni borrarlo sin verificar.
3. **Conservación estricta de blancos intencionales:** **está prohibido eliminar píxeles únicamente porque sean blancos o tengan RGB alto.** Elementos como los papeles *shide* de las cuerdas *shimenawa*, reflejos en ventanas o detalles claros deben mantenerse con `alpha = 255`.
4. **Eliminación de halos y descontaminación de contorno (*defringing*):**
   - El anti-aliasing JPEG sobre `#FFFFFF` produce píxeles de borde de luminancia intermedia (`lum ≈ 75–135`). **No** borres agresivamente píxeles con `lum < 110` en varias pasadas, porque erosiona el contorno oscuro pixel-art y expone tejas claras del interior.
   - Limpia solo el halo neutro pálido (`lum >= 115 / 165` en origen y `>= 135` en destino `264×668`, incluyendo los bordes extremos `0` y `W-1 / H-1`, y excluyendo brillo cálido de faroles `r - b > 45 && r > 140`).
   - Aplica **descontaminación de color** sobre los píxeles oscuros restantes del contorno exterior (`lum 65–135`, excluyendo faroles cálidos) atenuando su luminancia hacia el contorno oscuro (`k = 58 / lum`) para eliminar cualquier halo blanco/gris sin morder el dibujo.
5. **Uso cuidadoso de `sprite_clean.py` y `quality_audit.py`:**
   - En `.agents/skills/pixel-art/scripts/sprite_clean.py`, **no** activar automáticamente `--palette` / `--max-colors 16` / `--dedupe-tol` sobre una torre arquitectónica completa sin revisar antes que no aplane el *dithering* ni los reflejos cálidos de ventanas/faroles, ni `--despeckle` si pudiera borrar detalles finos de 1–2px.
   - Usar `quality_audit.py` para verificar ausencia de semitransparencias (`0 < alpha < 255`), píxeles huérfanos no deseados y clipping en los bordes, contrastando siempre con el estándar real del recurso original (`konoha_tower.png`: `264×668`, `semi = 0`, `edgeTouchesX = 0`).

---

## 6. Control de calidad automatizado y visual

### Lista de comprobación obligatoria
- **Geometría:**
  - [ ] Exactamente **7 pisos jugables** (excluyendo base y corona).
  - [ ] Correspondencia visual con `CLASSIC_FLOOR_FEET_Y = [576, 500, 424, 348, 272, 196, 120]`.
  - [ ] Cero desplazamientos de plataformas y cero deformaciones de proporción.
- **Imagen y transparencia:**
  - [ ] Ningún tejado, alero, farol ni adorno cortado en `x=0`, `x=263`, `y=0` o `y=667`.
  - [ ] Márgenes laterales seguros (`>= 2px` transparentes).
  - [ ] Ausencia de huecos blancos accidentales y píxeles aislados sucios.
  - [ ] Blancos intencionales (*shide*, brillos) intactos con `alpha = 255`.
- **Inspección de transparencia sobre 4 fondos:**
  Inspeccionar el recurso final sobre:
  1. Tablero de ajedrez de transparencia.
  2. Fondo oscuro `#0B0E1A`.
  3. Fondo magenta `#FF00FF` (para delatar cualquier halo blanco residual).
  4. Fondo blanco `#FFFFFF` (distinguiendo qué zonas son transparentes frente a blancos opacos intencionales).
- **Validación en juego real (cuatro personajes simultáneos):**
  Probar la variante en el **`GamePlayScreen` real** (Modo Clásico vía Almacén DEV), nunca en una simulación paralela, comprobando `TowerCinematicIntro`, zoom de cámara unificada, los 7 pisos, sprites reales (`64×96` y `Luffy 40f`), HUD, contacto del pedestal con el terreno y resoluciones `1792×850` y `390×844`.
  Ejecutar una **validación simultánea de 4 personajes distintos en una misma partida** (p. ej. Goku, Luffy, Naruto y Zoro mediante el selector DEV de cuarteto) verificando las **28 combinaciones** (4 personajes × 7 pisos) para confirmar que todos los spritesheets cargan, las animaciones de escalada no interfieren y las botas apoyan sobre la madera en los 7 niveles.

---

## 7. Flujo de aprobación en 10 etapas (compuertas secuenciales)

Una variante que falle en cualquiera de los controles críticos **no pasa** a la etapa siguiente:

1. **Preparación de referencias:** original estructural + fondo artístico + guía de 7 pisos.
2. **Generación image-to-image:** edición continua sobre fondo blanco puro.
3. **Inspección de pisos y estructura:** conteo estricto de 7 pisos jugables completos.
4. **Aprobación artística preliminar:** coherencia de iluminación, materiales y estilo con el escenario.
5. **Extracción y revisión de transparencia:** máscara propia (flood-fill + revisión manual de huecos + preservación de blancos intencionales).
6. **Normalización proporcional:** escala uniforme *nearest-neighbor* a `264×668 RGBA` con márgenes seguros.
7. **Validación geométrica:** alineación con `CLASSIC_FLOOR_FEET_Y` y `FLOOR_STEP = 76`.
8. **Inspección visual sobre fondos contrastantes:** ajedrezado, `#0B0E1A`, `#FF00FF` y `#FFFFFF`.
9. **Prueba con personajes y plataformas reales:** `GamePlayScreen` real (`1792×850` y `390×844`, intro, zoom y ascenso).
10. **Incorporación al almacén DEV:** disponible en el comparador aislado hasta aprobación final de producción.

---

## 8. Errores conocidos que deben evitarse

- Generar 6 pisos y reconstruir artificialmente 7 pisos.
- Ensamblar o reescalar por franjas mediante `blitBand`.
- Aplicar escalado horizontal independiente (`xScale` distinto del vertical).
- Recortar puntas de tejados o faroles contra `x=0` o `x=263`.
- Usar la máscara alfa del recurso antiguo como recorte rígido sobre un dibujo nuevo.
- Borrar píxeles únicamente por ser blancos o tener RGB alto (destruyendo *shide* o brillos).
- Confundir zonas transparentes vistas sobre fondo blanco con píxeles blancos opacos.
- Aprobar una ilustración por sus dimensiones (`264×668`) sin revisar su composición ni probarla en el `GamePlayScreen` real.
- **Lecciones históricas V2–V5 resueltas en V6:**
  - *Desfase vertical por relación de aspecto o tope de anchura (V2–V5):* V2 comprimió los pisos a `~69 px`, y en V5 un tope artificial de `260 px` de ancho redujo la escala y generó un desfase de `+1..+4 px`; la solución fue mantener la relación de aspecto real hasta `264 px` y validar `CLASSIC_FLOOR_FEET_Y` antes de normalizar.
  - *Medir pasamanos en lugar de suelo (V6 inicial):* alinear al pasamanos dejó a los personajes flotando `~6 px`; la solución fue alinear las superficies sólidas de madera de los 7 balcones (`shiftUp = 6 px`) y extender limpiamente el escalón inferior de piedra hasta `y = 668`.
  - *Halos residuales vs. erosión de contorno (V6 inicial):* un umbral alto (`lum >= 185`) dejaba píxeles JPEG grises (`lum 92–184`), mientras que borrar `lum < 110` comía el contorno oscuro; la solución fue combinar limpieza de borde pálido con descontaminación de color (`lum 65–135`) respetando el brillo cálido de los faroles.
  - *Simulación paralela vs. juego real:* nunca validar con un simulador aparte ni dar por buena una prueba individual como sustituto de la prueba simultánea de 4 personajes en `TowerScene`.
