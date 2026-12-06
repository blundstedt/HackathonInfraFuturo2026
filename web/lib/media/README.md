# Medios en Supabase Storage

Con `MEDIA_STORAGE=1` el bot sube la tarjeta (PNG) y la nota de voz (Ogg/Opus) a Supabase antes de mandarlas por WhatsApp. Sin el flag, todo sigue como antes (`/api/tarjeta` y `/api/voz`).

## Bucket que hay que crear (una vez)

- Nombre: `acordao-media` (se puede cambiar con `MEDIA_BUCKET`).
- Público: sí, para que WhatsApp descargue sin clave.
- Límite por archivo: 1 MB. Tipos: `image/png`, `audio/ogg`.

En el SQL Editor de Supabase:

```sql
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('acordao-media', 'acordao-media', true, 1048576, array['image/png', 'audio/ogg'])
on conflict (id) do nothing;
```

No hace falta una política de escritura: el servidor sube con la service role key. La lectura pública la da `public = true`.

Archivos: `tarjetas/<hash>.png` y `voz/<hash>.ogg`.
