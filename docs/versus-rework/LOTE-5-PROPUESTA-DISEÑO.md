# LOTE V5 — Propuesta de Diseño y Rediseño de la Escena Multijugador

**Fecha:** 2026-12-06  
**Referencia visual obligatoria:** Escena del Modo Infinito (`GamePlayScreen.tsx` + `TowerVisual.tsx` + `PixelSceneBackdrop.tsx`).

---

## 1. Principios de la Nueva Composición (Fase 4)

1. **Torre auténtica protagonista:** En escritorio (`1280×800`), la torre arquitectónica real (pináculo animado, clima temático, 7 pisos escalonados `140px–188px`, cornisa, mampostería, terraza caminable, pedestal y ventana deslizante para pisos `> 7`) debe verse completa en la primera pantalla sin scroll vertical.
2. **Carriles sobre la arquitectura real:** Los 2–4 avatares (`AvatarSprite` reales del catálogo) pisan directamente sobre la terraza frontal (`FloorTerracePlatform`) de su piso correspondiente usando carriles horizontales adaptados al ancho real del piso (sin cajas rectangulares CSS alternativas).
3. **Escenario protagonista unificado:** El reloj (`OnlineCountdownDisplay`), la pregunta compartida, el campo de texto libre, el botón de envío y el feedback privado forman un **único panel RPG cohesivo** (`rpg-panel-cyan` o `rpg-panel-gold`/`coral` en Muerte Súbita), igual que en el Modo Infinito.
4. **Participantes compactos sin desplazar la torre:** La información de los 2–4 jugadores (avatar/color, nombre, piso, estado de ronda) se presenta en una tira compacta que **nunca** empuja la torre debajo del pliegue.
5. **Respuestas selladas integradas:** Mantiene la jerarquía del Modo Infinito (panel derecho `SELLADAS` con historial global y revelación integrada sin competir con la torre ni la pregunta).
6. **Móvil (`390×844`) sin perder la torre:** Barra superior compacta + representación de torre visible arriba junto al estado de participantes, seguida inmediatamente del escenario de pregunta y respuesta sin desbordamiento horizontal.

---

## 2. Propuestas Visuales (Fase 5)

### Alternativa A — Escena Heredada de Modo Infinito (3 Columnas Clásicas)
- **Estructura en escritorio (`1280×800`):** Replica fielmente la grilla `1.42fr · 240px · 0.78fr` del Modo Infinito:
  - **Izquierda (`1.42fr`):** Panel protagonista único (`rpg-panel-cyan`) con:
    - Tira superior compacta de **Participantes (2–4 chips horizontales)** integrada sobre o dentro de la cabecera del escenario (avatar miniatura/color + nombre + Piso + badge de estado: `Respondiendo` / `Aceptada` / `Eliminado`).
    - `OnlineCountdownDisplay` + pregunta en `rpg-inset` + input libre + botón `ENVIAR` + feedback privado.
    - Durante `round_reveal`, el bloque inferior del escenario muestra la revelación sellada de la ronda sin romper la escena.
  - **Centro (`240px`):** **Torre auténtica vertical** (`TowerVisual` adaptada para 2–4 carriles sobre sus terrazas), centrada verticalmente y 100% visible en `1280×800`.
  - **Derecha (`0.78fr`):** Panel `rpg-panel-dark` **`SELLADAS`** idéntico al Modo Infinito (contador `N BLOQ.` + lista de entidades selladas globalmente con piso e icono `lock`, más resumen de la última revelación cuando aplica).
- **Fortaleza:** Máxima continuidad visual con el Modo Infinito; el jugador reconoce al instante que Versus Online es el mismo juego en versión multijugador.

### Alternativa B — Escena Multijugador Integrada (Torre Izquierda/Central + Duelo Competitivo)
- **Estructura en escritorio (`1280×800`):** Conserva exactamente los mismos tokens, colores, fondo `arena` y torre auténtica, con una lectura competitiva orientada a la carrera vertical:
  - **Izquierda (`248px`):** **Torre auténtica vertical** como monumento de carrera desde el primer vistazo (en lugar de quedar en medio, ancla la escena a la izquierda con los 2–4 personajes escalando).
  - **Centro/Derecha (`1fr`):**
    - **Fila superior compacta de Roster Competitivo (2–4 tarjetas en fila `grid-cols-2 lg:grid-cols-4`):** avatar, nombre, piso actual, puntos y estado de ronda claramente visibles de izquierda a derecha como marcador de carrera.
    - **Debajo, en split `1.35fr · 0.65fr`:**
      - Escenario unificado de pregunta + reloj + input libre + feedback privado.
      - Panel compacto **`SELLADAS`** a la derecha (o tab/bloque integrado en `round_reveal`).
