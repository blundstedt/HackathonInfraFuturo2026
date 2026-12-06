import { createServer } from "node:http";
import { EXTRACCIONES, OFERTAS, caso, normalizar } from "../web/tests/conversacion/fixtures.mjs";

const puerto = 43875;
const textoOfertas = normalizar(OFERTAS);

// Sustituye la extracción externa en el ensayo V1 de la cebolla. El motor real calcula el resultado.
createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/v1/chat/completions") {
    res.writeHead(404).end();
    return;
  }

  try {
    const partes = [];
    let longitud = 0;
    for await (const parte of req) {
      longitud += parte.length;
      if (longitud > 6 * 1024 * 1024) {
        res.writeHead(413).end();
        return;
      }
      partes.push(parte);
    }
    const { messages } = JSON.parse(Buffer.concat(partes).toString("utf8"));
    const contenido = messages[0].content;
    const prompt = contenido[0].text ?? "";
    const mensaje = normalizar(prompt.split("\nMensaje:\n").at(-1));
    let datos;
    if (contenido[0].type === "image_url") {
      datos = { comprador: "Valle Sur", ...caso.liquidacionB };
    } else if (prompt.startsWith("Interpreta el mensaje")) {
      datos = mensaje === "4"
        ? { intencion: "dar_rechazo", rechazoPorcentaje: 4, confianza: 1 }
        : { intencion: "no_entendi", confianza: 0 };
    } else {
      datos = mensaje === textoOfertas ? EXTRACCIONES[textoOfertas] : { ofertas: [], faltantes: [] };
    }
    res.writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(datos) } }] }));
  } catch {
    res.writeHead(400).end();
  }
}).listen(puerto, "127.0.0.1", () => {
  console.log("Proveedor simulado de la cebolla disponible en 127.0.0.1:" + puerto);
});
