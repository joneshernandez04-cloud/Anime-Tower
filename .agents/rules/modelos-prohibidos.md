# Regla: modelos prohibidos (Gemini Carbon, Orchestrator Carbon, Claude Opus, Gemini Hydrogen)

Está **prohibido** utilizar en este proyecto:
- `gemini carbon` y cualquier variante suya (por ejemplo `gemini-carbon-*`).
- `orchestrator carbon` y cualquier variante.
- `claude opus` y todas sus variantes (por ejemplo `claude-opus-*`, cualquier versión).
- `gemini hydrogen` y cualquier variante suya (por ejemplo `gemini-hydrogen-*`).

## Qué hacer
- Si detectas que tú, un subagente, un workflow o cualquier persona está usando **`gemini hydrogen`** (o cualquiera de sus variantes), **cámbialo inmediatamente por el modelo `Gemini Helium`**.
- Si detectas que tú, un subagente, un workflow o cualquier persona está usando alguno de los otros modelos prohibidos (`gemini carbon`, `orchestrator carbon`, `claude opus`), **detén inmediatamente el proceso**.
- Luego explica esta regla al usuario: el uso de estos modelos está prohibido en el proyecto, e indica que debe elegirse otro modelo (o informa del cambio inmediato a `Gemini Helium` en el caso de `gemini hydrogen`).
- No continúes la tarea con un modelo prohibido ni sustituyas automáticamente `gemini carbon`, `orchestrator carbon` o `claude opus` sin confirmación del usuario.
- Al invocar subagentes o workflows, nunca selecciones estos modelos.
