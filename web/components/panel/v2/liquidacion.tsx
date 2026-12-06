import { useState } from "react";
import type { Caso, Liquidacion } from "@/lib/comercial/contrato";
import { auditar } from "@/lib/motor/auditoria";
import { Campo, numero, texto } from "./formularios";

export function CamposLiquidacion({ caso, liquidacion: liq }: { caso: Caso; liquidacion?: Liquidacion }) {
  const [lineas, setLineas] = useState<(Omit<Liquidacion["lineas"][number], "monto"> & { monto?: number })[]>(liq?.lineas ?? []);
  const [versionElegida, setVersionElegida] = useState(liq?.acuerdoVersion);
  const version = caso.acuerdos.find(a => a.version === versionElegida)?.version
    ?? (caso.acuerdos.length === 1 ? caso.acuerdos[0].version : "");
  return <>
    <p>Puedes guardar un borrador y completarlo después. Para revisar la liquidación, indica el comprador, el total, los kilos recibidos y rechazados, las entregas y las líneas del documento.</p>
    <div className="comercial-campos">
      <Campo nombre="Fecha del documento"><input name="fecha" type="date" defaultValue={liq?.fecha} /></Campo>
      <Campo nombre="Folio"><input name="folio" defaultValue={liq?.folio} /></Campo>
      <Campo nombre="Comprador"><input name="comprador" defaultValue={liq?.comprador} /></Campo>
      <Campo nombre="Total liquidado ($)"><input name="total" type="number" min="0" step="1" defaultValue={liq?.totalLiquidado} /></Campo>
      <Campo nombre="Kilos recibidos"><input name="recibidos" type="number" min="0.001" step="any" defaultValue={liq?.kgRecibidos} /></Campo>
      <Campo nombre="Kilos rechazados"><input name="rechazados" type="number" min="0" step="any" defaultValue={liq?.kgRechazados} /></Campo>
      <Campo nombre="Versión del acuerdo"><select name="acuerdo" value={version}
        onChange={e => setVersionElegida(e.target.value ? Number(e.target.value) : undefined)}>
        {caso.acuerdos.length !== 1 && <option value="">{caso.acuerdos.length ? "Elige la versión liquidada" : "Todavía no hay un acuerdo"}</option>}
        {caso.acuerdos.map(a => <option key={a.id} value={a.version}>Versión {a.version} · {a.oferta.comprador} · {a.fecha.slice(0, 10)}</option>)}
      </select></Campo>
    </div>
    <fieldset><legend>Entregas que aparecen en la liquidación</legend>
      {caso.entregas.length === 0 ? <p>Guarda un borrador y registra las entregas en la venta para poder vincularlas.</p> :
        <p>Marca todas las entregas incluidas. Usa la fecha, el folio y los kilos para identificarlas.</p>}
      {caso.entregas.map(e => {
        const otra = caso.liquidaciones.find(l => l.id !== liq?.id && l.entregaIds.includes(e.id));
        return <label key={e.id}><input type="checkbox" name="entrega" value={e.id}
          defaultChecked={liq?.entregaIds.includes(e.id)} /> {e.fecha} · {e.folio ?? "Entrega"} · {e.kg == null ? "Kilos sin registrar" : e.kg.toLocaleString("es-CL") + " kg"}
          {otra && " · Figura en otra liquidación"}</label>;
      })}
    </fieldset>
    {caso.evidencias.length > 0 && <fieldset><legend>Respaldos del documento</legend>
      {caso.evidencias.map((e, i) => <label key={e.id}><input type="checkbox" name="evidencia" value={e.id}
        defaultChecked={liq?.evidenciaIds.includes(e.id)} /> {e.descripcion || e.tipo + " " + (i + 1)}</label>)}
    </fieldset>}
    <fieldset><legend>Detalle de la liquidación</legend>
      <p>Escribe los descuentos con signo negativo. Por ejemplo, para un descuento de $86.400 por embalaje, ingresa -86400.</p>
      {lineas.map(linea => <div key={linea.id} className="comercial-campos">
        <input type="hidden" name="linea" value={linea.id} />
        <Campo nombre="Concepto"><input name={"concepto-" + linea.id} defaultValue={linea.concepto} /></Campo>
        <Campo nombre="Monto con signo ($)"><input name={"monto-" + linea.id} type="number" step="1" defaultValue={linea.monto} /></Campo>
        <Campo nombre="Cantidad"><input name={"cantidad-" + linea.id} type="number" min="0" step="any" defaultValue={linea.cantidad} /></Campo>
        <Campo nombre="Unidad"><input name={"unidad-" + linea.id} defaultValue={linea.unidad} /></Campo>
        <Campo nombre="Precio por unidad ($)"><input name={"precio-" + linea.id} type="number" step="any" defaultValue={linea.precio} /></Campo>
        <button type="button" onClick={() => setLineas(lineas.filter(l => l.id !== linea.id))}>Quitar línea</button>
      </div>)}
      <button type="button" onClick={() => setLineas([...lineas, { id: crypto.randomUUID(), concepto: "" }])}>Agregar línea</button>
    </fieldset>
    <Campo nombre="Estado de los datos"><select name="confirmada" defaultValue="false">
      <option value="false">Guardar como borrador</option><option value="true">Confirmar y revisar la liquidación</option>
    </select></Campo>
  </>;
}

export function leerLiquidacion(form: FormData, id: string, original?: Liquidacion): Liquidacion | string {
  const lineas: Liquidacion["lineas"] = [];
  for (const clave of form.getAll("linea").map(String)) {
    const concepto = texto(form, "concepto-" + clave);
    const monto = numero(form, "monto-" + clave);
    const cantidad = numero(form, "cantidad-" + clave);
    const unidad = texto(form, "unidad-" + clave) || undefined;
    const precio = numero(form, "precio-" + clave);
    if (!concepto && monto == null && cantidad == null && !unidad && precio == null) continue;
    if (!concepto || monto == null) return "Completa el concepto y el monto de cada línea ingresada o quita esa línea para guardar el borrador.";
    lineas.push({ id: clave, concepto, monto, cantidad, unidad, precio });
  }
  return {
    id, acuerdoVersion: numero(form, "acuerdo"), fecha: texto(form, "fecha") || undefined, folio: texto(form, "folio") || undefined,
    comprador: texto(form, "comprador") || undefined, kgRecibidos: numero(form, "recibidos"), kgRechazados: numero(form, "rechazados"),
    totalLiquidado: numero(form, "total"), confirmada: texto(form, "confirmada") === "true",
    evidenciaIds: form.getAll("evidencia").map(String), entregaIds: form.getAll("entrega").map(String), lineas,
    aclaraciones: original?.aclaraciones && Object.fromEntries(Object.entries(original.aclaraciones).filter(([clave]) => lineas.some(l => l.id === clave))),
  };
}

export function revisarLiquidacion(caso: Caso, liquidacion: Liquidacion) {
  const liquidaciones = [...caso.liquidaciones.filter(l => l.id !== liquidacion.id), liquidacion];
  return auditar({ ...caso, liquidaciones }, { tipo: "conciliar", liquidacionId: liquidacion.id });
}
