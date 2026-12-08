# LOTE T0 — Inventario y Personalidad de las Torres Temáticas

**Fecha:** 2026-12-07  
**Fuente verificada:** `src/game/catalog.ts` y `src/pixel/towerThemes.ts` (36 temáticas reales: 17 franquicias + 19 categorías/géneros).

---

## 1. Diagnóstico General de las 36 Temáticas

Actualmente `src/pixel/towerThemes.ts` asigna un `towerTitle`, una de **10 `TowerArchitecture`**, un **pináculo `16×10` único (36 en total)**, un **clima (`TowerWeatherKind`, 10 tipos)** y una **paleta (`TowerPalette`)** a cada una de las 36 temáticas.

**Problema estructural:** Las 10 arquitecturas actuales solo varían un tejado SVG de `10px`, un patrón lineal de pared al `24%` de opacidad y un pedestal de `44px`. Todas comparten exactamente la misma silueta rectangular escalonada (`140px → 188px`), por lo que la gran mayoría de las torres se perciben idénticas salvo por el color.

---

## 2. Matriz Completa de Torres Temáticas

### A. Franquicias (17 temáticas)

| ID / Temática | Torre Asociada | Arquitectura Actual | Clima Actual | Materiales Actuales | Identidad Visual Actual vs. Problemas | Potencial de Rediseño (Torre vs. Localización Futura) |
|---|---|---|---|---|---|---|
| `naruto` (Naruto) | `ATALAYA KONOHA` | `shinobi-tower` | `petals` (`#F5A14B`, `#F2ACA6`) | Celosía shoji naranja/pizarra | **Problema:** Cajas shoji planas; solo el kunai `16×10` la identifica | **Muy Alto:** Torre de vigilancia shinobi en madera lacada, tejados curvos, estandartes de pergamino, linternas de papel. *Loc:* Aldea de Konoha y Monte Hokage |
| `one-piece` (One Piece) | `MÁSTIL SUNNY` | `pirate-mast` | `sea-spray` (`#77D8D5`, `#FFFDF7`) | Tablones horizontales y bronce | **Problema:** Parece edificio escalonado pintado de marrón, no un navío/mástil | **Muy Alto:** Mástil mayor naval con cofas escalonadas, velas recogidas, jarcias/cuerdas, cañones y mascarón de proa en base. *Loc:* Isla tropical / mar del Grand Line |
| `dragon-ball` (Dragon Ball) | `TORRE KARIN` | `pagoda` | `ki-sparks` (`#FCE6A6`, `#FF9E44`) | Madera pagoda genérica | **Problema:** No recuerda a la icónica Torre de Karin ni al Templo de Kamisama | **Muy Alto:** Pilar monumental vertical coronado por santuario esférico/cúpula sagrada, nubes bajas rodeando la base. *Loc:* Tierra Sagrada de Karin / cielo sobre nubes |
| `bleach` (Bleach) | `SEIREITEI` | `shinobi-tower` | `spirit-wisps` (`#77D8D5`, `#C9ADF0`) | Celosía blanca/cian | **Problema:** Reutiliza arquitectura de Konoha | **Alto:** Torreón tradicional blanco del Seireitei, muros de cal, puertas torii/senkaimon, estandartes de escuadrón. *Loc:* Sociedad de Almas |
| `attack-on-titan` (AoT) | `MURALLA MARÍA` | `fortress-wall` | `embers` (`#F2ACA6`, `#D87872`) | Mampostería simple | **Problema:** Muro sin escala monumental ni contrafuertes | **Muy Alto:** Bastión colosal de piedra ciclópea, contrafuertes, poleas/ascensores y almenas militares. *Loc:* Distrito Shiganshina tras la muralla |
| `demon-slayer` (Demon Slayer) | `FORTALEZA SOL` | `pagoda` | `petals` (`#C9ADF0`, `#FF8E6E`) | Pagoda estándar | **Problema:** Igual silueta que Dragon Ball/Romance | **Alto:** Mansión tradicional Taisho con glicinias colgantes, tatami visible, faroles cálidos y tejas oscuras. *Loc:* Bosque de glicinias nocturno |
| `jujutsu-kaisen` (JJK) | `SANTUARIO` | `cursed-shrine` | `spirit-wisps` (`#77D8D5`, `#C9ADF0`) | Santuario oscuro | **Problema:** Poca atmósfera maldita | **Alto:** Santuario maldito retorcido con sellos ofuda, cuerdas shimenawa y energía violeta/carmesí. *Loc:* Dominio / Shibuya nocturno |
| `my-hero-academia` (MHA) | `TORRE U.A.` | `arena-stadium` | `ki-sparks` (`#7FB5A4`, `#FCE6A6`) | Estadio genérico | **Problema:** No refleja rascacielos de cristal de U.A. | **Alto:** Rascacielos heroico de cristal y acero con pantallas LED y helipuerto. *Loc:* Campus U.A. / metrópoli |
| `hunter-x-hunter` (HxH) | `COLISEO CIELO` | `arena-stadium` | `ki-sparks` (`#7FE08D`, `#77D8D5`) | Estadio genérico | **Problema:** Idéntico molde a MHA y Haikyuu | **Muy Alto:** Rascacielos monumental de combates (Coliseo del Cielo) con cornisas art-decó y rings iluminados. *Loc:* Ciudad deportiva |
| `fullmetal-alchemist` (FMA) | `FORJA AMESTRIS` | `alchemy-foundry` | `ki-sparks` (`#77D8D5`, `#F0C66A`) | Tuberías/fundición básicas | **Problema:** Falta estética industrial-victoriana | **Alto:** Torre de ladrillo, engranajes de latón, chimeneas de vapor y círculos de transmutación grabados. *Loc:* Central City |
| `one-punch-man` (OPM) | `SEDE HÉROES` | `cyber-spire` | `arena-sparks` (`#FCE6A6`, `#F2ACA6`) | Espira cyber básica | **Problema:** Genérica | **Medio-Alto:** Fortaleza bunker metálica de la Asociación de Héroes con antenas y compuertas blindadas. *Loc:* Ciudad A |
| `haikyuu` (Haikyuu!!) | `GIMNASIO CROW` | `arena-stadium` | `arena-sparks` (`#FF9E44`, `#FCE6A6`) | Estadio genérico | **Problema:** No parece un pabellón deportivo japonés | **Medio:** Gradas y marcador electrónico apilados, redes y focos de pabellón. *Loc:* Gimnasio nacional |
| `blue-lock` (Blue Lock) | `NÚCLEO EGO` | `cyber-spire` | `neon-rain` (`#4ED8F5`, `#77A8FF`) | Espira cyber básica | **Problema:** Falta estética de complejo pentagonal futurista | **Alto:** Complejo hexagonal de paneles LED azul eléctrico, pantallas tácticas y pasarelas metálicas. *Loc:* Instalaciones Blue Lock |
| `chainsaw-man` (CSM) | `TORRE MOTOS.` | `alchemy-foundry` | `embers` (`#FF7A5C`, `#FCE6A6`) | Fundición industrial | **Problema:** Comparte molde con FMA | **Alto:** Edificio urbano brutalista de hormigón agrietado, tuberías, cables y neón sucio. *Loc:* Tokio urbano nocturno |
| `frieren` (Frieren) | `AGUJA ÉLFICA` | `arcane-spire` | `mana-snow` (`#E6F2FF`, `#77D8D5`) | Espira arcana básica | **Problema:** Poca delicadeza élfica/medieval | **Alto:** Torre de piedra blanca antigua cubierta de hiedra, arcos ojivales y cristales de maná. *Loc:* Ruinas élficas / pradera |
| `black-clover` (Black Clover) | `TORRE TRÉBOL` | `arcane-spire` | `spirit-wisps` (`#7FE08D`, `#F2ACA6`) | Espira arcana básica | **Problema:** Igual molde que Frieren | **Alto:** Torreón de grimorios con vitrales góticos, estandartes de órdenes mágicas y piedra oscura. *Loc:* Reino del Trébol |
| `jojos-bizarre-adventure` (JoJo) | `OBELISCO STAND` | `jojo-obelisk` | `menacing-stars` (`#F0C66A`, `#E08CF5`) | Obelisco básico | **Problema:** Poca extravagancia estilística | **Alto:** Columna grecorromana-pop dorada y magenta con relieves ornamentales y símbolos *ゴゴゴ*. *Loc:* Cairo / Morioh estilizado |

