---
trigger: always_on
description: "Regla obligatoria de reutilización de interfaces existentes en ANIME TOWER. Prohíbe crear pantallas o flujos visuales nuevos sin autorización explícita cuando ya existe una experiencia de modo reutilizable."
---

# Regla: reutilización obligatoria de interfaces existentes

**Ámbito:** todas las modalidades, funcionalidades y experiencias interactivas del proyecto ANIME TOWER.
**Prioridad:** obligatoria. Prevalece sobre preferencias estéticas o decisiones de implementación que creen una experiencia paralela sin necesidad demostrada.

## Principio central

**No crear una nueva interfaz de juego cuando ya existe una interfaz que cumple esa función.** La reutilización es la opción predeterminada. Crear una pantalla, flujo visual o sistema de presentación nuevo requiere una solicitud explícita del usuario o una autorización concreta después de explicar por qué la reutilización no es viable.

Una modalidad nueva no implica automáticamente una interfaz nueva. Si es una variante, desafío, evento, nivel de dificultad, torneo o configuración de un modo existente, debe utilizar la experiencia de ese modo.

## Reutilización obligatoria

Antes de diseñar o implementar cualquier interfaz:

1. Inspeccionar las pantallas, componentes, hooks, escenas, estilos, animaciones, controles y flujos existentes que estén relacionados con la funcionalidad solicitada.
2. Identificar cuál es el modo existente más cercano y cuál es su recorrido completo, desde la entrada al modo hasta el juego y los resultados.
3. Reutilizar sus componentes y comportamiento visual, evitando duplicar estructuras ya resueltas.
4. Implementar la diferencia mediante configuración, reglas, datos, estado, servicios o un adaptador mínimo, siempre que sea posible.
5. Mantener coherencia con la portada, torre, cinemáticas, transiciones, animaciones, temporizadores, controles, paneles de respuestas y resultados que ya utiliza ese modo.

No basta con reutilizar colores o algunos componentes aislados si la experiencia existente puede reutilizarse de extremo a extremo.

## Ejemplo vinculante: Reto Diario Experto

El Reto Diario pertenece a la familia del modo Clásico. Por tanto, su experiencia de juego debe reutilizar el flujo visual y los componentes del modo Clásico ya existentes: portada/entrada, presentación de la torre, escena, cinemáticas y animaciones, pantalla de pregunta, respuestas, temporizador, transiciones y resultados.

La dificultad Experto, los límites de respuestas canónicas, la fecha diaria, la validación autoritativa del servidor y el ranking son diferencias de reglas, datos y arquitectura. **No justifican por sí mismas crear `DailyChallengeScreen` como una experiencia de juego independiente ni rediseñar el recorrido visual.** Se debe conectar la lógica específica del reto al flujo compartido del Clásico mediante la adaptación mínima necesaria.

Este principio aplica igualmente a futuras variantes de Versus, Supervivencia, Tower Rush u otros modos: primero se reutiliza la experiencia existente que corresponda.

## Cuándo se permite una interfaz nueva

Solo se puede crear una nueva pantalla o experiencia de juego cuando se cumpla una de estas condiciones:

- El usuario la solicita explícitamente.
- Existe una diferencia funcional real que hace inviable reutilizar la interfaz existente sin introducir complejidad o errores mayores.

En el segundo caso, **no implementar todavía**. Presentar primero al usuario:

- qué interfaz y componentes existentes se inspeccionaron;
- qué partes pueden reutilizarse;
- cuál es la limitación concreta que impide la reutilización completa;
- cuál sería la extensión mínima propuesta;
- qué elementos visuales y de interacción se mantendrían compartidos.

Esperar autorización explícita. La conveniencia del desarrollador, la separación de servicios o endpoints, la existencia de un nuevo estado de servidor, o el deseo de aislar código no son razones suficientes para crear una interfaz paralela.

## Separar lógica y presentación

Una arquitectura de servidor nueva o un flujo de datos distinto no exige una interfaz nueva. Cuando una funcionalidad necesita backend, persistencia, autenticación, sincronización o validación autoritativa:

- mantener la presentación existente;
- crear o adaptar servicios, controladores, repositorios y tipos de estado;
- introducir un adaptador entre la lógica específica y los componentes compartidos;
- evitar duplicar pantallas solo porque el origen de los datos sea distinto.

La interfaz compartida puede recibir configuración o un contrato de estado que permita conservar el mismo diseño y comportamiento mientras cambia la lógica interna.

## Revisión obligatoria antes de implementar

Toda tarea que afecte una experiencia de juego debe incluir una breve **matriz de reutilización** antes de modificar archivos:

| Elemento | Implementación existente | Acción prevista |
| --- | --- | --- |
| Entrada/portada | Componente real identificado | Reutilizar |
| Torre/escena | Componente real identificado | Reutilizar |
| Cinemáticas/animaciones | Componentes reales identificados | Reutilizar |
| Preguntas/respuestas | Componentes reales identificados | Reutilizar |
| Temporizador/transiciones | Componentes reales identificados | Reutilizar |
| Resultados | Componente real identificado | Reutilizar |
| Lógica específica | Servicio/regla existente o nuevo | Adaptar lo mínimo |

Los nombres de componentes deben salir de la inspección del repositorio; no inventarlos. Si algún elemento no existe o no puede reutilizarse, explicar por qué.

## Criterios de aceptación

Una implementación cumple esta regla cuando:

- reutiliza la experiencia de juego existente más cercana, de extremo a extremo;
- no duplica una pantalla o flujo que ya existe;
- limita los cambios a reglas, configuración, datos, estado, servicios y adaptadores necesarios;
- conserva las convenciones visuales y las animaciones existentes;
- documenta cualquier excepción previamente autorizada por el usuario.

En la revisión del diff, buscar expresamente nuevas pantallas, componentes de juego, layouts y flujos que dupliquen los existentes. Si aparecen sin autorización, detener la implementación y proponer su sustitución por la interfaz compartida.

## Instrucción para el asistente y los agentes

No recomendar, diseñar, generar código ni redactar planes que creen una interfaz nueva por defecto. Primero buscar la implementación existente y proponer su reutilización. No interpretar el silencio del usuario como permiso. La aprobación de una nueva funcionalidad o de su backend **no** equivale a aprobar una nueva interfaz.