- **Fortaleza:** Resalta el marcador de los 4 competidores en una fila horizontal tipo *versus HUD*, manteniendo la torre completa visible desde `y=0` sin empujarla hacia abajo.

---

## 3. Prototipos Aislados y Capturas (Fase 6)
Los prototipos estáticos (sin conexión al motor ni modificación de producción) se alojan en `docs/versus-rework/prototypes/` reutilizando los recursos auténticos del proyecto (`TowerVisual.tsx`, `PixelSceneBackdrop.tsx`, `AvatarSprite.tsx`, `src/index.css`):

- `docs/versus-rework/prototypes/index.html` y `prototype.tsx` (`?alt=a` / `?alt=b`)
- `docs/versus-rework/prototypes/PrototypeSharedTower.tsx`
- `docs/versus-rework/prototypes/AlternativeAPrototype.tsx`
- `docs/versus-rework/prototypes/AlternativeBPrototype.tsx`

### Capturas reales generadas
- **Alternativa A — Escritorio (`1280×800`):** `docs/versus-rework/prototypes/screenshots/alt-a-desktop-1280x800.png`
- **Alternativa A — Móvil (`390×844`):** `docs/versus-rework/prototypes/screenshots/alt-a-mobile-390x844.png`
- **Alternativa B — Escritorio (`1280×800`):** `docs/versus-rework/prototypes/screenshots/alt-b-desktop-1280x800.png`
- **Alternativa B — Móvil (`390×844`):** `docs/versus-rework/prototypes/screenshots/alt-b-mobile-390x844.png`

---

## 4. Resumen de Revisión de Diseño (Fase 7) y Recomendación Final

### Revisor A — Game UI y Arquitectura Visual
- **Alternativa A:** Mantiene simetría literal con el Modo Infinito, pero al incrustar los 4 chips dentro de `rpg-panel-cyan` el badge `RESPONDIENDO` se recorta contra el borde derecho (`SasukePro`, `GokuSSJ`) y omite los puntajes de los rivales.
- **Alternativa B:** Separa el *roster* competitivo arriba en `grid-cols-4` (avatar, nombre, piso, **puntaje** y estado íntegro) y ancla la torre auténtica completa a la izquierda sin empujar nada fuera de `1280×800`.
- **Recomendación Revisor A:** **Alternativa B** (corrigiendo en implementación: soporte nativo multi-avatar en `TowerVisual.tsx` para pisos `> 7`, sin doble avatar, barra segmentada nítida, header móvil en 1 línea, eliminación de duplicación móvil y `max-h` con scroll en `SELLADAS`).

### Revisor B — UX y Responsive
- **Alternativa A:** En `1280×800` recorta `RESPONDIENDO` en los chips y parte `+1120 PTS` en dos líneas; en móvil (`390×844`) duplica participantes (tira bajo torre + grilla 2×2) y envuelve el header en 3 líneas.
- **Alternativa B:** En `1280×800` muestra a los 4 competidores con sus puntajes completos, feedback en 1 línea y torre completa desde `y=0`.
- **Recomendación Revisor B:** **Alternativa B** (corrigiendo en implementación: dibujar los 4 marcadores directamente sobre los casilleros de `TowerVisual variant="horizontal"` en móvil eliminando la tira redundante, compactar header `< sm`, añadir `useMobileKeyboardViewport` / `keyboard-safe-main` y `whitespace-nowrap` en `+N PTS`).

### Recomendación Final del Lote V5
Se recomienda implementar la **Alternativa B — Escena Multijugador Integrada** en el Lote V6, integrando de forma nativa el soporte multijugador (2–4 avatares + pisos `> 7` + variante horizontal móvil) directamente en `TowerVisual.tsx` junto con los ajustes señalados por ambos revisores.

**Estado:** En espera de que el propietario examine las capturas y confirme la alternativa elegida antes de iniciar la implementación.
