import { z } from 'zod';

/**
 * Sprint 6 · Reportes de ventas (HU-28) y de pedidos (HU-29), y las «fotos» con
 * que ms-ventas y ms-pedidos le cuentan a ms-reportes cómo quedó cada venta y
 * cada pedido. Los nombres y las formas de los reportes son los del sistema
 * anterior: el frontend reutilizado los muestra sin cambios.
 */

/* ------------------------------------------------------------------ */
/* Las fotos (eventos VentaRegistrada y PedidoEstadoCambiado)           */
/* ------------------------------------------------------------------ */

const lineaFoto = z.object({
  idProducto: z.number().int(),
  nombre: z.string(),
  cantidad: z.number().int(),
  precioUnitario: z.number(),
  costoUnitario: z.number().nullable().optional().default(null),
});

export const esquemaFotoVenta = z.object({
  idVenta: z.number().int(),
  fecha: z.iso.datetime(),
  estado: z.enum(['Pendiente', 'Pagado', 'Anulado']),
  tipoVenta: z.string(),
  metodoPago: z.string(),
  total: z.number(),
  cliente: z.object({ id: z.number().int(), nombre: z.string() }).nullable().optional().default(null),
  vendedor: z.object({ id: z.number().int(), nombre: z.string() }),
  items: z.array(lineaFoto),
  actualizadoEn: z.iso.datetime(),
});

export const esquemaFotoPedido = z.object({
  idPedido: z.number().int(),
  idUsuario: z.number().int(),
  cliente: z.string(),
  fechaPedido: z.iso.datetime(),
  estado: z.string(),
  estadoPago: z.string(),
  motivo: z.string().nullable().optional().default(null),
  metodoPago: z.string(),
  total: z.number(),
  referenciaPago: z.string().nullable().optional().default(null),
  repartidor: z.object({ id: z.number().int(), nombre: z.string() }).nullable(),
  fechaEntrega: z.iso.datetime().nullable(),
  direccion: z.string().optional().default(''),
  items: z.array(lineaFoto),
  actualizadoEn: z.iso.datetime(),
});

export type FotoVenta = z.infer<typeof esquemaFotoVenta>;
export type FotoPedido = z.infer<typeof esquemaFotoPedido>;

/* ------------------------------------------------------------------ */
/* Filtros                                                             */
/* ------------------------------------------------------------------ */

const MAXIMO_DIAS = 366;
const rango = { desde: z.iso.date(), hasta: z.iso.date() } as const;
const rangoOrdenado = (f: { desde: string; hasta: string }) => new Date(f.desde) <= new Date(f.hasta);
const rangoAcotado = (f: { desde: string; hasta: string }) =>
  (new Date(f.hasta).getTime() - new Date(f.desde).getTime()) / 86_400_000 <= MAXIMO_DIAS;
const MENSAJE_ORDEN = { message: 'La fecha inicial no puede ser posterior a la final', path: ['desde'] };
const MENSAJE_TOPE = { message: `El rango no puede superar ${MAXIMO_DIAS} días`, path: ['hasta'] };
const id = z.coerce.number().int().positive().optional();

/** HU-28 · «Por fechas, producto y vendedor». */
export const esquemaReporteVentas = z
  .object({ ...rango, idProducto: id, idVendedor: id })
  .refine(rangoOrdenado, MENSAJE_ORDEN)
  .refine(rangoAcotado, MENSAJE_TOPE);

export const ESTADOS_PEDIDO = ['Pendiente de pago', 'Recibido', 'En preparacion', 'En camino', 'Entregado', 'Cancelado'] as const;

/** HU-29 · «Por fechas, estado y repartidor». */
export const esquemaReportePedidos = z
  .object({ ...rango, estado: z.enum(ESTADOS_PEDIDO).optional(), idRepartidor: id, idProducto: id })
  .refine(rangoOrdenado, MENSAJE_ORDEN)
  .refine(rangoAcotado, MENSAJE_TOPE);

/** Un tope: el reporte lleva un PDF y la cuota de envío es limitada. */
const TOPE_DESTINATARIOS = 5;

/**
 * Un correo `usuario@dominio`. El dominio puede ser de una sola palabra
 * (`gerencia@correotecnoweb`), como en el sistema anterior: el servidor de
 * correo del laboratorio recibe ese nombre corto como propio (HT-04).
 */
