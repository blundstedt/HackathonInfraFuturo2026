import { useState } from "react";
import type { Caso, Liquidacion } from "@/lib/comercial/contrato";
import { Campo, numero, texto } from "./formularios";

export function CamposLiquidacion({ caso, liquidacion: liq }: { caso: Caso; liquidacion?: Liquidacion }) {
  const [lineas, setLineas] = useState(liq?.lineas ?? []);
  return <>
    <div className="comercial-campos">
      <Campo nombre="Fecha del documento"><input name="fecha" type="date" defaultValue={liq?.fecha} /></Campo>
      <Campo nombre="Folio"><input name="folio" defaultValue={liq?.folio} /></Campo>
      <Campo nombre="Comprador"><input name="comprador" defaultValue={liq?.comprador} /></Campo>
      <Campo nombre="Total liquidado ($)"><input name="total" type="number" min="0" step="1" defaultValue={liq?.totalLiquidado} /></Campo>
      <Campo nombre="Kilos recibidos"><input name="recibidos" type="number" min="0.001" step="any" defaultValue={liq?.kgRecibidos} /></Campo>
      <Campo nombre="Kilos rechazados"><input name="rechazados" type="number" min="0" step="any" defaultValue={liq?.kgRechazados} /></Campo>
      <Campo nombre="Versión del acuerdo"><select name="acuerdo" defaultValue={liq?.acuerdoVersion ?? ""}>
        <option value="">Sin asociar</option>
        {caso.acuerdos.map(a => <option key={a.id} value={a.version}>{a.version} · {a.oferta.comprador}</option>)}
      </select></Campo>
    </div>
    {caso.entregas.length > 0 && <fieldset><legend>Entregas incluidas</legend>
      {caso.entregas.map(e => <label key={e.id}><input type="checkbox" name="entrega" value={e.id}
        defaultChecked={liq?.entregaIds.includes(e.id)} /> {e.fecha} · {e.folio ?? "Entrega"} {e.kg != null && e.kg + " kg"}</label>)}
    </fieldset>}
    {caso.evidencias.length > 0 && <fieldset><legend>Respaldos del documento</legend>
      {caso.evidencias.map((e, i) => <label key={e.id}><input type="checkbox" name="evidencia" value={e.id}
        defaultChecked={liq?.evidenciaIds.includes(e.id)} /> {e.descripcion || e.tipo + " " + (i + 1)}</label>)}
    </fieldset>}
    <fieldset><legend>Detalle de la liquidación</legend>
      {lineas.map(linea => <div key={linea.id} className="comercial-campos">
        <input type="hidden" name="linea" value={linea.id} />
        <Campo nombre="Concepto"><input name={"concepto-" + linea.id} defaultValue={linea.concepto} required /></Campo>
        <Campo nombre="Monto con signo ($)"><input name={"monto-" + linea.id} type="number" step="1" defaultValue={linea.monto} required /></Campo>
        <Campo nombre="Cantidad"><input name={"cantidad-" + linea.id} type="number" min="0" step="any" defaultValue={linea.cantidad} /></Campo>
        <Campo nombre="Unidad"><input name={"unidad-" + linea.id} defaultValue={linea.unidad} /></Campo>
        <Campo nombre="Precio por unidad ($)"><input name={"precio-" + linea.id} type="number" step="any" defaultValue={linea.precio} /></Campo>
        <button type="button" onClick={() => setLineas(lineas.filter(l => l.id !== linea.id))}>Quitar línea</button>
      </div>)}
      <button type="button" onClick={() => setLineas([...lineas, { id: crypto.randomUUID(), concepto: "", monto: 0 }])}>Agregar línea</button>
    </fieldset>
    <Campo nombre="Estado de los datos"><select name="confirmada" defaultValue="false">
      <option value="false">Guardar para revisar</option><option value="true">Confirmé los campos y quiero revisar las diferencias</option>
    </select></Campo>
  </>;
}

export function leerLiquidacion(form: FormData, id: string, original?: Liquidacion): Liquidacion {
  const lineas = form.getAll("linea").map(String).map(clave => ({
    id: clave, concepto: texto(form, "concepto-" + clave), monto: Number(texto(form, "monto-" + clave)),
    cantidad: numero(form, "cantidad-" + clave), unidad: texto(form, "unidad-" + clave) || undefined, precio: numero(form, "precio-" + clave),
  }));
  return {
    id, acuerdoVersion: numero(form, "acuerdo"), fecha: texto(form, "fecha") || undefined, folio: texto(form, "folio") || undefined,
    comprador: texto(form, "comprador") || undefined, kgRecibidos: numero(form, "recibidos"), kgRechazados: numero(form, "rechazados"),
    totalLiquidado: numero(form, "total"), confirmada: texto(form, "confirmada") === "true",
    evidenciaIds: form.getAll("evidencia").map(String), entregaIds: form.getAll("entrega").map(String), lineas,
    aclaraciones: original?.aclaraciones && Object.fromEntries(Object.entries(original.aclaraciones).filter(([clave]) => lineas.some(l => l.id === clave))),
  };
}
