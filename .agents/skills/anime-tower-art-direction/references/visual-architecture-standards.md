# Estándares Visuales y Arquitectónicos — ANIME TOWER

## 1. Identidad visual 16-bit (Diorama Monumental)

Las torres de **ANIME TOWER** deben compartir densidad de detalle, contraste, sombreado y lectura con los personajes **Chibi JRPG V3.1**. Están prohibidas las torres que parezcan bloques provisionales, rectángulos apilados o plataformas flotantes desconectadas.

Cada torre debe garantizar:
- **Silueta arquitectónica propia y reconocible** al instante incluso en vista completa.
- **Estructura continua con volumen y profundidad:** pilares, cornisas, relieves, vigas, barandillas, vanos y sombreado direccional consistente.
- **Detalles temáticos auténticos:** materiales, ornamentos y heráldica propios de la franquicia o categoría.
- **Plataformas integradas naturalmente en la arquitectura:** cada piso jugable forma parte de la construcción, nunca repisas pegadas sin soporte.
- **Base sólida apoyada en el suelo:** zócalo/cimentación arquitectónica con transición visual creíble hacia el terreno (evitar torres flotando en el aire).
- **Lectura clara de los pisos:** en Classic se deben distinguir inequívocamente los **7 pisos jugables** (sin confundir base ni remate/corona con pisos).
- **Zona de tránsito despejada:** espacio vertical y lateral suficiente para que los personajes permanezcan de pie y asciendan sin quedar ocultos por aleros ni recortados.

---

## 2. Las 8 familias arquitectónicas de referencia (T0)

Las familias sirven como punto de partida estructural; **nunca copies una plantilla limitándote a cambiar colores**. Cada torre debe interpretar su temática con identidad propia:

| # | Familia (`TowerMasterArchetype`) | Rasgos estructurales de referencia | Referencia aprobada |
| :---: | :--- | :--- | :--- |
| 1 | `pagoda-shinobi` | Tejados curvos escalonados, aleros de madera, pilares lacados, farolillos | **Atalaya Konoha** (`naruto`, Diorama V2) |
| 2 | `naval-mast` | Mástil central, cofas, velamen recogido, jarcias, cubierta y proa naval | **Mástil Sunny** (`one-piece`, Diorama V2) |
| 3 | `bastion-fortress` | Torreón defensivo, almenas, contrafuertes de piedra, estandartes | — |
| 4 | `arcane-citadel` | Agujas cristalinas, arcos arcanos, observatorios y runas talladas | — |
| 5 | `cursed-shrine` | Santuario torii/sellos, madera envejecida, amuletos y talismanes | — |
| 6 | `urban-arena` | Estructura deportiva/urbana, gradas, focos, pasarelas metálicas | — |
| 7 | `cyber-monolith` | Monolito futurista, paneles luminosos, conductos de energía, acero | — |
| 8 | `industrial-archive` | Engranajes, tuberías, mampostería industrial, barandales de hierro | — |

> **Referencias de producción aprobadas (no modificar ni reemplazar sin orden expresa):**
> - **Atalaya Konoha** (`naruto`): pagoda shinobi con base de piedra y delantal de plaza (`groundApron`).
> - **Mástil Sunny** (`one-piece`): mástil naval integrado sobre cubierta de embarcación.

---

## 3. Reglas obligatorias de calidad Pixel Art

Toda pieza gráfica (torre Classic, base Infinita, módulos `0..3` Infinitos, fondos si aplican, o sprites de prueba) debe cumplir:
- **Cuadrícula de píxeles consistente:** prohibidos los *mixels* (píxeles de distintos tamaños mezclados en un mismo asset).
- **Escalado estrictamente `nearest-neighbor`:** CSS `image-rendering: pixelated` y `Image.Resampling.NEAREST` al procesar imágenes.
- **Cero desenfoque y cero antialiasing accidental:** bordes nítidos sin difuminados ni semitransparencias sucias.
- **Transparencia limpia en RGBA:** alpha binario (`0` o `255`) en siluetas y sprites sobre fondo transparente; cero halos blancos o oscuros.
- **Sin deformación ni recorte de fotogramas:** antes de procesar cualquier spritesheet, inspeccionar sus dimensiones reales, columnas, filas y bounding box completo de cada frame.
