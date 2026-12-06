const fs = require('node:fs/promises');
const path = require('node:path');
const PptxGenJS = require('pptxgenjs');
const sharp = require('sharp');
const JSZip = require(require.resolve('jszip', { paths: [require.resolve('pptxgenjs')] }));

const pptx = new PptxGenJS();
pptx.layout = 'LAYOUT_WIDE';
pptx.title = 'Acordao AI';
pptx.subject = 'Pitch en Hack Infra Futuro 2026';
pptx.author = 'Equipo Acordao AI';
pptx.company = 'Acordao AI';
pptx.theme = { headFontFace: 'Arial', bodyFontFace: 'Arial', lang: 'es-CL' };

const width = 13.333333;
const height = 7.5;
const palette = {
  dk1: '192F27', lt1: 'F6F2E8', dk2: '434C42', lt2: 'E9E1D0',
  accent1: 'A13A28', accent2: 'D9E8D5', accent3: 'A8BA9C',
  accent4: 'BEA98A', accent5: 'FCFAF4', accent6: '7D937D',
  hlink: '274B3B', folHlink: '7A3B31',
};
const { text1: ink, text2: muted, background1: paper, background2: sand,
  accent1: rust, accent2: mint, accent3: sage, accent4: kraft,
  accent5: white, accent6: moss } = pptx.SchemeColor;
const { rect, roundRect, ellipse, chevron, triangle } = pptx.ShapeType;

const x = 0.72;
const bodyTitle = { x, y: 0.54, w: 12, h: 0.73, fontSize: 39, bold: true };
const photos = path.join(__dirname, 'assets');

pptx.defineSlideMaster({
  title: 'Papel', background: { color: paper },
  objects: [{ placeholder: { options: { ...bodyTitle, name: 'title', type: 'title', color: ink, margin: 0 } } }],
});
pptx.defineSlideMaster({
  title: 'Tinta', background: { color: ink },
  objects: [{ placeholder: { options: { ...bodyTitle, name: 'title', type: 'title', color: paper, margin: 0 } } }],
});
pptx.defineSlideMaster({ title: 'Portada', background: { color: ink } });

function text(slide, value, x, y, w, h, fontSize, options = {}) {
  slide.addText(value, {
    x, y, w, h, fontSize, color: ink, margin: 0, valign: 'mid', isTextBox: true,
    objectName: value.replaceAll('\n', ' ').slice(0, 70), ...options,
  });
}

function shape(slide, type, x, y, w, h, color, name, border = null, options = {}) {
  slide.addShape(type, {
    x, y, w, h, objectName: name,
    fill: { color },
    line: border === null ? { color, transparency: 100 } : { color: border, width: 1.1 },
    ...options,
  });
}

function rule(slide, x, y, w, color, lineWidth = 1, options = {}) {
  slide.addShape(pptx.ShapeType.line, {
    x, y, w, h: 0, objectName: 'Línea', line: { color, width: lineWidth, ...options },
  });
}

function label(slide, value, x, y, w, options = {}) {
  text(slide, value, x, y, w, 0.26, 13, { bold: true, ...options });
}

function title(slide, value) {
  if (value.endsWith('.')) throw new Error('El título debe cerrar sin punto.');
  slide.addText(value, { placeholder: 'title', objectName: 'Title' });
}

async function photo(slide, file, altText, x, y, w, h, position = 'centre') {
  const data = await sharp(path.join(photos, file))
    .resize(Math.round(w * 150), Math.round(h * 150), { fit: 'cover', position })
    .jpeg({ quality: 91, mozjpeg: true }).toBuffer();
  slide.addImage({ data: 'image/jpeg;base64,' + data.toString('base64'), altText, x, y, w, h, objectName: altText });
}

function audio(slide, x, y, size, fill, icon) {
  shape(slide, ellipse, x, y, size, size, fill, 'Botón de reproducción ilustrado');
  shape(slide, triangle, x + size * 0.36, y + size * 0.34, size * 0.31, size * 0.32, icon,
    'Reproducir', null, { rotate: 90 });
}

