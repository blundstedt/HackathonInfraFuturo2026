import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

function rutas() {
  const cwd = /* turbopackIgnore: true */ process.cwd();
  const web = existsSync(/* turbopackIgnore: true */ join(cwd, "lib/ia/local/voz.py")) ? cwd : join(cwd, "web");
  return {
    script: join(web, "lib/ia/local/voz.py"),
    python: join(web, ".venv/voz/Scripts/python.exe"),
    marca: join(web, ".venv/modelos-voz/instalado.txt")
  };
}

export function vozLocalDisponible(): boolean {
  if (process.platform !== "win32" || process.env.VERCEL || process.env.VOZ_LOCAL_DESACTIVADA === "1") return false;
  const {python, marca} = rutas();
  return existsSync(/* turbopackIgnore: true */ python) && existsSync(/* turbopackIgnore: true */ marca);
}

function ejecutar(args: string[], datos: Buffer): Promise<Buffer> {
  if (!vozLocalDisponible()) throw new Error("Instala los modelos de voz local en el computador del equipo.");
  const {python, script} = rutas();
  return new Promise((resolve, reject) => {
    const hijo = execFile(/* turbopackIgnore: true */ python, /* turbopackIgnore: true */ [script, ...args], {
      encoding: "buffer", timeout: 80000, maxBuffer: 3 * 1024 * 1024, windowsHide: true,
    }, (error, salida) => {
      if (error || salida.length === 0) reject(new Error("No se pudo procesar la voz en este computador."));
      else resolve(salida);
    });
    hijo.stdin?.on("error", () => { /* El callback de execFile informa un cierre prematuro. */ });
    hijo.stdin?.end(datos);
  });
}

export async function transcribirAudioLocal(audio: ArrayBuffer, mimeType: string): Promise<string> {
  if (!["audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav"].includes(mimeType) || !audio.byteLength || audio.byteLength > 3 * 1024 * 1024) {
    throw new Error("Formato o tamaño de audio no admitido.");
  }
  const texto = (await ejecutar(["stt", mimeType], Buffer.from(audio))).toString("utf8").trim();
  if (!texto || texto.length > 6000) throw new Error("No se distingue el mensaje de voz.");
  return texto;
}

export async function sintetizarVozLocal(texto: string): Promise<ArrayBuffer> {
  if (!texto.trim() || texto.length > 3000) throw new Error("Texto de voz fuera de los límites.");
  const datos = await ejecutar(["tts"], Buffer.from(texto, "utf8"));
  return Uint8Array.from(datos).buffer;
}
