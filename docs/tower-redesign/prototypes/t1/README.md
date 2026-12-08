# Prototipo Aislado — LOTE T1 (Atalaya Konoha & Mástil Sunny)

Este prototipo aislado demuestra la **Propuesta A — Diorama Monumental 16-bit de Fachada Continua**, la coherencia artística entre **Personajes V3.1 + Torre + Fondo** y el **ciclo cinematográfico completo** sin modificar ningún archivo funcional de producción.

## Cómo abrir el prototipo

1. Iniciar el servidor local de desarrollo del repositorio:
   ```bash
   npm run dev
   ```
2. Abrir cualquiera de las URLs en el navegador:
   - **Atalaya Konoha (Interactivo completo, Naruto):**
     `http://localhost:3000/docs/tower-redesign/prototypes/t1/index.html`
   - **Atalaya Konoha con Goku (prueba de coherencia multi-franquicia):**
     `http://localhost:3000/docs/tower-redesign/prototypes/t1/index.html?scene=konoha&avatar=goku_saiyan`
   - **Mástil Sunny (One Piece, Luffy):**
     `http://localhost:3000/docs/tower-redesign/prototypes/t1/index.html?scene=sunny&avatar=luffy_strawhat`
   - **Salto directo a cualquier estado cinematográfico:**
     Añadir `&state=full|zoom|dimmed|question|climb|round2|detail`
   - **Prueba de `prefers-reduced-motion`:**
     Añadir `&reduced=1` (o pulsar el botón `MOTION` en la barra inferior).

## Regenerar recursos pixel art y QA

```bash
node docs/tower-redesign/prototypes/t1/buildT1PixelAssets.mjs
```
Genera los 4 PNGs nativos en `konoha/assets/` y `sunny/assets/`, las coordenadas de anclaje (`anchors.json`) y el reporte de calidad (`qa_report.json`).
