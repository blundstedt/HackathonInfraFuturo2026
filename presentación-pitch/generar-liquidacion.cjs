const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

async function generateReceipt() {
  const demoPath = path.join(__dirname, '..', 'data', 'casos', 'caso_cebolla.json');
  const demo = JSON.parse(await fs.readFile(demoPath, 'utf8'));
  const receipt = demo.liquidacionB;
  const [onions, packaging] = receipt.lineas;
  const integer = new Intl.NumberFormat('es-CL', { useGrouping: 'always' });
  const amount = (value) => (value < 0 ? '−' : '') + '$' + integer.format(Math.abs(value));

  const page = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1380" viewBox="0 0 1080 1380">
  <rect width="1080" height="1380" fill="#dfd6c4"/>
  <rect x="61" y="48" width="958" height="1284" fill="#fcfaf4"/>
  <g font-family="Arial,sans-serif" fill="#192f27">
    <text x="120" y="140" font-size="28" font-weight="700" letter-spacing="3">CASO DE DEMOSTRACIÓN</text>
    <text x="120" y="236" font-size="65" font-weight="700">Liquidación de cebolla</text>
    <text x="120" y="285" font-size="29">Documento sintético</text>
    <path d="M120 333H960" stroke="#bea98a" stroke-width="2"/>
    <g font-size="32">
      <text x="120" y="396">Kilos recibidos</text>
      <text x="960" y="396" text-anchor="end">${integer.format(receipt.kgRecibidos)} kg</text>
      <text x="120" y="459">Kilos rechazados</text>
      <text x="960" y="459" text-anchor="end">${integer.format(receipt.kgRechazados)} kg</text>
    </g>
    <path d="M120 521H960" stroke="#bea98a" stroke-width="2"/>
    <g font-size="28" font-weight="700">
      <text x="120" y="580">Concepto</text>
      <text x="960" y="580" text-anchor="end">Monto</text>
    </g>
    <g font-size="31">
      <text x="120" y="655">${onions.concepto}</text>
      <text x="960" y="655" text-anchor="end">${amount(onions.monto)}</text>
      <text x="120" y="700" font-size="26">${integer.format(onions.cantidad)} kg × ${amount(onions.precioUnitario)} por kg</text>
      <text x="120" y="795">${packaging.concepto}</text>
      <text x="960" y="795" text-anchor="end">${amount(packaging.monto)}</text>
      <text x="120" y="840" font-size="26">${integer.format(packaging.cantidad)} kg × ${amount(packaging.precioUnitario)} por kg</text>
    </g>
    <path d="M120 914H960" stroke="#192f27" stroke-width="3"/>
    <g font-size="45" font-weight="700">
      <text x="120" y="1007">Total pagado</text>
      <text x="960" y="1007" text-anchor="end">${amount(receipt.totalPagado)}</text>
    </g>
    <text x="120" y="1085" font-size="28">Montos en pesos chilenos, sin IVA.</text>
    <text x="120" y="1135" font-size="28">El flete se paga aparte.</text>
  </g>
</svg>`;
  await sharp(Buffer.from(page)).png().toFile(path.join(__dirname, 'assets', 'liquidacion-simulada.png'));
}

generateReceipt().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
