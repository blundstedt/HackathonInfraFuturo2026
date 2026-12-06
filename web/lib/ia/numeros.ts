// Números cardinales dictados en español. Los valores fuera de la gramática
// se conservan tal como se oyeron para pedir una aclaración.

const bajos: Record<string, number> = {
  cero:0, un:1, uno:1, una:1, dos:2, tres:3, cuatro:4, cinco:5, seis:6, siete:7, ocho:8, nueve:9,
  diez:10, once:11, doce:12, trece:13, catorce:14, quince:15, dieciseis:16, diecisiete:17,
  dieciocho:18, diecinueve:19, veinte:20, veintiun:21, veintiuno:21, veintidos:22, veintitres:23,
  veinticuatro:24, veinticinco:25, veintiseis:26, veintisiete:27, veintiocho:28, veintinueve:29,
  treinta:30, cuarenta:40, cincuenta:50, sesenta:60, setenta:70, ochenta:80, noventa:90,
};
const cientos: Record<string, number> = {
  cien:100,ciento:100,doscientos:200,trescientos:300,cuatrocientos:400,quinientos:500,
  seiscientos:600,setecientos:700,ochocientos:800,novecientos:900,
};

function grupo(palabras: string[]) {
  let n = 0;
  if (Object.hasOwn(cientos, palabras[0])) n = cientos[palabras.shift()!];
  if (!palabras.length) return n;
  const primera = bajos[palabras.shift()!];
  if (primera === undefined) return NaN;
  if (!palabras.length) return n + primera;
  const [y, unidad] = palabras;
  return primera >= 30 && palabras.length === 2 && y === "y" && bajos[unidad] > 0 && bajos[unidad] < 10
    ? n + primera + bajos[unidad] : NaN;
}
function cardinal(texto: string) {
  const palabras = texto.split(/\s+/);
  let total = 0;
  for (const [escala, factor] of [[/^millones?$/, 1e6], [/^mil$/, 1000]] as const) {
    const indice = palabras.findIndex(p => escala.test(p) || (factor === 1e6 && p === "millon"));
    if (indice < 0) continue;
    const cantidad = indice === 0 ? 1 : grupo(palabras.splice(0, indice));
    palabras.shift();
    total += cantidad * factor;
  }
  return total + grupo(palabras);
}

const vocabulario = [...Object.keys(bajos), ...Object.keys(cientos), "mil", "millon", "millones"];
const palabra = "(?:" + vocabulario.sort((a,b) => b.length - a.length).join("|") + ")";
const patron = new RegExp("\\b" + palabra + "(?:\\s+(?:y\\s+)?" + palabra + ")*\\b", "g");

// Se recibe texto en minúsculas y sin tildes. El llamador conserva el original.
export function normalizarNumeros(texto: string) {
  return texto.replace(/\bpor ciento\b/g, "%").replace(patron, grupo => {
    const n = cardinal(grupo);
    return Number.isFinite(n) ? String(n) : grupo;
  }).replace(/(\d) coma (\d)/g, "$1,$2");
}
