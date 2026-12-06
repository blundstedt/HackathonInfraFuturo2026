# Contratos del canal y del panel

| Flujo | Entrada | Resultado que se prueba |
|---|---|---|
| Canal actual | WhatsApp con webhook Vonage firmado, teléfono titular y consentimiento | Un turno registrado una vez por identificador del proveedor. Audios y fotos compatibles se procesan y pueden quedar en el historial privado. Los montos provienen del motor. |
| Acceso actual | Mensaje de texto **Mi historial** | Enlace al remitente con ticket de un solo uso en el fragmento. Caduca en 15 minutos. El canje establece una sesión privada de 24 horas. |
| Panel actual | Sesión del titular | Expediente por `caso_id` con acuerdo y liquidación, conciliación y reclamo cuando existan. Un expediente ajeno responde 404. El PDF vuelve a verificar el permiso. |
| Comprobante actual | Enlace opaco para un trato | Acceso revocable al trato y a su PDF. Emitirlo desde el canal después de guardar el acuerdo. |
| Canal previsto | Frase equivalente o nota de voz «¿Dónde puedo ver mis ventas?» | Entregar al remitente el mismo acceso privado que el comando escrito, conservando el estado comercial. Validar encima del webhook real. |
| Panel previsto | Enlace canjeado y expediente con un cargo | **Mis ventas**, alerta textual, **Escuchar explicación**, **Ver comprobante**, **Corregir por WhatsApp** con el trato identificado. |
| Persona de confianza prevista | Permiso explícito del titular y teléfono de destino confirmado | Copia de alcance acordado al segundo celular. Verificar la entrega observando el segundo celular. El enlace de sesión personal se entrega al titular. |

Fuentes de integración: [expediente y permisos](../web/supabase/EXPEDIENTE.md) y [guion y validación](../DEMO.md).
