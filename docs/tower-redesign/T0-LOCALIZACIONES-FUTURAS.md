# LOTE T0 — Plan de Localizaciones Temáticas Futuras

**Fecha:** 2026-12-07  
**Alcance:** Planificación arquitectónica de la **Fase 7**. Las localizaciones ambientales definitivas **no** se diseñan ni implementan en T0 ni en T1; se reservan para una fase posterior (Lote T3+) una vez consolidado el sistema de torres.

---

## 1. Separación Conceptual: Torre vs. Localización

| Concepto | Qué Incluye | Cuándo se Implementa |
|---|---|---|
| **A. La Torre** | Silueta arquitectónica, materiales (madera, piedra, acero), pisos continuos, balcones/terrazas, ventanas, coronación y pedestal de anclaje | **Lote T1–T2** (tras aprobación de T0) |
| **B. La Localización** | Territorio circundante: cielo, nubes/estrellas, horizonte lejano, vegetación, mar/costa, edificios vecinos, suelo/terreno donde se asienta la torre e iluminación ambiental | **Fase posterior (Lote T3+)** |

---

## 2. Conceptos Preliminares por Universo (Ejemplos)

- **One Piece (`MÁSTIL SUNNY`):** Isla tropical nocturna o bajo atardecer profundo en el Grand Line; mar con oleaje iluminado por luna/faroles, muelle de madera en la base y palmeras en silueta.
- **Naruto (`ATALAYA KONOHA`):** Aldea Oculta de la Hoja (Konoha) de noche; tejados tradicionales al pie de la torre, bosque de pinos, silueta del Monte Hokage en el horizonte lejano y pétalos de cerezo.
- **Dragon Ball (`TORRE KARIN`):** Tierra Sagrada de Karin bajo cielo estrellado/crepuscular; base boscosa y columnas de nubes bajas iluminadas que envuelven el fuste de la torre.
- **Attack on Titan (`MURALLA MARÍA`):** Distrito amurallado con casas de tejado a dos aguas en el plano inferior y cielo brumoso/ámbar tormentoso.
- **Slice of Life (`AZOTEA ESCOLAR`):** Patio escolar japonés al crepúsculo/noche con cerezos, reja metálica y silueta urbana residencial.

> **Regla cromática obligatoria:** Toda la interfaz RPG y los contornos `#080B16` de los sprites V3.1 están calibrados para estética nocturna. Por ello, ninguna localización futura será diurna brillante; todas operarán bajo iluminación **nocturna, crepuscular o de tormenta/atardecer profundo**.

---

## 3. Arquitectura de Integración Sin Duplicación

Para poder cambiar de localización (o usar un fondo nocturno común mientras una temática aún no tenga localización propia) sin reconstruir la torre:

1. **Contrato `LocationThemeConfig`:** Cada localización define 4 slots independientes en `LocationStage`:
   - `skyLayer`: gradiente/cielo pixel art (`16-bit`) + astros.
   - `farHorizonLayer`: siluetas lejanas (montañas, mar, ciudad) con factor de paralaje `0.15×`.
   - `midgroundLayer`: vegetación o edificios cercanos alrededor de la base (`0.45×`).
   - `groundAnchorLayer`: plano de suelo/muelle/roca (`1.0×`, misma escala que el pedestal de la torre) + `ambientTint` para teñir sutilmente las sombras de la torre.
2. **Integración Torre-Suelo (evitar efecto «sticker pegado»):**
   - El pedestal de la torre expone una línea base estándar (`groundContactY`) y una sombra proyectada hacia abajo-derecha (`top-left light`).
   - La localización aplica un *ambient color grading* compartido (ej. luz cálida de atardecer o luz lunar fría) sobre los bordes exteriores de la torre.
3. **Fallback Universal:** Mientras una temática no tenga localización dedicada, `LocationStage` usa el entorno nocturno pagoda actual (`PixelSceneBackdrop`) adaptado al nuevo sistema de paralaje, garantizando 100% de compatibilidad desde el día 1.
