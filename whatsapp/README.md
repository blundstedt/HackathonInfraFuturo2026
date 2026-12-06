# Puente de WhatsApp

El computador mantiene una conexión con WhatsApp y hace peticiones salientes al backend. Usa una cuenta dedicada de prueba y conversaciones consentidas del equipo. Baileys es una integración no oficial, la cuenta puede sufrir restricciones o desconexiones y la vinculación no resuelve una restricción de Meta Business. El simulador web permite ensayar por separado. [Proyecto Baileys](https://github.com/WhiskeySockets/Baileys) · [Migración v7](https://baileys.wiki/migration/v7)

## Vincular y probar

1. En un computador con Node 22.16 o superior, abre una terminal en `whatsapp/` y ejecuta `npm ci`. Se fija Baileys 7.1.0. El puente usa el módulo SQLite integrado en Node.
2. Ejecuta `npm run pair`, abre [la página local](http://127.0.0.1:8765/) en ese mismo computador y escanea el QR desde WhatsApp → Dispositivos vinculados → Vincular un dispositivo. La página se actualiza sola. Cuando WhatsApp confirma la vinculación, el proceso guarda la sesión y termina. El QR solo se presenta en esa página.
3. Copia `.env.example` a `.env`. En `BAILEYS_ALLOWED_SENDERS` escribe los JID personales consentidos, separados por comas. Para un teléfono se usa el número internacional sin `+` seguido de `@s.whatsapp.net`. Si solo se conoce un identificador LID auténtico, usa su valor completo terminado en `@lid`. Mantén una identidad por contacto. Un remitente desconocido se descarta antes de descargar medios.
4. Ejecuta `npm run eco`. Desde otro teléfono autorizado, envía un mensaje de texto y verifica la respuesta. Detén el proceso con Ctrl+C antes de iniciar la conversación comercial.
5. En `BAILEYS_BACKEND_URL` pon la URL completa de `/api/canal`. Para desarrollo sirve `http://127.0.0.1:3000/api/canal`. En Vercel usa el dominio HTTPS del preview. En `BAILEYS_BACKEND_TOKEN` usa el mismo valor aleatorio de al menos 32 caracteres que el backend recibe en su entorno privado. El puente lo envía en `Authorization: Bearer …`.
6. Ejecuta `npm start` y deja esta terminal encendida durante la demo. Tras detenerla con Ctrl+C, vuelve a iniciar desde la misma carpeta con `npm start`. La cuenta vinculada reaprovecha sus claves. Para verificarlo en el teléfono, envía un segundo texto tras el reinicio. `npm run dev` activa la vigilancia de cambios para desarrollo.

## Sesión y entrega

El directorio privado `.auth/` contiene claves de sesión, mapeos y la cola SQLite. Está excluido de Git desde el primer arranque. En Windows úsalo dentro del perfil privado del usuario. Puedes fijar `BAILEYS_AUTH_DIR` a una carpeta privada fuera del repositorio con almacenamiento persistente. El puente genera un ID estable por directorio. `BAILEYS_SESSION_ID` permite fijarlo en el primer inicio. Mantén ese directorio y su ID al reiniciar. El bloqueo de SQLite impide dos procesos sobre una misma sesión. La autenticación en archivos sirve para una instancia de prototipo.

Los eventos en vivo de chats admitidos se guardan antes del procesamiento. La cola conserva referencia de medio, respuesta pendiente, fase de texto o audio e IDs de entrega. Cada chat avanza en orden y otros chats pueden continuar durante un reintento. Las claves de entrada incluyen sesión, chat e ID de mensaje. Al reiniciar, la respuesta ya preparada se envía desde la cola. Tras la entrega se vacían el contenido y la respuesta y se conserva el recibo de deduplicación. Una caída tras transmitir a WhatsApp y antes de confirmar en SQLite puede duplicar una respuesta, incluso reusando el ID. Una caída antes de registrar un evento depende de que WhatsApp vuelva a entregarlo.

JPEG, PNG, WebP, PDF, OGG, MP3 y MP4 de audio admiten hasta 3 MiB. El backend recibe los bytes en base64. El puente valida MIME, firma de formato y tamaño real. Si el backend adjunta voz, se envía como audio MP3 junto al texto. La prueba de reproducción, las confirmaciones por voz y la captura de foto requieren un teléfono vinculado y las APIs correspondientes. El flujo usa confirmaciones habladas con la transcripción del backend. Las respuestas solo se envían al chat entrante autorizado.

Al perder la conexión, el proceso reintenta con espera progresiva. Para revocar, en el teléfono selecciona el dispositivo de la demo y pulsa **Cerrar sesión**. Si la sesión fue revocada, prepara un directorio privado nuevo, por ejemplo `.auth-nueva/`, cambia `BAILEYS_AUTH_DIR`, retira del entorno cualquier `BAILEYS_SESSION_ID` anterior y vuelve a ejecutar `npm run pair`. Conserva aparte la cola previa para revisar entregas pendientes antes de descartar sus datos.

## Pruebas locales

`npm test` ejecuta pruebas con JID y mensajes sintéticos, el transporte HTTP local, la persistencia de claves de Baileys, el filtrado de remitentes, las fases de cola, el reinicio, los límites de medios y la protección del QR. Para la demo real, ensaya primero el eco con un contacto del equipo y luego voz, foto y reinicio con el mismo directorio de sesión.
