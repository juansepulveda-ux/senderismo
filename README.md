# Climbing Camp

La app del campamento de escalada del Muro Mall Sport: el equipo registra la jornada desde el
teléfono, las familias la siguen en vivo y administración lo coordina todo.

| App            | Dirección     | Cómo se entra                                          |
| -------------- | ------------- | ------------------------------------------------------ |
| Administración | `/admin`      | Tu nombre y la clave `ADMIN_PASSWORD`                  |
| Equipo         | `/equipo`     | RUT y la misma clave de Monitores (Módulos)            |
| Familias       | `/s/<enlace>` | Enlace privado de la semana y el RUT del niño o adulto |

## Publicarla en Vercel

1. **Add New → Project** e importa este repositorio. No cambies nada de la configuración que propone.
2. En **Environment Variables** agrega una sola: `ADMIN_PASSWORD`, de 10 caracteres o más. Usa una que
   no ocupes en otra parte.
3. En **Storage**, conecta la misma base Redis de Módulos. Vercel agrega solo las variables que faltan.
   Revisa el plan de esa base en Upstash: el gratis (500.000 comandos al mes) se acaba en un par de días
   de ruta, y al acabarse deja de funcionar todo, también Módulos. Usa pago por uso o un plan fijo.
4. **Redeploy**, para que tome la base y la clave.
5. Entra a `/admin`.

Esta app guarda todo bajo `senderismo:v1`. De Módulos solo lee las claves de los monitores, para que
entren con la misma, y nunca escribe ahí. Las ramas de prueba usan `senderismo:pruebas`.

**Deja el repositorio privado.** No contiene claves ni datos de niños, pero sí las respuestas de la
evaluación de guías.

## Antes de la primera semana

1. **Ajustes:** revisa teléfonos, correo de resguardo, lugares y límite de viento.
2. **Equipo:** elige a los instructores desde SACRA (o agrégalos a mano con su RUT) y ponle una clave a cada uno. Entran en `/equipo` con su RUT y esa clave.
3. **Semanas:** crea la semana y asigna un jefe de salida y los asistentes de cada día.
4. **Niños:** tráelos de SACRA o pega la lista. Con **Enviar para firmar** cada
   familia recibe su enlace personal.
5. **Activa la semana** y comparte el enlace con las familias. Las semanas anteriores se conservan.

### Conectar SACRA

SACRA se lee a través del ERP, y solo se lee. Hace falta publicar en el ERP la rama
`claude/climbing-camp-participantes`. Después, en **Ajustes → SACRA**, pega la dirección del ERP y la
clave `MODULOS_ERP_KEY` que ya usa Módulos. Con eso también se eligen los instructores en
**Equipo → Elegir de SACRA** (tabla `team_members`, solo personas activas). Las clases tienen que ser de tipo CAMP y de la sucursal
Muro Mall Sport.

### Conectar las reservas de la página web

Trae a los niños, su apoderado y el documento que ya firmaron al reservar, para no pedirles otra firma.
Solo lee. En Vercel, **Settings → Environment Variables**, agrega:

- `SUPABASE_URL`: la dirección del proyecto, como `https://codigo.supabase.co`.
- `SUPABASE_SECRET_KEY`: una clave secreta creada solo para esto en Supabase, **Settings → API Keys**.
  Lee toda la base: no va en el repositorio ni en un chat. Si se filtra, se borra ahí mismo.

Después **Redeploy**, y en la plataforma: **Semanas → la semana → Niños → Reservas de la web**.

## Ensayar antes

En Administración → Ajustes → Modo práctica se elige una fecha y una hora, y la plataforma funciona como
si fuera ese día, con una copia de los datos. Nada de lo que se hace ahí es real, y al terminar se borra.

## Cómo funciona en terreno

- **Ubicación:** la comparte el teléfono del jefe de salida, cuando lo activa, y se corta al llegar.
  Un asistente puede tomar el relevo. Nunca se ubica a un niño. En el iPhone funciona con la app
  abierta y la pantalla encendida.
- **Sin señal:** la lista, el checklist, los conteos y la ruta quedan guardados en el teléfono y se
  envían solos cuando vuelve la señal, con la hora en que se tocó el botón.
- **Emergencias e incidentes:** llegan a administración, nunca al chat. A la familia se la llama.
- **Avisos en el iPhone:** solo llegan si la app está agregada a la pantalla de inicio.
- **Documentos firmados:** no se pueden cambiar. Corregir uno crea otro y conserva el anterior.
- **Correo de resguardo:** la app no manda correos. Una persona comparte los PDF y lo confirma.

## Qué falta resolver con el programa

Está en [docs/CONTENIDO.md](docs/CONTENIDO.md): vigencia 2027 de los planes, el Plan de Mantención que
falta, vías de evacuación del muro y algunos teléfonos. El texto de privacidad es una propuesta que
conviene revisar con apoyo legal.

## Para desarrollar

No tiene dependencias en producción. Necesita Node 20 o superior.

```bash
npm install
npm run dev -- --demo --momento=ruta
```

La demostración usa una base en memoria con personas inventadas y muestra en la consola los enlaces y
claves. Antes de subir un cambio, `npm run listo` compila los estilos, actualiza la versión sin
conexión y corre las pruebas.

- [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md): reglas, datos y acciones.
- [docs/COMPONENTES.md](docs/COMPONENTES.md): cómo se hace una pantalla.
- `docs/API-EQUIPO.md`, `docs/API-FAMILIA.md` y `docs/API-ADMIN.md`: lo que responde el servidor.
