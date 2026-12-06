# Medios salientes de WhatsApp

En Vercel, Vonage recibe tarjetas PNG y notas Ogg/Opus mediante enlaces de Supabase Storage que vencen en cinco minutos. El servidor usa el bucket privado `medios`, creado por la migración `0003_canal.sql`, y sube los archivos a `salientes/tarjetas/` o `salientes/voz/` con la clave de servicio del proyecto. Antes de subir comprueba que el bucket sea privado.

Si falla una tarjeta, el agricultor recibe el texto del trato. La tarjeta del reclamo es complementaria al reclamo en texto. Si falla una nota de voz, el mensaje escrito sigue disponible.

En local, `MEDIA_STORAGE=1` activa el mismo flujo. Sin ese ajuste, Vonage usa respaldos de la instancia local. El respaldo de voz requiere un identificador aleatorio, vence al cabo de diez minutos y solo entrega los bytes preparados al enviar. En Vercel las rutas de respaldo para voz y tarjetas responden 404. Los enlaces anteriores que enviaba Vonage a esas rutas dejan de funcionar con este cambio.

Si un entorno usó antiguamente `acordao-media` como bucket público, sus archivos anteriores conservan la política del bucket hasta que el operador la cambie.
