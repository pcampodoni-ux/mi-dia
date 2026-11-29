# Mi día

App de rutinas, hábitos, trabajo y propósito de Patricio y Cynthia. Es una web app que se instala en el iPhone desde Safari, con **Compartir → Agregar a inicio**.

## Cómo está armada

| Parte | Dónde vive |
|---|---|
| La app (`index.html`, `style.css`, `app.js`, `sw.js`) | GitHub Pages |
| Calendario propio, checks y ajustes | Firebase Firestore (plan gratis) |
| Usuarios | Firebase Authentication, con email y contraseña |
| Notificaciones | GitHub Actions corre `scripts/push.mjs` cada 5 minutos |

## Puesta en marcha (una sola vez)

1. **Authentication → Usuarios → Agregar usuario**: crear las dos cuentas, cada una con su email y contraseña.
2. **Authentication → Configuración → Acciones del usuario**: destildar **"Habilitar creación (registro)"**, para que nadie más pueda crearse una cuenta.
3. **Firestore → Reglas**: pegar el contenido de `firestore.rules` y publicar.
4. **GitHub → Settings → Secrets and variables → Actions**: crear el secreto `FIREBASE_SA` con el contenido de la clave privada de la cuenta de servicio.
5. **GitHub → Settings → Pages**: Source "Deploy from a branch", rama `main`, carpeta `/ (root)`.
6. **GitHub → Actions → "Avisos de Mi día" → Run workflow**: la primera corrida crea las claves de las notificaciones.
7. En cada iPhone: abrir el link en Safari → Compartir → Agregar a inicio → abrir desde el ícono → entrar → **Ajustes → Activar notificaciones**.

## Datos en Firestore

- `events`: calendario. Campos: `owner` (patricio / cynthia / familia), `area` (rutina / habito / trabajo / proposito), `kind` (semanal / unico / anual), `days`, `date`, `md`, `start`, `end`.
- `dias/{fecha}_{persona}`: lo planeado y los checks de cada día, con la hora en que se hizo cada cosa.
- `users/{persona}`: ajustes de notificaciones.
- `subs`: iPhones suscriptos a los avisos.
- `members/{uid}`: qué cuenta es de cada persona.
- `secret`, `push_log`: solo los usa el proceso de avisos.