### B. Categorías y Géneros (19 temáticas)

| ID / Temática | Torre Asociada | Arquitectura Actual | Clima Actual | Problemas Principales | Potencial de Rediseño |
|---|---|---|---|---|---|
| `shonen` | `TORRE SHONEN` | `shinobi-tower` | `embers` | Reutiliza arquitectura shinobi | **Alto:** Coliseo ardiente de entrenamiento con antorchas y gradas |
| `seinen` | `BASTIÓN SEINEN` | `fortress-wall` | `embers` | Genérica oscura | **Alto:** Catedral/ciudadela gótica sombría con gárgolas |
| `isekai` | `PORTAL ISEKAI` | `arcane-spire` | `mana-snow` | Genérica arcana | **Alto:** Torre del gremio de aventureros con portales rúnicos |
| `romance` | `TEMPLO SAKURA` | `pagoda` | `petals` | Pagoda genérica | **Alto:** Pabellón romántico rodeado de cerezos, celosías y farolillos |
| `deportes` | `ESTADIO SPOKON` | `arena-stadium` | `arena-sparks` | Genérica estadio | **Medio:** Torre de marcadores, reflectores y trofeos |
| `accion-aventura` | `FARO AVENTURA` | `pirate-mast` | `gold-dust` | Reutiliza mástil pirata | **Alto:** Faro de piedra costero con haz de luz y brújula |
| `fantasia` | `TORRE DRAGÓN` | `arcane-spire` | `mana-snow` | Reutiliza espira arcana | **Alto:** Torreón medieval de castillo con dragones esculpidos |
| `ciencia-ficcion` | `AGUJA CYBER` | `cyber-spire` | `neon-rain` | Genérica cyber | **Alto:** Rascacielos cyberpunk con neones, hologramas y cables |
| `terror-sobrenatural` | `TORRE ESPECTRAL` | `cursed-shrine` | `spirit-wisps` | Genérica oscura | **Alto:** Mansión/torre embrujada inclinada con ventanas rotas y niebla |
| `misterio-psicologico` | `TORRE ENIGMA` | `alchemy-foundry` | `neon-rain` | No evoca misterio/detective | **Alto:** Torre del reloj victoriana con engranajes internos y vitrales |
| `comedia` | `TORRE COMEDIA` | `pagoda` | `arena-sparks` | Pagoda seria para comedia | **Medio:** Teatro/escenario colorido con carteles y confeti |
| `slice-of-life` | `AZOTEA ESCOLAR` | `pagoda` | `petals` | Una pagoda no es una escuela | **Alto:** Edificio escolar japonés real (aulas, ventanas, reloj, azotea con valla) |
| `personajes` | `SALÓN LEYENDAS` | `jojo-obelisk` | `gold-dust` | Reutiliza obelisco JoJo | **Medio:** Monumento conmemorativo de mármol y oro con nichos |
| `antagonistas` | `CIUDADELA CAOS` | `cursed-shrine` | `embers` | Reutiliza santuario | **Alto:** Fortaleza volcánica de obsidiana y pinchos |
| `protagonistas` | `TORRE HÉROES` | `fortress-wall` | `ki-sparks` | Reutiliza muralla | **Medio:** Bastión luminoso de mármol blanco y estandartes |
| `poderes-habilidades` | `NÚCLEO PODER` | `cyber-spire` | `ki-sparks` | Reutiliza cyber-spire | **Medio:** Monolito energético rúnico-tecnológico flotante |
| `organizaciones-grupos` | `SEDE GREMIOS` | `fortress-wall` | `menacing-stars` | Reutiliza muralla | **Medio:** Cuartel general con escudos y banderines por piso |
| `cultura-general` | `PAGODA OTAKU` | `pagoda` | `gold-dust` | Pagoda base por defecto | **Alto:** Torre insignia de Akihabara/Pagoda tradicional híbrida |
| `manga-adaptaciones` | `TORRE MANGA` | `alchemy-foundry` | `gold-dust` | No evoca manga/editorial | **Alto:** Imprenta/biblioteca monumental de tomos apilados y plumillas |

