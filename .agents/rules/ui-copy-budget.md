---
trigger: always_on
description: "Presupuesto estricto de texto para menús, botones, tarjetas y modales de ANIME TOWER. Mantiene todo el copy visible en español, breve y visual."
---

# Presupuesto de Copy UI (`ui-copy-budget`)

Todo el texto visible del producto debe permanecer en **español**. La interfaz prioriza la claridad visual, la lectura instantánea tipo arcade y los datos concretos sobre las explicaciones narrativas.

## Reglas obligatorias

1. **Botones de acción (máximo 1–2 palabras):**
   - Usa verbos directos o etiquetas cortas (`Jugar`, `Crear sala`, `Unirse`, `Equipar`, `Volver`, `Listo`, `Confirmar`, `Cerrar`).
   - Evita frases largas o redundantes en botones (`Haz clic aquí para jugar`, `Volver al menú principal`).

2. **Tarjetas de modo, torre o temática:**
   - Estructura máxima: **Título** + **1 línea de ≤ 45 caracteres** o **badges cortos** (`7 pisos`, `1v1`, `Online`, `Infinito`, `Local`, `3 vidas`).
   - **Prohibido** incluir párrafos explicativos, descripciones de varias líneas o texto de relleno dentro de tarjetas seleccionables.

3. **Cero subtítulos de relleno:**
   - Elimina subtítulos que repitan el título de la pantalla o la acción obvia.
   - Prohibidas frases genéricas como *"Selecciona una opción para comenzar..."*, *"Elige tu modo de juego favorito"* o similares.

4. **Prohibición de botones `?` flotantes y badges decorativos no solicitados:**
   - **Prohibido** agregar botones `?` flotantes en tarjetas de modo/temática o badges decorativos no solicitados en menús y tarjetas.
   - Si una mecánica requiere explicación detallada, muéstrala únicamente en el flujo correspondiente después de elegir el modo o dentro de `Cómo jugar`, nunca como popovers `?` o etiquetas extra sobre tarjetas de selección.

5. **Icono + dato corto:**
   - Prioriza siempre **icono + métrica/etiqueta corta** (`7 pisos`, `30s`, `x2`, `Nvl 5`) frente a texto narrativo.
   - Si un dato ya se comunica con un badge o icono claro, no lo repitas en texto plano.
