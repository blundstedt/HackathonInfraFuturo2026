// ACORDAO COMERCIAL V2 — contrato congelado para los cuatro PR.
// Copiar idéntico a web/lib/comercial/contrato.ts. Sin dependencias ni efectos.
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type Dict = { [k: string]: Json };
export type Certeza = 'informado' | 'estimado' | 'confirmado' | 'documentado';
export type Dato<T> = { valor: T; certeza: Certeza; evidenciaId?: string };
export type Cargo = { id: string; concepto: string; tipo: 'fijo' | 'por_kg' | 'porcentaje'; valor: number; base?: 'aceptado' | 'entregado' | 'bruto'; incluidoEnLiquidacion?: boolean };
export type Oferta = { id: string; comprador: string; producto?: string; precio?: Dato<number>; unidad?: string; kgPorUnidad?: number; cantidadMaxKg?: number; retiro?: 'predio' | 'bodega'; flete?: Dato<number>; pagaSoloAceptado?: boolean; rechazo?: Dato<number>; cargos?: Cargo[]; cargosAclarados?: boolean; plazoDias?: number; fechaPago?: string; fechaRetiro?: string; iva?: 'incluido' | 'excluido' | 'desconocido'; notas?: string };
export type Acuerdo = { id: string; version: number; oferta: Oferta; cantidadKg?: Dato<number>; fecha: string; respaldo: 'agricultor' | 'compartido' | 'confirmacion_comprador'; evidenciaIds: string[] };
export type Entrega = { id: string; fecha: string; kg?: number; evidenciaIds: string[]; folio?: string };
export type Linea = { id: string; concepto: string; monto: number; cantidad?: number; unidad?: string; precio?: number };
export type Liquidacion = { id: string; acuerdoVersion?: number; entregaIds: string[]; fecha?: string; folio?: string; comprador?: string; kgRecibidos?: number; kgRechazados?: number; lineas: Linea[]; totalLiquidado?: number; confirmada: boolean; evidenciaIds: string[]; aclaraciones?: Record<string, 'acordado' | 'no_acordado' | 'desconocido'> };
export type Pago = { id: string; fecha: string; monto: number; estado: 'informado' | 'documentado' | 'confirmado'; evidenciaIds: string[]; liquidacionId?: string; referencia?: string; diferenciaId?: string };
export type Diferencia = { id: string; concepto: string; sentido: 'desfavorable' | 'favorable' | 'incierto' | 'neutro'; monto?: number; lineaIds: string[]; explicacion: string; estado: 'pendiente' | 'aclarada' | 'solicitud_preparada' | 'enviada_informada' | 'resuelta'; evidenciaIds: string[]; recuperado?: number; seguimiento?: { fecha: string; estado: Diferencia['estado']; nota?: string; pagoId?: string }[] };
export type Evidencia = { id: string; tipo: 'audio' | 'texto' | 'foto' | 'pdf' | 'otro'; creadoEn: string; mensajeId?: string; hash?: string; descripcion?: string }; // el servidor verifica propiedad y existencia del original; no URL privada en el contrato
export type Caso = { id: string; revision: number; creadoEn: string; actualizadoEn: string; producto?: string; cantidadKg?: Dato<number>; estado: 'borrador' | 'acordado' | 'entregado' | 'cerrado' | 'archivado'; ofertas: Oferta[]; acuerdos: Acuerdo[]; entregas: Entrega[]; liquidaciones: Liquidacion[]; pagos: Pago[]; diferencias: Diferencia[]; evidencias: Evidencia[]; recordatorio?: { fecha: string; activo: boolean }; notas?: string; legacyId?: string };
export type Actor = { canal: 'whatsapp' | 'panel' | 'simulador'; sujeto: string }; // sujeto canónico de agricultor, MISMO UUID en WhatsApp y panel; simulador namespace aislado. Emitido SOLO por servidor, nunca desde JSON del cliente
export type Confirmacion = { token: string }; // opaco, de un solo uso, vinculado a sujeto+acción+revision+payload, TTL
export type Cambio =
 | { tipo: 'editar_borrador'; producto?: string; cantidadKg?: Dato<number>; notas?: string }
 | { tipo: 'guardar_oferta'; oferta: Oferta }
 | { tipo: 'guardar_acuerdo'; acuerdo: Acuerdo }
 | { tipo: 'guardar_entrega'; entrega: Entrega }
 | { tipo: 'guardar_liquidacion'; liquidacion: Liquidacion }
 | { tipo: 'aclarar_cargo'; liquidacionId: string; lineaId: string; respuesta: 'acordado' | 'no_acordado' | 'desconocido' }
 | { tipo: 'guardar_pago'; pago: Pago }
 | { tipo: 'resolver_diferencia'; diferenciaId: string; estado: Diferencia['estado']; pagoId?: string; nota?: string }
 | { tipo: 'adjuntar_evidencia'; evidencia: Evidencia }
 | { tipo: 'recordatorio'; fecha: string; activo: boolean }
 | { tipo: 'archivar' };
