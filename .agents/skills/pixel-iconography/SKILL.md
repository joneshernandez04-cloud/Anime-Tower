---
name: pixel-iconography
description: "Política unificada de iconografía pixel-art para ANIME TOWER: uso de pixelarticons para UI utilitaria, sprites propios para elementos emblemáticos y tamaños estándar."
---

# Pixel Iconography (`pixel-iconography`)

Política oficial de iconografía para **ANIME TOWER**. Toda la interfaz debe mantener coherencia visual con la dirección de arte pixel-art del juego, evitando la mezcla con iconos vectoriales redondeados genéricos.

## 1. Separación estricta de responsabilidades

1. **Iconos utilitarios de UI → `pixelarticons` (vía `PixelUiIcon`):**
   - Úsalos para acciones y controles de interfaz: ajustes, candado, sonido/silencio, trofeo, salir, cerrar, volver, ayuda (`?`), info, copiar, compartir, usuario, reloj, alerta, check, flechas.
   - **Prohibido** usar `lucide-react` dentro de pantallas de juego, menús, tarjetas o modales de usuario.

2. **Iconos emblemáticos del juego → Sprites/SVGs propios:**
   - `src/pixel/PixelIcons.tsx`: Fragmentos de Torre, sellos, vidas, coronas, rangos y elementos propios de la mecánica.
   - `src/pixel/TopicPixelIcons.tsx` (o equivalentes): emblemas de temáticas y torres.
   - No sustituyas iconos emblemáticos propios por iconos genéricos de librería.

## 2. Tamaños estándar y alineación

Usa exclusivamente tamaños múltiplos de 4 alineados a la grilla de 24×24 de `pixelarticons`:

- **`16px` (`size={16}`):** badges compactos, botones pequeños, indicadores inline, metadatos de tarjetas.
- **`20px` (`size={20}`):** botones estándar, cabeceras de tarjetas, controles de barra superior.
- **`24px` (`size={24}`):** iconos protagonistas de menú, encabezados de modal, botones principales.

## 3. Reglas de renderizado y color

- Mantén `shapeRendering="crispEdges"` cuando corresponda y evita filtros de desenfoque que suavicen los bordes del píxel.
- Hereda el color con `currentColor` para integrarse con la paleta pixel-art del tema activo (oro/ámbar para logros y sellos, cian/neón para online, rojo/carmesí para alerta o peligro, pizarra/crema para texto neutro).
- Acompaña los iconos puramente simbólicos sin etiqueta visible con `aria-label` descriptivo en español.
