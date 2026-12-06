"use client";

import { useEffect, useRef, useState } from "react";

type Respuesta =
  | { tipo: "texto"; texto: string; voz?: string }
  | { tipo: "botones"; texto: string; botones: string[]; voz?: string }
  | { tipo: "imagen"; url: string; pie: string }
  | { tipo: "aviso"; texto: string };

type Mensaje = { de: "yo"; texto?: string; imagenUrl?: string } | { de: "bot"; r: Respuesta };

const OFERTAS_EJEMPLO =
  "Tengo 9.000 kilos de cebolla. Don Pato me ofrece 5.400 la malla de 18 kilos y la retira en el campo. Valle Sur me paga 340 el kilo puesto en su bodega, pero el flete de 180 mil lo pago yo y solo me pagan los kilos que aceptan.";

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
  const fin = useRef<HTMLDivElement>(null);
  const archivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fin.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensajes, cargando]);

  async function enviar(datos: { texto?: string; boton?: string; imagen?: Blob }) {
    const local: Mensaje = { de: "yo", texto: datos.texto ?? datos.boton, imagenUrl: datos.imagen ? URL.createObjectURL(datos.imagen) : undefined };
    setMensajes((m) => [...m, local]);
    setCargando(true);
    const form = new FormData();
    form.set("telefono", "demo");
    if (datos.texto) form.set("texto", datos.texto);
    if (datos.boton) form.set("boton", datos.boton);
    if (datos.imagen) form.set("imagen", datos.imagen, "liquidacion.png");
    try {
      const res = await fetch("/api/chat", { method: "POST", body: form, signal: AbortSignal.timeout(70000) });
      const { respuestas } = (await res.json().catch(() => ({ respuestas: [{ tipo: "aviso", texto: `Error del servidor (${res.status})` }] }))) as { respuestas: Respuesta[] };
      setMensajes((m) => [...m, ...respuestas.map((r) => ({ de: "bot" as const, r }))]);
      if (voz) hablar(respuestas.map((r) => ("voz" in r ? r.voz : "")).filter(Boolean).join(" "));
    } catch (e) {
      setMensajes((m) => [...m, { de: "bot", r: { tipo: "aviso", texto: `Error de red: ${e}` } }]);
    } finally {
      setCargando(false);
    }
  }

  async function liquidacionEjemplo() {
    const blob = await (await fetch("/api/demo/liquidacion")).blob();
    enviar({ imagen: blob });
  }

  const ultimoConBotones = [...mensajes].reverse().find((m) => m.de === "bot" && m.r.tipo === "botones");

  return (
    <div className="min-h-screen bg-neutral-200 text-neutral-900 flex justify-center">
      <div className="w-full max-w-md flex flex-col h-screen bg-[#efeae2]">
        <header className="bg-[#075e54] text-white px-4 py-3 flex items-center justify-between">
          <div>
            <div className="font-semibold">Trato Justo</div>
            <div className="text-xs opacity-80">simulador de WhatsApp · don Luis</div>
          </div>
          <label className="text-xs flex items-center gap-1">
            <input type="checkbox" checked={voz} onChange={(e) => setVoz(e.target.checked)} /> voz
          </label>
        </header>

        <main className="flex-1 overflow-y-auto p-3 space-y-2">
          {mensajes.length === 0 && (
            <div className="text-center text-sm text-neutral-600 bg-white/70 rounded p-3">
              Prueba: 1) escribe &quot;hola&quot; y acepta · 2) &quot;Pegar ofertas de ejemplo&quot; y enviar · 3) responde &quot;4&quot; · 4) Sí · 5) &quot;Liquidación de ejemplo&quot; · 6) Sí · 7) No (el cobro no estaba acordado) · 8) Sí al reclamo · 9) &quot;¿cuánto me pagaron este mes?&quot;. Extras: &quot;mi acuerdo&quot;, &quot;repetir&quot;, &quot;el flete subió a 250 mil&quot;.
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
                      {"voz" in m.r && m.r.voz && <div className="text-xs text-emerald-700 mb-1">🔊 nota de voz (simulada: ElevenLabs pendiente)</div>}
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
          {cargando && <div className="text-xs text-neutral-500">escribiendo…</div>}
          <div ref={fin} />
        </main>

        <div className="flex gap-2 px-2 pt-2 text-xs">
          <button onClick={() => setTexto(OFERTAS_EJEMPLO)} className="bg-white rounded px-2 py-1">Pegar ofertas de ejemplo</button>
          <button onClick={liquidacionEjemplo} disabled={cargando} className="bg-white rounded px-2 py-1">Liquidación de ejemplo</button>
          <button onClick={() => { setMensajes([]); enviar({ texto: "reiniciar" }); }} className="bg-white rounded px-2 py-1">Reiniciar</button>
        </div>
        <form
          className="flex gap-2 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!texto.trim() || cargando) return;
            enviar({ texto });
            setTexto("");
          }}
        >
          <button type="button" onClick={() => archivo.current?.click()} className="bg-white rounded-full w-10 h-10" title="Enviar foto">📎</button>
          <input ref={archivo} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar({ imagen: f }); e.target.value = ""; }} />
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Mensaje" className="flex-1 rounded-full px-4 bg-white text-sm" />
          <button type="submit" disabled={cargando} className="bg-[#075e54] text-white rounded-full w-10 h-10">➤</button>
        </form>
      </div>
    </div>
  );
}
