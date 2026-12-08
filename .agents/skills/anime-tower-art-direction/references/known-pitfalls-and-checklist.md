# Errores Históricos (T0–T2) y Lista de Comprobación Final

## 1. Los 12 errores que NO deben repetirse

1. **Torres demasiado simples:** estructuras que parecen rectángulos o bloques apilados con mucho menos detalle que los personajes V3.1.
   - *Solución:* exigir arquitectura completa 16-bit con volumen, profundidad, materiales y ornamentos coherentes con V3.1.
2. **Cantidad incorrecta de pisos:** torres Classic que no muestran exactamente 7 pisos jugables.
   - *Solución:* contar y verificar visualmente `P1`..`P7`, excluyendo explícitamente la base y la corona.
3. **Bases flotantes:** torres suspendidas en el aire sin conexión visual con el terreno.
   - *Solución:* diseñar base sólida con cimentación/delantal (`groundApron` o equivalente) apoyada en el suelo.
4. **Personajes flotando o mal aterrizados:** pies desalineados respecto a la plataforma.
   - *Solución:* respetar `FLOOR_STEP = 76`, `CLASSIC_FLOOR_FEET_Y`, `getInfiniteFloorFeetY`, `getAvatarDisplayMetrics` y anclajes reales; nunca compensar con offsets arbitrarios por personaje.
5. **Colisiones con techos y elementos decorativos:** aleros o vigas que tapan o recortan la cabeza/sombrero.
   - *Solución:* despejar la zona de tránsito entre pisos y comprobar especialmente el sombrero de Luffy durante toda su escalada de `40` frames (`64×192`).
6. **Modificaciones incorrectas de la animación de Luffy:** añadir un tercer brazo artificial o soltar el agarre antes de superar la plataforma.
   - *Solución:* conservar sus dos brazos originales (`luffy_climb_40f.png`), mantener manos ancladas durante la tracción y adaptar la arquitectura a `FLOOR_STEP = 76`.
7. **Sombras inconsistentes durante el ascenso:** sombra que vuela pegada al personaje en el aire.
   - *Solución:* mantener la sombra de origen anclada en su plataforma desvaneciéndose (`computeAnchoredShadows`), invisible en el aire y emergiendo en destino antes de aterrizar.
8. **Animaciones y movimientos desincronizados:** crear bucles paralelos por modo.
   - *Solución:* reutilizar el controlador `requestAnimationFrame` y sesiones por jugador de `TowerScene.tsx` (y deduplicación por `roundId` en Versus Online).
9. **Introducciones distintas entre modos:** reemplazar o recortar la secuencia cinematográfica.
   - *Solución:* separar ambos títulos: `TopicIntroCover` muestra **solo el nombre de la temática** de forma inmediata (sin animación de entrada), y `TowerCinematicIntro` muestra **el nombre de la torre** arriba junto a la cima tras abrir las puertas (estilo T1.3/T2 sin caja, `1000 ms` `cubic-bezier(0.37, 0, 0.63, 1)`), manteniendo `introEndsAt` + `clockOffsetMs` en online.
10. **Cambiar la tarjeta de pregunta al acertar:** mostrar tarjetas de celebración o banners verdes redundantes.
    - *Solución:* mantener la misma tarjeta, iluminar únicamente el `<input>` en verde claro con el nombre canónico y reproducir sonido.
11. **Duplicar componentes visuales por modo:** encerrar la torre en una columna estrecha o crear UI paralelas (como ocurrió inicialmente en Versus Online antes de T2.1).
    - *Solución:* usar `TowerScene` a pantalla completa (`layout="stage"`), `TowerSealedAnswersWidget` y la composición compartida en todos los modos.
12. **Cámara inestable al abrir el teclado móvil:** mover la cámara de la torre o desmontarla al abrir el teclado virtual.
    - *Solución:* mantener `TowerScene` montada y fija en `z-0`, y elevar únicamente la tarjeta/formulario con `useMobileKeyboardViewport` y `visualViewport`.

---

## 2. Lista de comprobación final obligatoria

Antes de aprobar o integrar cualquier torre nueva, confirma cada punto:

- [ ] Estilo 16-bit coherente en detalle e iluminación con los personajes V3.1.
- [ ] Arquitectura reconocible, con profundidad y sin rectángulos apilados genéricos (ni simple recoloración).
- [ ] Base arquitectónica con contacto visual claro con el suelo.
- [ ] Exactamente **7 pisos jugables** en Classic, excluyendo base y corona.
- [ ] Compatibilidad modular continua con modos infinitos (`*_inf_base.png` + `*_inf_mod_0..3.png`), sin cima accesible.
- [ ] `FLOOR_STEP = 76` respetado sin excepciones ni constantes paralelas.
- [ ] Anclajes reales, aterrizajes exactos y animación `idle` activa en reposo.
- [ ] Sombras duales ancladas (`computeAnchoredShadows`) correctas durante todo el ascenso.
- [ ] Sin recortes ni colisiones con techos/aleros (incluyendo sombrero de Luffy `40f`).
- [ ] Sin *mixels*, halos, antialiasing ni deformaciones (`nearest-neighbor`, RGBA limpio).
- [ ] Registrada en `towerSceneRegistry.ts` y compatible con `TowerScene.tsx` y `TowerCinematicIntro.tsx`.
- [ ] Validada en escritorio (`1792×850`, `1280×800`) y móvil (`390×844` con y sin teclado virtual).
- [ ] Pruebas unitarias/visuales, `npm run lint`, `npm test` y `npm run build` en verde.
