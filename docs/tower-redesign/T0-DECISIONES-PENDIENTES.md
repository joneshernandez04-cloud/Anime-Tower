# LOTE T0 — Decisiones Pendientes para el Propietario

**Fecha:** 2026-12-07  
**Estado:** En espera de revisión y aprobación antes de iniciar el **Lote T1**.

---

## Decisiones que Requieren Confirmación del Propietario

1. **Elección de Dirección Artística (Fase 8):**
   - **Propuesta A (Recomendada):** Diorama Monumental 16-bit de Fachada Continua (tileset modular PNG en capas, con arcos/ventanas iluminadas y paralaje atmosférico).
   - **Propuesta B:** Corte Transversal JRPG Vivo (interior amueblado + silueta exterior).
   - **Propuesta C:** Monumento 2.5D Escalonado con Perspectiva Oblicua.

2. **Primera Torre Modelo para el Lote T1:**
   - **Opción 1 (Recomendada):** **`ATALAYA KONOHA` (`naruto`)** como torre modelo principal (validando coherencia directa con `naruto_uzumaki` y `sasuke_uchiha` V3.1), acompañada de un segundo arquetipo estructural (**`MÁSTIL SUNNY` / `one-piece`**) para demostrar diferenciación arquitectónica real.
   - **Opción 2:** **`TORRE KARIN` (`dragon-ball`)** junto a `goku_saiyan` y `vegeta_prince`.

3. **Alcance de la Secuencia Cinematográfica en Lote T1 vs. Lote T2:**
   - ¿Validar primero la nueva torre modelo + prototipo de secuencia cinematográfica en un entorno aislado o integrarla directamente en Clásico/Infinito antes de extenderla a Supervivencia, Versus Local y Versus Online? *(Recomendación: prototipo/vertical slice en T1 sobre Clásico/Infinito y unificación de los 5 modos en T2).*

4. **Ritmo de la Secuencia Cinematográfica:**
   - Confirmar duración objetivo de `tower_intro` + `camera_zoom` (propuesta: `~2.2s–3.0s` total en Clásico/Infinito; alineado exactamente con `introEndsAt` en Versus Online para no alterar reglas del servidor) y si el cartel `RONDA N` debe durar `~450ms–600ms` como overlay no bloqueante.

5. **Creación de la Skill Propia `anime-tower-art-direction`:**
   - Aprobar la creación de `.agents/skills/anime-tower-art-direction/` al inicio del Lote T1 para estandarizar la producción de los arquetipos arquitectónicos.