const correo = z
  .string()
  .regex(/^[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$/, 'indique correos válidos')
  .max(254, 'indique correos válidos');

/** «Enviable a varios correos»: separados por coma o en una lista. */
export const destinatariosDeReporte = z
  .union([z.string(), z.array(z.string())])
  .transform((valor) =>
    (Array.isArray(valor) ? valor : valor.split(','))
      .map((c) => c.trim())
      .filter(Boolean),
  )
  .pipe(
    z
      .array(correo)
      .min(1, 'indique al menos un destinatario')
      .max(TOPE_DESTINATARIOS, `No se puede enviar a más de ${TOPE_DESTINATARIOS} correos`),
  );

export const esquemaDestinatarios = z.looseObject({ para: destinatariosDeReporte });

export type FiltroVentas = z.infer<typeof esquemaReporteVentas>;
export type FiltroPedidos = z.infer<typeof esquemaReportePedidos>;

/* ------------------------------------------------------------------ */
/* Lo que devuelven                                                    */
/* ------------------------------------------------------------------ */

/**
 * Una conclusión del reporte en palabras simples y qué se puede hacer con ella
 * (services/analisis.ts). Es lo primero que se lee en la pantalla, en el PDF y en
 * el correo.
 */
export type TonoHallazgo = 'bien' | 'atencion' | 'mal' | 'dato';
export interface HallazgoDTO {
  tono: TonoHallazgo;
  titulo: string;
  detalle: string;
  /** Qué se puede hacer. Nulo si es solo información. */
  accion: string | null;
}

/**
 * El período con que se compara (utils/periodo.ts). Es nulo cuando no hay datos
 * de todo ese período: comparar con medio período engaña. `etiqueta` completa la
 * frase «en …»: «en octubre», «en los 7 días anteriores».
 */
export interface ComparacionDTO<R> {
  desde: string;
  hasta: string;
  etiqueta: string;
  resumen: R;
}

/** El promedio de cada día de la semana. Vacío en períodos de menos de dos semanas. */
export interface DiaSemanaDTO {
  dia: string;
  /** Cuántos de ese día hubo en el período, hasta hoy. */
  veces: number;
  total: number;
  cantidad: number;
}

export interface HoraDTO {
  /** De 0 a 23, en la hora de La Paz. */
  hora: number;
  cantidad: number;
  total: number;
}

/** Qué hacer con un producto según cuánto se vende y cuánto deja cada unidad. */
export type GrupoProducto = 'cuidar' | 'precio' | 'promocionar' | 'replantear';
export interface ProductoEnGrupoDTO {
  idProducto: number;
  nombre: string;
  unidades: number;
  ganancia: number;
  gananciaPorUnidad: number;
  grupo: GrupoProducto;
}

export interface GananciaDTO {
  /** Lo que costó lo vendido: cantidad por el costo al salir del almacén. */
  costo: number | null;
  /** Lo cobrado menos ese costo (ganancia bruta). */
  ganancia: number | null;
  /** La ganancia como porcentaje de lo cobrado. */
  margen: number | null;
  /** Unidades vendidas sin costo registrado: no entran en la ganancia. */
  unidadesSinCosto: number;
}

export interface LineaProductoReporteDTO extends GananciaDTO {
  idProducto: number;
  nombre: string;
  unidades: number;
  importe: number;
  /** Porcentaje del importe total. Es lo que responde «qué se vende». */
  participacion: number;
}

export interface ResumenReporteDTO extends GananciaDTO {
  cantidadVentas: number;
  unidades: number;
  total: number;
  ticketPromedio: number;
}

export interface ReporteVentasDTO {
  desde: string;
  hasta: string;
  producto: string | null;
  vendedor: string | null;
  generadoEn: string;
  resumen: ResumenReporteDTO;
  porProducto: LineaProductoReporteDTO[];
  porMetodoPago: { metodo: string; cantidadVentas: number; total: number }[];
  porVendedor: { idVendedor: number; vendedor: string; cantidadVentas: number; total: number }[];
  porDia: { dia: string; cantidadVentas: number; total: number }[];
  /** Cuántas se anularon en el período: no suman, pero se cuentan aparte. */
  anuladas: { cantidad: number; total: number };
  porHora: HoraDTO[];
  semana: DiaSemanaDTO[];
  /** Vacío si no hay datos suficientes para ordenar el menú. */
  grupos: ProductoEnGrupoDTO[];
  comparacion: (ComparacionDTO<ResumenReporteDTO> & { porDia: { dia: string; total: number }[] }) | null;
  hallazgos: HallazgoDTO[];
}

export interface CancelacionDTO {
  /** Como lo guarda ms-pedidos. Nulo en los pedidos viejos. */
  motivo: string | null;
  etiqueta: string;
  cantidad: number;
  /** Lo que no se cobró. */
  total: number;
}

export interface TiemposDeEntregaDTO {
  entregas: number;
  /** La mitad de los pedidos llega en estos minutos o menos. */
  mitad: number;
  /** 9 de cada 10 llegan en estos minutos o menos. */
  nueveDeDiez: number;
  tramos: { etiqueta: string; cantidad: number; porcentaje: number }[];
  /** Si se prometen esos minutos, con cuántos de cada 100 pedidos se cumple. */
  promesas: { minutos: number; cumple: number }[];
  /** El menor tiempo que se cumple con 90 de cada 100. Nulo si no hay ninguno razonable. */
  recomendada: number | null;
}

export interface LineaPedidoReporteDTO {
  id: number;
  fecha: string;
  estado: string;
  /** Por qué se canceló (nulo si no se canceló). */
  motivo: string | null;
  metodoPago: string;
  total: number;
  repartidor: string | null;
  /** Minutos entre el pedido y la entrega. Nulo si aún no se entregó. */
  minutosDeEntrega: number | null;
}

export type ResumenPedidosDTO = GananciaDTO & {
  cantidadPedidos: number;
  unidades: number;
  entregados: number;
  cancelados: number;
  /** Lo que suman los pedidos **no cancelados**: un cancelado no dejó dinero. */
  total: number;
  minutosPromedio: number | null;
};

export interface ReportePedidosDTO {
  desde: string;
  hasta: string;
  estado: string | null;
  repartidor: string | null;
  producto: string | null;
  generadoEn: string;
  resumen: ResumenPedidosDTO;
  porEstado: { estado: string; cantidad: number; total: number }[];
  porProducto: LineaProductoReporteDTO[];
  porRepartidor: {
    repartidor: string;
    /** Todos los que tuvo asignados, se hayan entregado o no. */
    asignados: number;
    /** Solo los que llegó a entregar. */
    entregas: number;
    minutosPromedio: number | null;
  }[];
  pedidos: LineaPedidoReporteDTO[];
  cancelaciones: CancelacionDTO[];
  /** Nulo con muy pocas entregas. */
  tiempos: TiemposDeEntregaDTO | null;
  porHora: HoraDTO[];
  semana: DiaSemanaDTO[];
  grupos: ProductoEnGrupoDTO[];
  comparacion: ComparacionDTO<ResumenPedidosDTO> | null;
  hallazgos: HallazgoDTO[];
}

/** El comprobante del pedido (el mismo tique del sistema anterior), para el correo. */
export interface ComprobantePedidoDTO {
  numero: string;
  fecha: string;
  pagadoEn: string | null;
  cliente: string;
  entrega: string;
  metodoPago: string;
  referenciaPago: string | null;
  detalle: { nombre: string; cantidad: number; precioUnitario: number; subtotal: number }[];
  cantidadItems: number;
  total: number;
  soporte: string;
}

/* ------------------------------------------------------------------ */
/* HU-30 (Sprint 7) · Producción e inventario                          */
/* ------------------------------------------------------------------ */

/** «Filtra por fechas e ítem». */
export const esquemaReporteProduccion = z
  .object({ ...rango, idProducto: id })
  .refine(rangoOrdenado, MENSAJE_ORDEN)
  .refine(rangoAcotado, MENSAJE_TOPE);

export const esquemaReporteInventario = z
  .object({ ...rango, idIngrediente: id, idProducto: id })
  .refine(rangoOrdenado, MENSAJE_ORDEN)
  .refine(rangoAcotado, MENSAJE_TOPE)
  .refine((f) => !(f.idIngrediente && f.idProducto), {
    message: 'Filtre por un insumo o por un producto, no por ambos a la vez',
    path: ['idProducto'],
  });

export type FiltroProduccion = z.infer<typeof esquemaReporteProduccion>;
export type FiltroInventario = z.infer<typeof esquemaReporteInventario>;

export interface LineaCorridaDTO {
  idOrden: number;
  fecha: string;
  producto: string;
  receta: string;
  /** Lo obtenido, no lo planificado: es lo que de verdad entró al almacén. */
  cantidad: number;
  /** Planificado menos obtenido. */
  merma: number;
  /** En microservicios no hay producción al instante en el mostrador: siempre falso. */
  instantanea: boolean;
  costo: number;
  costoUnitario: number;
}

export interface ResumenProduccionDTO {
  corridas: number;
  unidades: number;
  merma: number;
  costoTotal: number;
  costoUnitarioPromedio: number;
}

/** Lo que se perdió al preparar, con lo que costaron sus ingredientes. */
export interface PerdidasDeProduccionDTO {
  costo: number;
  porProducto: { producto: string; perdidas: number; planificadas: number; deCada100: number; costo: number }[];
}

/** Lo que cuesta preparar una unidad, antes y ahora. */
export interface CostoDeProductoDTO {
  producto: string;
  antes: number;
  ahora: number;
  /** En porcentaje. */
  cambio: number;
}

export interface ReporteProduccionDTO {
  desde: string;
  hasta: string;
  producto: string | null;
  generadoEn: string;
  resumen: ResumenProduccionDTO;
  porProducto: { producto: string; corridas: number; unidades: number; costo: number }[];
  insumosConsumidos: { insumo: string; unidad: string; cantidad: number; costo: number }[];
  corridas: LineaCorridaDTO[];
  perdidas: PerdidasDeProduccionDTO;
  /** Vacío si no hay período anterior con qué comparar. */
  costos: CostoDeProductoDTO[];
  comparacion: ComparacionDTO<ResumenProduccionDTO> | null;
  hallazgos: HallazgoDTO[];
}

export type TipoItemInventario = 'Insumo' | 'Producto';

export interface LineaMovimientoReporteDTO {
  fecha: string;
  tipo: 'Ingreso' | 'Egreso';
  motivo: string;
  tipoItem: TipoItemInventario;
  item: string;
  unidad: string;
  cantidad: number;
  costo: number | null;
  referencia: string | null;
}

export interface ItemReporteInventarioDTO {
  tipo: TipoItemInventario;
  item: string;
  unidad: string;
  entradas: number;
  salidas: number;
  /** Entradas menos salidas en el período (no es la existencia). */
  neto: number;
  /** Lo que hay hoy en todos los almacenes. */
  existencia: number;
}

export interface ResumenInventarioDTO {
  /** Cuántas líneas de entrada y de salida hubo (no es mercadería). */
  ingresos: number;
  egresos: number;
  /** Lo que se pagó: solo las compras. */
  gastado: number;
  /**
   * Lo que costó lo preparado en la cocina. No se suma a `gastado`: esos
   * ingredientes ya se pagaron al comprarlos.
   */
  producido: number;
  /** Lo que se tiró, estimado (PerdidasDeInventarioDTO). */
  perdido: number;
}

export interface ComprasDTO {
  total: number;
  porDia: { dia: string; total: number }[];
  porItem: { item: string; tipo: TipoItemInventario; unidad: string; cantidad: number; total: number; deCada100: number }[];
}

export interface PerdidasDeInventarioDTO {
  /** Estimado con el costo promedio de lo que entró en el período. */
  total: number;
  /** Cuántos ítems perdidos no tienen costo con qué estimar. */
  sinCosto: number;
  porItem: { item: string; tipo: TipoItemInventario; unidad: string; cantidad: number; costo: number | null }[];
}

export type EstadoReposicion = 'agotado' | 'urgente' | 'pronto' | 'bien' | 'sobra';

/** Para cuántos días alcanza lo que hay hoy de cada cosa que se compra. */
export interface ReposicionDTO {
  /** Con cuántos días se calculó el ritmo de uso, y hasta cuándo. */
  diasDeUso: number;
  hasta: string;
  items: {
    item: string;
    tipo: TipoItemInventario;
    unidad: string;
    existencia: number;
    usoPorDia: number;
    dias: number;
    estado: EstadoReposicion;
    /** Cuánto vale lo que hay, estimado. Nulo si no entró en el período. */
    valor: number | null;
  }[];
}

export interface ReporteInventarioDTO {
  desde: string;
  hasta: string;
  filtro: string | null;
  generadoEn: string;
  resumen: ResumenInventarioDTO;
  porItem: ItemReporteInventarioDTO[];
  /**
   * Con todos los ítems, solo los más recientes (MOVIMIENTOS_RECIENTES): seis
   * meses son 30.000 líneas. Con uno elegido, todos los suyos. Las cifras y las
   * conclusiones siempre salen de todos.
   */
  movimientos: LineaMovimientoReporteDTO[];
  totalMovimientos: number;
  compras: ComprasDTO;
  perdidas: PerdidasDeInventarioDTO;
  /** Nulo si el período todavía no empezó. */
  reposicion: ReposicionDTO | null;
  comparacion: ComparacionDTO<ResumenInventarioDTO> | null;
  hallazgos: HallazgoDTO[];
}