function waveform(slide, x, y, color, step = 0.095) {
  const values = [0.10, 0.20, 0.32, 0.15, 0.26, 0.34, 0.19, 0.11, 0.26, 0.16, 0.10, 0.19];
  values.forEach((value, index) => {
    shape(slide, roundRect, x + step * index, y - value / 2, 0.036, value, color, 'Onda de audio', null, { radius: 0.02 });
  });
}

function arrow(slide, x, y, color) {
  shape(slide, chevron, x, y, 0.16, 0.28, color, 'Siguiente etapa');
}

async function addSlides() {
  pptx.addSection({ title: 'El problema y la cosecha' });
  const cover = pptx.addSlide({ masterName: 'Portada', sectionTitle: 'El problema y la cosecha' });
  await photo(cover, 'portada.jpg', 'Ilustración editorial de una mano, un comprobante y una malla de cebollas', 6.66, 0, 6.673333, height);
  label(cover, 'Acordao AI', x, 0.65, 4.7, { color: mint, charSpacing: 1.2 });
  text(cover, '¿Cuándo\nacordamos pagar\nembalaje?', x, 1.76, 5.73, 3.13, 45,
    { color: paper, bold: true, valign: 'top', breakLine: false, lineSpacingMultiple: 0.97 });
  label(cover, 'Don Luis · Caso ilustrativo, no es un testimonio real', x, 6.59, 5.8, { color: mint });
  cover.addNotes('0:00–0:20. Presentar el cobro por embalaje como parte de un caso simulado. La fotografía es una ilustración generada.');

  const journey = pptx.addSlide({ masterName: 'Papel', sectionTitle: 'El problema y la cosecha' });
  title(journey, 'Una cosecha, tres decisiones');
  await photo(journey, 'cultivo.jpg', 'Ilustración editorial de una plantación de cebollas en Chile central', 0, 3.91, width, 3.59, 'attention');
  shape(journey, roundRect, 0.72, 1.64, 3.52, 1.92, sand, 'Visión de siembra');
  shape(journey, roundRect, 4.44, 1.64, 8.17, 1.92, mint, 'Etapas del MVP');
  label(journey, 'Visión', 1.02, 1.91, 2.92, { color: muted });
  label(journey, 'MVP en construcción', 4.77, 1.91, 7.5, { color: muted });
  text(journey, '¿Qué siembro?', 1.02, 2.28, 2.92, 0.76, 24, { bold: true });
  text(journey, '¿A quién le vendo?', 4.77, 2.28, 3.1, 0.76, 24, { bold: true });
  arrow(journey, 8.13, 2.55, moss);
  text(journey, '¿Me pagaron\nlo acordado?', 8.66, 2.23, 3.55, 0.9, 24, { bold: true });
  journey.addNotes('0:20–0:45. Don Luis es un caso ilustrativo, no es un testimonio real. Presentar la siembra como visión y vender y cobrar como MVP en construcción.');

  pptx.addSection({ title: 'Demo ilustrada' });
  const compare = pptx.addSlide({ masterName: 'Tinta', sectionTitle: 'Demo ilustrada' });
  title(compare, '¿Qué oferta me conviene?');
  label(compare, 'Don Luis · Caso ilustrativo, no es un testimonio real · 9.000 kg', x, 1.36, 11.9, { color: mint });

  const offers = [
    { x: 0.72, name: 'A', rate: '$5.400 por malla de 18 kg.', detail: 'Retiran en el campo.' },
    { x: 6.78, name: 'B', rate: '$340 por kilo aceptado.', detail: 'Tú pagas $180.000 de flete.' },
  ];
  for (const offer of offers) {
    shape(compare, roundRect, offer.x, 2.02, 5.83, 2.47, paper, 'Audio de la oferta ' + offer.name);
    audio(compare, offer.x + 0.3, 2.35, 0.46, ink, paper);
    waveform(compare, offer.x + 0.9, 2.58, moss);
    label(compare, offer.name, offer.x + 4.93, 2.42, 0.48, { align: 'center' });
    text(compare, offer.rate, offer.x + 0.3, 3.02, 5.23, 0.46, 23, { bold: true });
    text(compare, offer.detail, offer.x + 0.3, 3.57, 5.23, 0.39, 18, { color: muted });
  }
  shape(compare, roundRect, 0.72, 5.04, 11.89, 1.33, mint, 'Respuesta del chat ilustrado');
  audio(compare, 1.03, 5.48, 0.44, ink, paper);
  text(compare, 'B conviene con menos de 5,88% de rechazo.', 1.7, 5.36, 10.35, 0.63, 28, { bold: true });
  compare.addNotes('0:45–1:20. Dos audios, un supuesto de rechazo del 4% y el acuerdo con B. El umbral del caso se redondea a 5,88%. Comparación sintética, sin IVA.');

  const reconcile = pptx.addSlide({ masterName: 'Papel', sectionTitle: 'Demo ilustrada' });
  title(reconcile, '¿Me pagaron lo acordado?');
  label(reconcile, 'Don Luis · Caso ilustrativo, no es un testimonio real', x, 1.36, 10);
  shape(reconcile, rect, 0.73, 1.91, 6.09, 4.87, sand, 'Fondo del documento de ejemplo');
  shape(reconcile, rect, 1.11, 2.21, 5.35, 4.28, white, 'Papel de liquidación de ejemplo');
  label(reconcile, 'Cebolla aceptada', 1.45, 2.55, 3.15, { color: muted });
  label(reconcile, '$2.937.600', 4.5, 2.55, 1.59, { color: muted, align: 'right' });
  rule(reconcile, 1.45, 3.11, 4.64, kraft);
  text(reconcile, 'Embalaje', 1.45, 3.54, 2.6, 0.7, 28, { bold: true });
  text(reconcile, '−$86.400', 3.9, 3.48, 2.19, 0.78, 33, { bold: true, color: rust, align: 'right' });
  rule(reconcile, 1.45, 4.44, 4.64, rust, 3);
  label(reconcile, 'Total pagado', 1.45, 5.17, 3.15, { color: muted });
  label(reconcile, '$2.851.200', 4.5, 5.17, 1.59, { color: muted, align: 'right' });
  shape(reconcile, roundRect, 7.16, 1.91, 5.45, 4.87, sand, 'Interfaz de chat dibujada');
  label(reconcile, 'Lectura confirmada · Chat ilustrado', 7.49, 2.22, 4.81, { color: muted });
  shape(reconcile, roundRect, 7.49, 2.76, 4.79, 0.76, white, 'Confirmación del cargo');
  text(reconcile, '¿Acordaste pagar embalaje?', 7.68, 2.89, 4.39, 0.45, 20, { bold: true });

  const buttons = [
    { text: 'Sí', x: 7.49, w: 1.04, fill: white, color: ink },
    { text: 'No', x: 8.68, w: 1.08, fill: ink, color: paper },
    { text: 'Repetir', x: 9.91, w: 1.46, fill: white, color: ink },
  ];
  for (const button of buttons) {
    shape(reconcile, roundRect, button.x, 3.7, button.w, 0.48, button.fill, 'Botón ' + button.text);
    text(reconcile, button.text, button.x, 3.74, button.w, 0.38, 14, { align: 'center', bold: true, color: button.color });
  }
  shape(reconcile, roundRect, 7.49, 4.50, 4.79, 1.87, mint, 'Resultado de la revisión');
  audio(reconcile, 7.68, 4.89, 0.43, ink, paper);
  text(reconcile, 'El embalaje quedó\nfuera del trato.', 8.30, 4.69, 3.71, 0.87, 20, { bold: true });
  text(reconcile, 'Con ese cobro, A dejaba más.', 8.30, 5.64, 3.71, 0.38, 14, { color: muted });
  reconcile.addNotes('1:20–2:07. Dar dos segundos para que el jurado lea la línea. El agricultor confirma la lectura y después responde que nunca pactó el embalaje. El cobro detectado en este ejemplo es de $86.400. Solo se registra una recuperación con devolución acreditada. El agricultor puede reenviar una solicitud de revisión. La liquidación y el chat son ilustraciones.');

  pptx.addSection({ title: 'Adopción y visión' });
  const roles = pptx.addSlide({ masterName: 'Papel', sectionTitle: 'Adopción y visión' });
  text(roles, 'El agricultor manda un audio.\nEl agricultor consulta su historial.', x, 0.51, 11.89, 1.46, 37,
    { bold: true, valign: 'top' });
  label(roles, 'WhatsApp · agricultor', 0.72, 2.09, 4.08, { color: muted });
  label(roles, 'Panel personal · agricultor', 4.88, 2.09, 7.73, { color: muted });
  shape(roles, roundRect, 0.72, 2.60, 3.67, 4.23, sand, 'Espacio del agricultor');
  shape(roles, roundRect, 1.33, 2.85, 2.45, 3.73, ink, 'Teléfono ilustrado');
  shape(roles, roundRect, 1.46, 3.00, 2.19, 3.43, paper, 'Pantalla del teléfono');
  shape(roles, roundRect, 1.66, 3.73, 1.76, 0.78, mint, 'Audio del agricultor');
  audio(roles, 1.78, 3.94, 0.35, ink, paper);
  waveform(roles, 2.23, 4.11, moss, 0.076);
  shape(roles, roundRect, 1.66, 4.72, 1.76, 0.96, sand, 'Documento del agricultor');
  rule(roles, 1.88, 5.05, 1.33, moss);
  rule(roles, 1.88, 5.31, 0.86, moss);
  arrow(roles, 4.57, 4.51, moss);

  shape(roles, roundRect, 4.88, 2.6, 7.73, 4.23, mint, 'Panel personal del agricultor');
  label(roles, 'Oferta → Acuerdo → Liquidación', 5.23, 3.0, 7.02, { color: ink, fontSize: 18 });
  ['Oferta', 'Acuerdo', 'Liquidación'].forEach((step, index) => {
    const position = 5.23 + index * 2.35;
    shape(roles, roundRect, position, 3.69, 2.11, 2.54, white, 'Documento: ' + step);
    shape(roles, rect, position + 0.21, 3.96, 0.45, 0.54, sand, 'Icono de documento');
    rule(roles, position + 0.3, 4.13, 0.25, moss);
    rule(roles, position + 0.3, 4.28, 0.18, moss);
    label(roles, step, position + 0.21, 4.79, 1.68, { fontSize: 16 });
    rule(roles, position + 0.21, 5.41, 1.44, kraft);
    rule(roles, position + 0.21, 5.73, 1.10, kraft);
  });
  roles.addNotes('2:07–2:33. El agricultor opera por WhatsApp. La IA extrae condiciones y cifras y el motor aplica reglas fijas. El titular consulta el expediente con su enlace privado de WhatsApp. Cooperativas y municipios como posibles pagadores, por validar.');

  const impact = pptx.addSlide({ masterName: 'Papel', sectionTitle: 'Adopción y visión' });
  title(impact, '¿Cuánto podríamos ayudar a detectar?');
  text(impact, 'Don Luis · Caso ilustrativo, no es un testimonio real', x, 1.30, 11.9, 0.29, 13, { bold: true });
  const scenarios = [
    ['Bajo · 1%', '$42,9 millones', '1 venta afectada/año'],
    ['Conservador · 5%', '$214,3 millones', '1 venta afectada/año'],
    ['Sensibilidad · 10%', '$857,1 millones', '2 ventas afectadas/año'],
  ];
  scenarios.forEach(([name, total, assumption], index) => {
    const left = x + 4.0 * index;
    shape(impact, roundRect, left, 1.83, 3.84, 1.40, index === 1 ? mint : sand, name);
    label(impact, name, left + 0.21, 2.00, 3.41);
    text(impact, total, left + 0.21, 2.30, 3.41, 0.45, 23, { bold: true });
    text(impact, assumption, left + 0.21, 2.86, 3.41, 0.21, 12);
  });
  text(impact, '46.106 unidades hortícolas, 44% bajo 5 ha [1]   ·   261.068 acreditados INDAP [2]   ·   19% vende en predio a intermediarios [3]', x, 3.45, 11.9, 0.36, 13);
  text(impact, 'Base del escenario: 261.068 × 19% × adopción × ventas afectadas × $86.400. Por venta: 2,94% de $2.937.600 [4].', x, 3.99, 11.9, 0.35, 14, { bold: true });
  text(impact, 'Elegir mejor al 4% de rechazo: +$57.600 para B. Con flete de $250.000: +$12.400 para A [4].', x, 4.48, 11.9, 0.32, 14);
  text(impact, 'En vivo: medir tiempo desde foto a hallazgo y contar audios, fotos y botones Sí/No.', x, 4.94, 11.9, 0.30, 13);
  text(impact, 'Estimación con supuestos; en el piloto se medirán casos confirmados y devoluciones efectivas.', x, 5.43, 11.9, 0.33, 15, { bold: true, color: rust });
  const sources = [
    ['[1] ODEPA, oct. 2025 · Censo 2021', 'https://bibliotecadigital.odepa.gob.cl/server/api/core/bitstreams/83673a6b-2709-4af8-a5a9-5c96a0118395/content#page=5'],
    ['[2] INDAP–IICA, estudio 2023 · p. 5', 'https://www.indap.gob.cl/sites/default/files/2024-12/EstudioDDA-INDAP2023.pdf#page=5'],
    ['[3] INDAP, informe 2017 · encuesta 2015–16 · cuadro 14-8', 'https://www.indap.gob.cl/sites/default/files/2023-12/linea-base-usuarios-indap-informe-final.pdf#page=243'],
    ['[4] Caso dorado y supuestos Acordao, dic. 2026', 'https://github.com/blundstedt/HackathonInfraFuturo2026/blob/main/data/casos/caso_cebolla.json'],
  ];
  sources.forEach(([caption, url], index) => {
    text(impact, caption, x, 6.02 + 0.25 * index, 11.9, 0.2, 10, { hyperlink: { url } });
  });
  impact.addNotes('2:15–2:45. Escenarios de cargos detectables. Los universos y años son distintos. Con una venta al año, el rango al 5–10% es $214,3–428,6 millones. Para los tiempos, leer únicamente cifras observadas. Fuentes y metodología en IMPACTO.md.');

  const close = pptx.addSlide({ masterName: 'Portada', sectionTitle: 'Adopción y visión' });
  await photo(close, 'surcos.jpg', 'Ilustración editorial de surcos preparados para la próxima siembra', 6.66, 0, 6.673333, height, 'east');
  label(close, 'Visión para la próxima temporada', x, 0.71, 5.67, { color: mint, charSpacing: 0.3 });
  text(close, '¿Qué se está\nsembrando en\nmi comuna?', x, 1.56, 5.67, 2.60, 47,
    { bold: true, color: paper, valign: 'top' });
  text(close, 'Buscamos una cooperativa para\nprobarlo con liquidaciones reales.', x, 4.56, 5.57, 0.87, 22, { color: paper });
  label(close, 'Acordao AI', x, 6.56, 2.3, { color: mint, charSpacing: 0.5 });
  label(close, 'acordao.vercel.app', 3.16, 6.56, 3.0, { color: paper });
  close.addNotes('2:45–3:00. Cerrar con la visión de una señal comunal basada en participación y la invitación a una cooperativa para medir correcciones de pagos con liquidaciones reales.');
}

async function save() {
  await addSlides();
  const destination = path.resolve(process.argv[2] || path.join(__dirname, 'Acordao_AI.pptx'));
  const zip = await JSZip.loadAsync(await pptx.write({ outputType: 'nodebuffer' }));
  const part = 'ppt/theme/theme1.xml';
  const xml = await zip.file(part).async('string');
  const scheme = Object.entries(palette).map(([slot, color]) =>
    '<a:' + slot + '><a:srgbClr val="' + color + '"/></a:' + slot + '>').join('');
  zip.file(part, xml.replace(/<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/,
    '<a:clrScheme name="Acordao AI">' + scheme + '</a:clrScheme>'));
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) delete zip.files[entry.name];
  }
  await fs.writeFile(destination, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  console.log(destination);
}

save().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
