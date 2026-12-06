import { createServer } from "node:http";
import QRCode from "qrcode";
import { DisconnectReason } from "@whiskeysockets/baileys";

export function reconnect(status, failures) {
  if ([DisconnectReason.loggedOut, DisconnectReason.forbidden, DisconnectReason.badSession,
    DisconnectReason.multideviceMismatch, DisconnectReason.connectionReplaced].includes(status)) return null;
  return Math.min(60000, 1000 * 2 ** Math.min(failures, 6));
}

// El secreto de vinculación vive solo en memoria durante la vigencia del QR.
export async function pairingPage(port = 8765) {
  let code;
  let expires;
  const server = createServer(async (req, res) => {
    if (req.method !== "GET" || req.headers.host !== "127.0.0.1:" + server.address().port || req.url !== "/"
        || req.headers["sec-fetch-site"] === "cross-site") {
      res.writeHead(404).end(); return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; img-src data:; frame-ancestors 'none'; base-uri 'none'");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    let body = "<p>Esperando el código de WhatsApp…</p>";
    try {
      if (code && Date.now() < expires) {
        const image = await QRCode.toDataURL(code, { width: 360, margin: 4 });
        body = '<p>Escanea este código desde Dispositivos vinculados en el teléfono del equipo.</p><img alt="Código de vinculación" src="' + image + '">';
      }
      res.end('<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="4"><title>Vincular WhatsApp</title><h1>Vincular WhatsApp</h1>' + body + '</html>');
    } catch { res.writeHead(503).end(); }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  return { address: server.address(), show(qr) { code = qr; expires = Date.now() + 55000; }, close() { code = undefined; server.close(); } };
}
