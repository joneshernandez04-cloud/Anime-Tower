---
name: ui-motion-choreography
description: "Estándar de coreografía y transiciones de UI con `motion` para ANIME TOWER: presets arcade/anime ágiles, navegación direccional y soporte estricto de reduced motion."
---

# UI Motion Choreography (`ui-motion-choreography`)

Estándar oficial de animaciones de interfaz para **ANIME TOWER** usando `motion` (`motion/react`). El objetivo es transmitir una sensación **arcade / anime ágil (*snappy*)**: entradas rápidas, desaceleración limpia y cero pesadez o rebotes lentos.

## 1. Configuración raíz obligatoria

Envuelve la raíz de la aplicación con:

```tsx
import { MotionConfig } from 'motion/react';

<MotionConfig reducedMotion="user">
  {/* App */}
</MotionConfig>
```

- Respeta de forma estricta `prefers-reduced-motion` mediante `reducedMotion="user"`.
- Cuando `reducedMotion` esté activo, las transiciones deben degradar a cambios instantáneos o *crossfade* mínimo sin desplazamientos espaciales amplios.

## 2. Presets cerrados de tiempo y easing

No inventes duraciones arbitrarias; utiliza estos presets:

- **Curva principal (*snappy arcade*):** `ease: [0.22, 1, 0.36, 1]` (desaceleración rápida, sin rebote elástico).
- **Transición de pantalla:** `180–260 ms` (`0.22s` por defecto).
- **Micro-interacciones (`whileHover` / `whileTap`):** `100–140 ms` (`0.12s` por defecto).
  - Hover sutil: ligero desplazamiento o brillo (`y: -1` o `scale: 1.02`), sin deformar el layout.
  - Press táctil: `scale: 0.97` o hundimiento pixel-art de `1–2px`.
- **Stagger en grids y listas de tarjetas:**
  - `staggerChildren: 0.03`–`0.045` (`30–45 ms` por ítem).
  - **Tope total:** la cascada completa no debe superar `250 ms` (ajusta el delay en listas largas con `Math.min(index * 0.035, 0.25)`).
- **Indicadores activos (`layoutId`):**
  - Usa `layoutId` en tabs, filtros o selectores activos con transición `type: 'spring', stiffness: 480, damping: 36` (rápida y sin oscilación).

## 3. Navegación direccional

Mantén coherencia espacial al navegar entre pantallas:

- **Avanzar (`forward`):** la nueva pantalla entra desde **derecha o abajo** (`x: 24, opacity: 0` → `x: 0, opacity: 1`) y la saliente se retira hacia izquierda/arriba (`x: -16, opacity: 0`).
- **Retroceder (`back`):** la nueva pantalla entra desde **izquierda o arriba** (`x: -24, opacity: 0` → `x: 0, opacity: 1`) y la saliente se retira hacia derecha/abajo (`x: 16, opacity: 0`).
- **Neutral / Modal (`fade`):** `scale: 0.96, opacity: 0` → `scale: 1, opacity: 1` (`180–200 ms`).

## 4. Buenas prácticas de rendimiento

- Anima únicamente propiedades compuestas por GPU (`transform`, `opacity`). Evita animar `width`, `height`, `top`, `left` o `margin`.
- Usa `AnimatePresence mode="wait"` o `popLayout` según el contenedor para evitar saltos de scroll o solapamientos durante cambios de pantalla.
- No animes elementos decorativos continuos en bucle si compiten visualmente con la lectura de preguntas o botones activos.
