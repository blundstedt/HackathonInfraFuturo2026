import { useState, type ReactNode } from "react";
import type { Cargo, Dato, Oferta } from "@/lib/comercial/contrato";

const moneda = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 2 });

export function pesos(valor: number | null | undefined) {
  return valor == null ? "Sin dato" : moneda.format(valor);
}

export function Campo({ nombre, children }: { nombre: string; children: ReactNode }) {
  return <label className="comercial-campo"><span>{nombre}</span>{children}</label>;
}

export function numero(form: FormData, nombre: string) {
  const valor = form.get(nombre);
  return typeof valor === "string" && valor.trim() !== "" ? Number(valor) : undefined;
}

export function texto(form: FormData, nombre: string) {
  return String(form.get(nombre) ?? "").trim();
}
export function informado(valor: number): Dato<number> {
  return { valor, certeza: "informado" };
}

export function OfertaCampos({ oferta, producto }: { oferta?: Oferta; producto?: string }) {
  const [cargos, setCargos] = useState<{ clave: number; cargo: Omit<Cargo, "valor"> & { valor?: number } }[]>(
    () => (oferta?.cargos ?? []).map((cargo, clave) => ({ cargo, clave })),
  );
  const [siguiente, setSiguiente] = useState(cargos.length);
  return <>
    <div className="comercial-campos">
      <Campo nombre="Comprador"><input name="comprador" defaultValue={oferta?.comprador} required maxLength={150} /></Campo>
      <Campo nombre="Producto (opcional)"><input name="producto" defaultValue={oferta ? oferta.producto : producto} maxLength={100} /></Campo>
      <Campo nombre="Precio por unidad ($)"><input name="precio" type="number" min="0" step="any" defaultValue={oferta?.precio?.valor} /></Campo>
      <Campo nombre="Unidad (por ejemplo, kg o caja)"><input name="unidad" defaultValue={oferta?.unidad} maxLength={30} /></Campo>
      <Campo nombre="Kilos por unidad (para cajas o mallas)"><input name="kgPorUnidad" type="number" min="0.001" step="any" defaultValue={oferta?.kgPorUnidad} /></Campo>
      <Campo nombre="Cantidad máxima (kg)"><input name="cantidadMaxKg" type="number" min="0.001" step="any" defaultValue={oferta?.cantidadMaxKg} /></Campo>
      <Campo nombre="Lugar de retiro"><select name="retiro" defaultValue={oferta?.retiro ?? ""}><option value="">Por definir</option><option value="predio">En el predio</option><option value="bodega">En bodega</option></select></Campo>
      <Campo nombre="Flete que pago yo ($)"><input name="flete" type="number" min="0" step="1" defaultValue={oferta?.flete?.valor} /></Campo>
      <Campo nombre="¿El comprador paga solo lo aceptado?"><select name="aceptado" defaultValue={oferta?.pagaSoloAceptado == null ? "" : String(oferta.pagaSoloAceptado)}><option value="">Por definir</option><option value="true">Sí</option><option value="false">No</option></select></Campo>
      <Campo nombre="Rechazo estimado (%)"><input name="rechazo" type="number" min="0" max="100" step="any" defaultValue={oferta?.rechazo == null ? undefined : oferta.rechazo.valor * 100} /></Campo>
      <Campo nombre="Plazo de pago en días"><input name="plazo" type="number" min="0" step="1" defaultValue={oferta?.plazoDias} /></Campo>
      <Campo nombre="Fecha de pago"><input name="fechaPago" type="date" defaultValue={oferta?.fechaPago?.slice(0, 10)} /></Campo>
      <Campo nombre="Fecha de retiro"><input name="fechaRetiro" type="date" defaultValue={oferta?.fechaRetiro?.slice(0, 10)} /></Campo>
      <Campo nombre="IVA"><select name="iva" defaultValue={oferta?.iva ?? ""}><option value="">Por definir</option><option value="incluido">Incluido</option><option value="excluido">Excluido</option><option value="desconocido">Desconocido</option></select></Campo>
      <Campo nombre="Notas"><textarea name="notas" defaultValue={oferta?.notas} maxLength={1000} /></Campo>
    </div>
    <fieldset>
      <legend>Cargos informados</legend>
      {cargos.map(({ clave, cargo }) => <div className="comercial-campos" key={clave}>
        <input type="hidden" name="cargoId" defaultValue={cargo.id} />
        <Campo nombre="Concepto"><input name="cargoConcepto" defaultValue={cargo.concepto} required maxLength={150} /></Campo>
        <Campo nombre="Tipo de cargo"><select name="cargoTipo" defaultValue={cargo.tipo}><option value="fijo">Monto fijo ($)</option><option value="por_kg">Por kilo ($)</option><option value="porcentaje">Porcentaje (%)</option></select></Campo>
        <Campo nombre="Monto o porcentaje"><input name="cargoValor" type="number" min="0" step="any" defaultValue={cargo.tipo === "porcentaje" && cargo.valor !== undefined ? cargo.valor * 100 : cargo.valor} required /></Campo>
        <Campo nombre="Base del cargo"><select name="cargoBase" defaultValue={cargo.base ?? ""}><option value="">Por definir</option><option value="aceptado">Kilos aceptados</option><option value="entregado">Kilos entregados</option><option value="bruto">Monto bruto</option></select></Campo>
        <Campo nombre="Incluido en liquidación"><select name="cargoIncluido" defaultValue={cargo.incluidoEnLiquidacion == null ? "" : String(cargo.incluidoEnLiquidacion)}><option value="">Por definir</option><option value="true">Sí</option><option value="false">No</option></select></Campo>
        <button type="button" onClick={() => setCargos(cargos.filter((elemento) => elemento.clave !== clave))}>Quitar cargo</button>
      </div>)}
      <button type="button" onClick={() => {
        setCargos([...cargos, { clave: siguiente, cargo: { id: crypto.randomUUID(), concepto: "", tipo: "fijo" } }]);
        setSiguiente(siguiente + 1);
      }}>Añadir cargo</button>
      <Campo nombre="¿Los cargos están aclarados?"><select name="cargosAclarados" defaultValue={oferta?.cargosAclarados == null ? "" : String(oferta.cargosAclarados)}><option value="">Por definir</option><option value="true">Sí</option><option value="false">No</option></select></Campo>
    </fieldset>
  </>;
}