export type Consulta = { tipo: 'listar' | 'detalle' | 'resumen' | 'pendientes' | 'compradores' | 'documentos'; casoId?: string; producto?: string; comprador?: string; desde?: string; hasta?: string; cursor?: string; limite?: number };
export type Analisis = { tipo: 'evaluar' | 'comparar' | 'simular' | 'precio_minimo' | 'conciliar' | 'saldo' | 'distribuir'; ofertaId?: string; liquidacionId?: string; escenario?: Dict };
export type ResultadoMotor = { estado: 'completo' | 'provisional' | 'faltan_datos'; datos: Dict; faltantes: string[]; advertencias: string[]; diferencias?: Diferencia[] };
export interface MotorComercial { ejecutar(caso: Caso, analisis: Analisis): ResultadoMotor }
export type Comando =
 | { tipo: 'consultar'; consulta: Consulta }
 | { tipo: 'analizar'; casoId: string; analisis: Analisis }
 | { tipo: 'crear'; idempotencia: string; producto?: string; cantidadKg?: Dato<number> }
 | { tipo: 'cambiar'; casoId: string; revision: number; idempotencia: string; cambio: Cambio; confirmacion?: Confirmacion }
 | { tipo: 'preparar_confirmacion'; casoId: string; revision: number; cambio: Cambio }
 | { tipo: 'confirmar'; token: string; idempotencia: string };
export type Resultado = { ok: true; caso?: Caso; casos?: Caso[]; datos?: Dict; motor?: ResultadoMotor; confirmacion?: { token: string; resumen: string; expiraEn: string }; cursor?: string } | { ok: false; codigo: 'invalid' | 'no_auth' | 'not_found' | 'conflict' | 'needs_confirmation' | 'unavailable' | 'rate_limited'; mensaje: string; reintentarEn?: number };
export interface ServicioComercial { ejecutar(actor: Actor, comando: Comando): Promise<Resultado> }

// Extensión 2.2. Los canales privados reciben un Actor autenticado por el servidor.
export type RespuestaComercial<T> = { ok: true; valor: T } | Extract<Resultado, { ok: false }>;
export type FiltrosTemporada = Pick<Consulta, 'desde' | 'hasta' | 'producto' | 'comprador' | 'cursor' | 'limite'>;
export type FilaTemporada = {
  caso: Caso;
  // CLP del período. Un abono respaldado también puede estar en el total informado.
  pagosInformados: number;
  pagosDocumentados: number;
};
export type PaginaTemporada = { filas: FilaTemporada[]; cursor?: string };
export type PlanGuardado = { id: string; creadoEn: string; cultivo: string; supuestos: Dict; resultadoMotor: Dict };
export type SolicitudPlan = { cultivo: string; supuestos: Dict; idempotencia: string; confirmarGuardado: true };
export type CampoCompartido = 'producto' | 'comprador' | 'cantidadKg' | 'precio' | 'fechaPago';
export type EmisionBilateral = { casoId: string; acuerdoId: string; version: number; campos: CampoCompartido[] };
export type DecisionComprador = { tipo: 'aceptar' } | { tipo: 'proponer'; propuesta: string };
export type RegistroBilateral = { version: number; fecha: string; decision: DecisionComprador };
export type VistaCompartida = {
  version: number; expiraEn: string; producto?: string; comprador?: string; cantidadKg?: number;
  precio?: { clp: number; unidad: string }; fechaPago?: string; respuesta?: RegistroBilateral;
};
export interface ServicioTemporada {
  consultarTemporada(actor: Actor, filtros: FiltrosTemporada): Promise<RespuestaComercial<PaginaTemporada>>;
  guardarPlan(actor: Actor, solicitud: SolicitudPlan): Promise<RespuestaComercial<PlanGuardado>>;
  leerPlan(actor: Actor, id: string): Promise<RespuestaComercial<PlanGuardado>>;
  emitirConfirmacion(actor: Actor, solicitud: EmisionBilateral): Promise<RespuestaComercial<{ token: string; expiraEn: string }>>;
  leerRespuesta(actor: Actor, casoId: string, acuerdoId: string, version: number): Promise<RespuestaComercial<RegistroBilateral | null>>;
}
// El comprador solo posee el token de la versión compartida. No recibe Actor ni Caso.
export interface ConfirmacionBilateralPublica {
  consultar(token: string): Promise<RespuestaComercial<VistaCompartida>>;
  responder(token: string, decision: DecisionComprador): Promise<RespuestaComercial<RegistroBilateral>>;
}
// HTTP: POST /api/comercial body Comando; respuesta Resultado; actor derivado de sesión server-side.
// Implementación de Daniel: web/lib/motor/comercial.ts export const motorComercial: MotorComercial.
// Implementación de Maxi: web/lib/db/comercial/servicio.ts export function crearServicioComercial(motor?: MotorComercial): ServicioComercial.
// Integración final (Aref): inyectar crearServicioComercial(motorComercial) en agente; Maxi conecta mismo motor al endpoint.

// Puerto persistente del canal: no contiene negocio comercial ni permite elegir otro titular.
export type MemoriaAgente = { revision: number; focoCasoId?: string; contexto: Dict; pendientes: { token: string; casoId: string; revisionCaso: number; resumen: string; expiraEn: string }[] };
export interface PuertoCanal {
  resolverWhatsApp(telefonoVerificado: string): Promise<Actor | null>; // solo después de consentimiento, identidad firmada
  leerMemoria(actor: Actor): Promise<MemoriaAgente>;
  guardarMemoria(actor: Actor, revisionEsperada: number, memoria: MemoriaAgente): Promise<'ok' | 'conflict'>;
  reservarTurno(actor: Actor, eventoId: string): Promise<{ estado: 'reservado'; lease: string } | { estado: 'duplicado' | 'ocupado' }>;
  finalizarTurno(actor: Actor, eventoId: string, lease: string, estado: 'procesado' | 'error'): Promise<void>;
}

