# Pitch Acordao AI

Para ensayar, abrir el [PowerPoint editable](Acordao_AI.pptx) o el [PDF sin conexión](Acordao_AI.pdf) junto al [discurso cronometrado](PITCH.md). El operador del teléfono puede seguir el [guion de demo](DEMO_GUION.md) y enviar la [liquidación sintética](assets/liquidacion-simulada.png). Para preparar la ronda de mesa, usar las [preguntas del jurado](PREGUNTAS_JURADO.md).

## Actualizar la presentación

Los textos y esquemas se pueden editar directamente en PowerPoint. Guardar una copia antes de regenerar el PPTX: el generador escribe el archivo completo. Para que un cambio sobreviva a futuras regeneraciones, trasladarlo también a `generar-pptx.cjs` y, si afecta el relato, al [storyboard](STORYBOARD.md) y al [pitch](PITCH.md).

## Regenerar y revisar

1. Instalar las dependencias de esta carpeta: `npm install`. `package.json` fija `pptxgenjs` 4.0.1, `sharp` 0.35.5 y `jszip` 3.10.1. No requiere tocar las dependencias de `web/`.
2. (Opcional) regenerar la liquidación sintética desde el JSON: `npm run build:liquidacion`.
3. Regenerar el deck: `npm run build:pptx`. Escribe `Acordao_AI.pptx` junto al generador.
4. Exportar y validar: `powershell -File .\exportar-validar.ps1 -Pptx .\Acordao_AI.pptx -Pdf .\Acordao_AI.pdf`. Comprueba paquete OOXML, seis diapositivas, texto extraíble, placeholders comunes y páginas del PDF. Usa PowerPoint COM; si Windows bloquea COM dentro del sandbox, volver a ejecutar con la aprobación escalada. Requiere PowerPoint o LibreOffice y `pdfinfo` para contar páginas.
5. Crear primero la carpeta `revision` y renderizar para inspección visual: `pdftoppm -png -r 120 .\Acordao_AI.pdf .\revision\lamina`. Abrir las seis imágenes y revisar cortes, legibilidad, contraste, cifras y saltos de línea. Repetir exportación y render solo si cambia el PPTX.

`Acordao_AI.pptx` es la fuente editable actual; `generar-pptx.cjs`, `generar-liquidacion.cjs` y `assets/` permiten regenerarlo. `Acordao_AI.pdf` es la copia de presentación. `PITCH.md` tiene el guion de 3 minutos y el corte de 2; la duración oficial del pitch por equipo sigue sin confirmar. Las fuentes y pendientes están en `FUENTES.md` y `PENDIENTES.md`.
