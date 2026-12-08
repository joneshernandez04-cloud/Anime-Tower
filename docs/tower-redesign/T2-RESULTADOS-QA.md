# LOTE T2 — RESULTADOS DE QA Y VERIFICACIÓN

---

## 1. Regresión completa (`lint`, `test`, `build`)

| Comando | Resultado | Detalle |
|---|---|---|
| `npm run lint` (`tsc --noEmit`) | **PASS** | 0 errores de tipos en toda la aplicación |
| `npm test` (`vitest run`) | **PASS** | **44/44 archivos**, **283/283 tests** (incluyendo 8 nuevos tests en [loteT2TowerScene.test.ts](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/tests/loteT2TowerScene.test.ts)) |
| `npm run build` (`vite build`) | **PASS** | Compilación limpia post-revisiones en `1.35 s`, assets migrados empaquetados (`konoha_tower`, `sunny_tower`, `luffy_climb_40f`, chunks `TowerCinematicIntro` y `TowerSealedAnswersWidget`) |

Ver también el acta completa de las 3 revisiones independientes en [T2-REVISIONES.md](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/docs/tower-redesign/T2-REVISIONES.md).

---

## 2. Verificación continua en vivo (Chrome DevTools Protocol)

### 2.1. Duración real del difuminado de entrada (`1.0 s` con `cubic-bezier(0.37, 0, 0.63, 1)`)
Muestreo de `getComputedStyle(el).opacity` cada `~95 ms` en reproducción continua real:
- `0 ms`: `0.01`
- `189 ms`: `0.14`
- `378 ms`: `0.42`
- `473 ms`: `0.55`
- `662 ms`: `0.84`
- `851 ms`: `0.98`
- `946 ms`: `1.00`

Confirmado: progresión continua y perceptible durante todo el segundo completo (no completa el 90 % en `0.3 s` y no se acorta a `0.45 s`).

### 2.2. Teclado virtual móvil (`390 × 844`)
- **Teclado cerrado:** [t2-mobile-keyboard-closed-390x844.png](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/docs/tower-redesign/evidence/t2/t2-mobile-keyboard-closed-390x844.png) — tarjeta en base, botón `Selladas · 2` compacto, mástil visible.
- **Teclado abierto (`290 px` simulado vía `visualViewport`):** [t2-mobile-keyboard-open-390x844.png](file:///c:/Users/jones/OneDrive/Documentos/Antigravity/Anime%20Tower/Anime-Tower/docs/tower-redesign/evidence/t2/t2-mobile-keyboard-open-390x844.png) — la tarjeta completa (enunciado + `<input>` + `CONFIRMAR`) se eleva limpiamente por encima del teclado, mientras la cámara de la torre permanece completamente inmóvil.

---

## 3. Cobertura de pruebas unitarias T2 (`tests/loteT2TowerScene.test.ts`)

1. Registro completo de las **36 temáticas** reales (`2` Diorama V2 + `34` adaptadores de compatibilidad).
2. Métrica única `FLOOR_STEP = 76` verificada en los **7 pisos exactos** de Clásico y en **35 pisos consecutivos** de Infinito.
3. Existencia física de los 15 assets migrados en `src/assets/towers/` incluyendo `luffy_climb_40f.png` (`40` frames, altura `192`).
4. Carriles horizontales sin superposición para `1, 2, 3 y 4` jugadores + ciclo de sombras ancladas (`computeAnchoredShadows`).
5. Tiempos cinematográficos exactos (`500 ms` + `1000 ms` difuminado + `2000 ms` permanencia, `cubic-bezier(0.37, 0, 0.63, 1)`).
6. Renderizado de los 6 avatares V3.1 (Naruto, Goku, Luffy, Zoro, Sasuke, Vegeta) + adaptador de compatibilidad en Piso 30.
7. Deduplicación canónica de `TowerSealedAnswersWidget` y auto-repliegue móvil ante teclado abierto.
8. Integración de `TowerScene` en los 5 modos (incluyendo sustitución de la torre rectangular de `VersusMultiTowerVisual`).

---

## 4. Limitaciones pendientes para lotes posteriores

- Producción artística Diorama V2 de las otras **34 torres temáticas** (actualmente servidas con seguridad por `CompatTowerFacade` respetando `FLOOR_STEP = 76` y sus paletas originales).
- Desarrollo de las **localizaciones ambientales** específicas (actualmente se mantienen los fondos existentes).
