"use client";

import { useEffect, useRef, useState } from "react";
import { datosDemo, productoDemoInicial, productosDemo, type ProductoDemo } from "@/components/datos-demo";
import type { Respuesta } from "@/lib/canal";

type Mensaje = { de: "yo"; texto?: string; imagenUrl?: string } | { de: "bot"; r: Respuesta };

type Envio = { texto: string } | { boton: string } | { imagen: Blob } | { ejemplo: ProductoDemo };
const MAX_FOTO = 4 * 1024 * 1024;

function hablar(texto?: string) {
  // MOCK de ElevenLabs: voz del navegador.
  if (!texto || typeof window === "undefined" || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = "es-CL";
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

export default function Simulador() {
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState("");
  const [cargando, setCargando] = useState(false);
  const [voz, setVoz] = useState(true);
  const [v2, setV2] = useState(false);
  const ultimoIntento = useRef<{ clave: string | Blob; id: string } | null>(null);
  const [producto, setProducto] = useState<ProductoDemo>(productoDemoInicial);
  const [aviso, setAviso] = useState("");
  const enviando = useRef(false);
  const solicitud = useRef<AbortController | null>(null);
  const fotos = useRef(new Set<string>());
  const fin = useRef<HTMLDivElement>(null);
  const archivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fin.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensajes, cargando, aviso]);
  useEffect(() => {
    const urls = fotos.current;
    return () => {
      solicitud.current?.abort();
      urls.forEach(url => URL.revokeObjectURL(url));
      urls.clear();
      window.speechSynthesis?.cancel();
    };
  }, []);

  async function enviar(datos: Envio) {
    if (enviando.current) return;
    enviando.current = true;
    const control = new AbortController();
    solicitud.current = control;
    setCargando(true);
    setAviso("");

    const mensaje = "texto" in datos ? datos.texto.trim() : "boton" in datos ? datos.boton : "";
    const reiniciar = "texto" in datos && /^reiniciar$/i.test(mensaje);
    const esFoto = "imagen" in datos || "ejemplo" in datos;
    let preparandoEjemplo = "ejemplo" in datos;
    if (mensaje && !reiniciar) setMensajes(m => [...m, { de: "yo", texto: mensaje }]);

    try {
      let imagen: Blob | undefined;
      if ("ejemplo" in datos) {
        const res = await fetch(`/api/demo/liquidacion?producto=${datos.ejemplo}`, { signal: AbortSignal.any([control.signal, AbortSignal.timeout(10000)]) });
        if (!res.ok || !res.headers.get("Content-Type")?.startsWith("image/")) throw new Error();
        imagen = await res.blob();
        if (!imagen.size) throw new Error();
        preparandoEjemplo = false;
      } else if ("imagen" in datos) {
        imagen = datos.imagen;
      }

      if (imagen && (!imagen.type.startsWith("image/") || !imagen.size)) {
        setAviso("Elige una foto válida para enviarla.");
        return;
      }
      if (imagen && imagen.size > MAX_FOTO) {
        setAviso("La foto es muy grande. Elige una que pese hasta 4 MB.");
        return;
      }

      const form = new FormData();
      const clave = "imagen" in datos ? datos.imagen : "ejemplo" in datos ? "ejemplo/" + datos.ejemplo
        : ("boton" in datos ? "boton/" : "texto/") + mensaje;
      if (ultimoIntento.current?.clave !== clave) ultimoIntento.current = { clave, id: crypto.randomUUID() };
      form.set("eventoId", ultimoIntento.current.id);
      if ("texto" in datos) form.set("texto", mensaje);
      if ("boton" in datos) form.set("boton", mensaje);
      if (imagen) form.set("imagen", imagen, imagen instanceof File ? imagen.name : "liquidacion.png");

      const res = await fetch("/api/chat", { method: "POST", body: form, signal: AbortSignal.any([control.signal, AbortSignal.timeout(70000)]) });
      if (res.status === 429) {
        setAviso("Llegaste al límite de mensajes del simulador. Espera unos minutos antes de volver a enviar.");
        return;
      }
      if (res.status === 413) {
        setAviso("La foto es muy grande. Elige una que pese hasta 4 MB.");
        return;
      }
      if (!res.ok) throw new Error();

      const resultado = (await res.json()) as { respuestas?: Respuesta[]; version?: string } | null;
      const respuestas = resultado?.respuestas;
      if (!Array.isArray(respuestas) || respuestas.length === 0 || respuestas.some(r => !r || typeof r !== "object")) throw new Error();
      if (reiniciar && !respuestas.some(r => r.tipo === "aviso" && r.texto === "Conversación reiniciada.")) throw new Error();

      ultimoIntento.current = null;
      setV2(resultado?.version === "v2");
      const recibidos = respuestas.map((r): Mensaje => ({ de: "bot", r }));
      if (reiniciar) {
        fotos.current.forEach(url => URL.revokeObjectURL(url));
        fotos.current.clear();
        window.speechSynthesis?.cancel();
        setTexto("");
        setMensajes(recibidos);
      } else {
        const imagenUrl = imagen && URL.createObjectURL(imagen);
        if (imagenUrl) fotos.current.add(imagenUrl);
        setMensajes(m => imagenUrl ? [...m, { de: "yo", imagenUrl }, ...recibidos] : [...m, ...recibidos]);
        if (voz) hablar(respuestas.map(r => ("voz" in r ? r.voz : "")).filter(Boolean).join(" "));
        if ("texto" in datos) setTexto(actual => actual.trim() === mensaje ? "" : actual);
      }
    } catch {
      setAviso(
        control.signal.aborted ? "Dejaste de esperar. Si el mensaje llegó, Acordao puede haberlo procesado."
          : preparandoEjemplo ? "No pudimos cargar la liquidación de ejemplo. Inténtalo de nuevo."
          : reiniciar ? "No pudimos reiniciar la conversación. Inténtalo de nuevo."
          : esFoto ? "No pudimos procesar la foto. Inténtalo de nuevo o envía otra."
          : "No pudimos obtener una respuesta. Inténtalo de nuevo.",
      );
    } finally {
      solicitud.current = null;
      enviando.current = false;
      setCargando(false);
    }
  }

  const ultimoConBotones = [...mensajes].reverse().find((m) => m.de === "bot" && m.r.tipo === "botones");

  return (
    <div className="min-h-screen bg-neutral-200 text-neutral-900 flex justify-center">
      <div className="w-full max-w-md flex flex-col h-dvh bg-[#efeae2]">
        <header className="bg-[#075e54] text-white px-4 py-3 flex items-center justify-between">
          <div>
            <div className="font-semibold">Acordao</div>
            <div className="text-xs opacity-80">{v2 ? "Simulador V2 local · sin envíos externos" : "Simulador de WhatsApp · chat de prueba"}</div>
          </div>
          <label className="text-xs flex items-center gap-1">
            <input type="checkbox" disabled={cargando} checked={voz} onChange={(e) => { setVoz(e.target.checked); if (!e.target.checked) window.speechSynthesis?.cancel(); }} /> Leer con voz del navegador
          </label>
        </header>

        <main aria-label="Conversación de ensayo" className="flex-1 overflow-y-auto p-3 space-y-2">
          {(mensajes.length === 0 || (mensajes.length === 1 && mensajes[0].de === "bot")) && (
            <div className="text-center text-sm text-neutral-600 bg-white/70 rounded p-3">
              Cuéntale a Acordao sobre una venta ficticia o hazle una pregunta. También puedes probar con las ofertas de ejemplo.
            </div>
          )}
          {mensajes.map((m, i) =>
            m.de === "yo" ? (
              <div key={i} className="flex justify-end">
                <div className="bg-[#d9fdd3] rounded-lg px-3 py-2 max-w-[80%] text-sm whitespace-pre-wrap shadow">
                  {m.imagenUrl && <img src={m.imagenUrl} alt="foto enviada" className="rounded mb-1" />}
                  {m.texto}
                </div>
              </div>
            ) : m.r.tipo === "aviso" ? (
              <div key={i} className="text-center">
                <span className="text-xs bg-amber-100 text-amber-900 rounded px-2 py-1 inline-block">{m.r.texto}</span>
              </div>
            ) : (
              <div key={i} className="flex justify-start">
                <div className="bg-white rounded-lg px-3 py-2 max-w-[85%] text-sm whitespace-pre-wrap shadow">
                  {m.r.tipo === "imagen" ? (
                    <>
                      <img src={m.r.url} alt={m.r.pie} className="rounded mb-1" />
                      <div className="text-xs text-neutral-600">{m.r.pie}</div>
                    </>
                  ) : (
                    <>
                      {"voz" in m.r && m.r.voz && <div className="text-sm text-emerald-700 mb-1">Lectura del navegador</div>}
                      {m.r.texto}
                      {m.r.tipo === "botones" && (
                        <div className="flex gap-2 mt-2">
                          {m.r.botones.map((b) => (
                            <button key={b} disabled={cargando || ultimoConBotones !== m} onClick={() => enviar({ boton: b })} className="flex-1 border border-emerald-600 text-emerald-700 rounded-full py-1 font-medium disabled:opacity-40">
                              {b}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            ),
          )}
          {aviso && <div role="alert" className="text-sm bg-amber-100 text-amber-950 rounded px-3 py-2">{aviso}</div>}
          {cargando && <div><span role="status">Esperando la respuesta… </span>
            <button type="button" className="min-h-11 underline" onClick={() => solicitud.current?.abort()}>Cancelar espera</button>
          </div>}
          <div ref={fin} />
        </main>

        <div className="flex flex-wrap gap-2 px-2 pt-2 text-xs">
          <label className="bg-white rounded px-2 py-1">
            Producto de ejemplo{" "}
            <select
              value={producto}
              disabled={cargando}
              onChange={e => {
                const siguiente = productosDemo.find(p => p === e.target.value);
                if (siguiente) setProducto(siguiente);
              }}
            >
              {productosDemo.map(p => <option key={p} value={p}>{datosDemo(p).nombre}</option>)}
            </select>
          </label>
          <button disabled={cargando} onClick={() => setTexto(datosDemo(producto).ofertas)} className="bg-white rounded px-2 py-1 disabled:opacity-40">Pegar ofertas de ejemplo</button>
          <button disabled={cargando} onClick={() => enviar({ ejemplo: producto })} className="bg-white rounded px-2 py-1 disabled:opacity-40">Liquidación de ejemplo</button>
          <button disabled={cargando} onClick={() => enviar({ texto: "reiniciar" })} className="bg-white rounded px-2 py-1 disabled:opacity-40">Reiniciar</button>
        </div>
        <form
          className="flex gap-2 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!texto.trim() || enviando.current) return;
            enviar({ texto });
          }}
        >
          <button type="button" disabled={cargando} onClick={() => archivo.current?.click()} className="bg-white rounded-full w-11 h-11" aria-label="Enviar foto" title="Enviar foto">📎</button>
          <input ref={archivo} type="file" accept="image/*" disabled={cargando} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar({ imagen: f }); e.target.value = ""; }} />
          <input aria-label="Mensaje" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Mensaje" className="flex-1 rounded-full px-4 bg-white text-sm" />
          <button type="submit" aria-label="Enviar mensaje" disabled={cargando} className="bg-[#075e54] text-white rounded-full w-10 h-10">➤</button>
        </form>
      </div>
    </div>
  );
}
