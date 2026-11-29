# ANIME TOWER

Juego de trivia estratégica de anime en español con modos **Clásico**, **Infinito**, **Versus Local**, **Supervivencia** y **Salas Online en vivo** (WebSockets + validación y pisos avanzados con IA Gemini).

---

## Despliegue gratuito paso a paso (GitHub + Render)

No necesitas base de datos externa ni PostgreSQL: las salas online funcionan en memoria en el servidor Node.js y el despliegue completo cuesta **$0/mes** usando el plan gratuito de Render y tu clave gratuita de Gemini.

### Paso 1: Crear el repositorio en GitHub desde AI Studio

1. En la barra superior de Google AI Studio, haz clic en el ícono de **GitHub (Save to GitHub)**.
2. Inicia sesión con tu cuenta de GitHub y autoriza el acceso.
3. Crea un repositorio nuevo (por ejemplo `anime-tower`, público o privado) y guarda el proyecto.
4. *(Alternativa manual)* Si descargaste el proyecto en ZIP, descomprímelo y ejecuta en tu terminal:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: ANIME TOWER"
   git branch -M main
   git remote add origin https://github.com/TU-USUARIO/anime-tower.git
   git push -u origin main
   ```

> **Seguridad:** El archivo `.gitignore` bloquea cualquier `.env` para que nunca subas tu clave de API a GitHub.

---

### Paso 2: Obtener tu clave gratuita de Gemini

1. Entra a [Google AI Studio API Keys](https://aistudio.google.com/apikey).
2. Haz clic en **Create API key** y copia la clave generada.
3. Guárdala para pegarla únicamente en Render en el siguiente paso (nunca en el código ni en GitHub).

---

### Paso 3: Conectar GitHub con Render (Plan Gratuito · Región Virginia)

Este proyecto incluye el archivo `render.yaml`, por lo que Render configura todo automáticamente:

1. Crea una cuenta gratuita o inicia sesión en [Render](https://dashboard.render.com/) usando tu cuenta de GitHub.
2. Haz clic en **New +** → **Blueprint**.
3. Selecciona tu repositorio `anime-tower` de GitHub y pulsa **Connect**.
4. Render detectará automáticamente:
   - **Plan:** `Free` ($0/mes)
   - **Región:** `Virginia (US East)`
   - **Runtime:** `Node 22`
   - **Build Command:** `npm install --include=dev && npm run build`
   - **Start Command:** `npm run start`
   - **Health Check:** `/api/health`
5. En el campo de variable de entorno **`GEMINI_API_KEY`**, pega tu clave gratuita de Google AI Studio.
6. Pulsa **Apply** / **Deploy** y espera 2–3 minutos a que termine la primera compilación.

Al finalizar, Render te entregará tu enlace público permanente (por ejemplo `https://anime-tower.onrender.com`) listo para jugar y compartir salas online con amigos.

---

## Notas sobre el plan gratuito de Render

- **Reposo por inactividad:** Después de 15 minutos sin visitas, Render duerme el servidor para mantener el servicio gratis.
- **Despertar automático:** La primera persona que abra el juego tras el reposo puede esperar entre **20 y 50 segundos** mientras el servidor arranca. La pantalla de Salas Online precalienta el servidor automáticamente y muestra un aviso amigable mientras conecta.
- **Salas en memoria:** Las salas activas viven en memoria durante la partida; si el servidor se duerme tras 15 minutos sin actividad, las salas abandonadas se limpian solas.
- **Actualizaciones futuras:** Cada vez que guardes cambios nuevos desde AI Studio hacia tu repositorio de GitHub (o hagas `git push`), Render recompilará y actualizará tu enlace automáticamente (`autoDeploy: true`).
- **Sin clave de Gemini:** Si decides desplegar sin `GEMINI_API_KEY`, todos los modos siguen funcionando con el banco local ampliado y el validador local.

---

## Desarrollo local

```bash
npm install
cp .env.example .env
# Agrega tu GEMINI_API_KEY en .env (opcional)
npm run dev
```

Abre `http://localhost:3000`.