---

## 3. Catálogo Cerrado de 8 Arquetipos Arquitectónicos Maestros

Para evitar que las 36 temáticas repitan una misma silueta rectangular o dispersen esfuerzos en 36 edificios imposibles de mantener, todas las torres se agrupan en **8 arquetipos estructurales cerrados** con silueta, materiales y proporciones propias (más variantes de adornos, estandartes y pináculo `32×24` / `48×28 px`):

| Arquetipo Maestro | Silueta y Estructura Propia | Temáticas Asignadas (36 totales) |
|---|---|---|
| **1. `pagoda-shinobi`** | Tejas curvas japonesas, celosías shoji, columnas de madera lacada y linternas | `naruto`, `dragon-ball` (variante pilar-santuario), `bleach`, `demon-slayer`, `romance`, `cultura-general` |
| **2. `naval-mast`** | Mástil mayor con cofas escalonadas, velas recogidas, jarcias y casco/faro en base | `one-piece`, `accion-aventura` (variante faro costero) |
| **3. `bastion-fortress`** | Piedra ciclópea, contrafuertes continuos, almenas y arcos de carga | `attack-on-titan`, `seinen`, `protagonistas`, `organizaciones-grupos` |
| **4. `arcane-citadel`** | Torreón ojival/medieval, piedra clara u oscura, vitrales, runas y pináculos | `frieren`, `black-clover`, `isekai`, `fantasia` |
| **5. `cursed-shrine`** | Santuario retorcido o mansión sombría con ofuda, cuerdas shimenawa y gárgolas | `jujutsu-kaisen`, `terror-sobrenatural`, `antagonistas` |
| **6. `urban-arena`** | Rascacielos/estadio de cristal, acero, gradas iluminadas y marcadores | `my-hero-academia`, `hunter-x-hunter`, `haikyuu`, `deportes`, `shonen`, `slice-of-life` (variante edificio escolar) |
| **7. `cyber-monolith`** | Estructura tecnológica/brutalista con paneles LED, antenas, cables y neón | `blue-lock`, `one-punch-man`, `ciencia-ficcion`, `poderes-habilidades` |
| **8. `industrial-archive`** | Ladrillo victoriano/brutalista, latón, relojes, engranajes o estanterías monumentales | `fullmetal-alchemist`, `chainsaw-man`, `misterio-psicologico`, `manga-adaptaciones`, `jojos-bizarre-adventure` (variante obelisco ornamental), `personajes`, `comedia` |

---

## 4. Principio de Diferenciación: Arquitectura vs. Localización

Para evitar que las 36 torres sigan siendo «el mismo rectángulo con otro color», el nuevo sistema separa estrictamente:

1. **A. La Torre (Lote T1+):** Su silueta constructiva, arquetipo arquitectónico (ej. *Pagoda Japonesa*, *Mástil Naval*, *Bastión de Piedra*, *Torre Escolar*, *Rascacielos Cyber*, *Torreón Arcano*, *Pilar Sagrado*), materiales pixel art (tejas, madera, sillares, acero, cristal), columnas continuas, vanos/ventanas y coronación.
2. **B. La Localización (Fase posterior — ver `T0-LOCALIZACIONES-FUTURAS.md`):** El territorio donde se asienta (cielo, horizonte, mar/isla, aldea, ciudad, bosque, iluminación ambiental). La torre debe **anclarse** al terreno mediante una base integrada, pero su arquitectura es independiente para permitir reutilización y crecimiento ordenado.