function leerDato(form: FormData, nombre: string, original?: Dato<number>, factor = 1, certeza: Dato<number>["certeza"] = "informado") {
  const valor = numero(form, nombre);
  if (valor == null) return undefined;
  return original && valor === original.valor * factor ? original : { valor: valor / factor, certeza };
}

export function leerOferta(form: FormData, id: string, oferta?: Oferta): Oferta {
  const ids = form.getAll("cargoId");
  const tipos = form.getAll("cargoTipo");
  const valores = form.getAll("cargoValor");
  const bases = form.getAll("cargoBase");
  const incluidos = form.getAll("cargoIncluido");
  const aceptado = texto(form, "aceptado");
  const aclarados = texto(form, "cargosAclarados");
  const conceptos = form.getAll("cargoConcepto");
  return {
    id,
    comprador: texto(form, "comprador"),
    producto: texto(form, "producto") || undefined,
    precio: leerDato(form, "precio", oferta?.precio),
    unidad: texto(form, "unidad") || undefined,
    kgPorUnidad: numero(form, "kgPorUnidad"),
    cantidadMaxKg: numero(form, "cantidadMaxKg"),
    retiro: (texto(form, "retiro") || undefined) as Oferta["retiro"],
    flete: leerDato(form, "flete", oferta?.flete),
    pagaSoloAceptado: aceptado ? aceptado === "true" : undefined,
    rechazo: leerDato(form, "rechazo", oferta?.rechazo, 100, "estimado"),
    plazoDias: numero(form, "plazo"),
    fechaPago: texto(form, "fechaPago") || undefined,
    fechaRetiro: texto(form, "fechaRetiro") || undefined,
    iva: (texto(form, "iva") || undefined) as Oferta["iva"],
    notas: texto(form, "notas") || undefined,
    cargosAclarados: aclarados ? aclarados === "true" : undefined,
    cargos: conceptos.length || oferta?.cargos !== undefined ? conceptos.map((concepto, i) => {
      const tipo = tipos[i] as Cargo["tipo"];
      return {
        id: String(ids[i]),
        concepto: String(concepto).trim(),
        tipo,
        valor: Number(valores[i]) / (tipo === "porcentaje" ? 100 : 1),
        base: (bases[i] || undefined) as Cargo["base"],
        incluidoEnLiquidacion: incluidos[i] ? incluidos[i] === "true" : undefined,
      };
    }) : undefined,
  };
}
