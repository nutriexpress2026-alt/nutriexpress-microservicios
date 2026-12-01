import { env } from '../config/env.js';
import type {
  FiltroInventario,
  FiltroProduccion,
  ItemReporteInventarioDTO,
  LineaCorridaDTO,
  LineaMovimientoReporteDTO,
  ReporteInventarioDTO,
  ReporteProduccionDTO,
  TipoItemInventario,
} from '../dtos/reporte.dto.js';
import { ErrorApp } from '../errors/error-app.js';
import { bolivianos, dosDecimales, formatearPorcentaje } from '../utils/dinero.js';
import { diaLocal, rangoDelPeriodo, type ConCorte } from '../utils/fechas.js';
import { comparable, diasDelRango } from '../utils/periodo.js';
import {
  compras,
  costosPorUnidad,
  hallazgosDeInventario,
  hallazgosDeProduccion,
  perdidasDeInventario,
  perdidasDeProduccion,
  reposicion,
} from './analisis.js';
import { fechaLegible, generarPdf, type DocumentoReporte } from './pdf.service.js';
import * as avisoService from './aviso.service.js';

/**
 * HU-30 · Reporte de producción y de movimientos de inventario.
 *
 * A diferencia de ventas y pedidos (Sprint 6), aquí ms-reportes no guarda una
 * copia: **compone** el reporte preguntando al momento por REST interno a
 * ms-catalogo (las órdenes finalizadas) y a ms-inventario (los movimientos y la
 * existencia de hoy). Los movimientos nacen por muchos caminos y el reporte se
 * consulta poco: preguntar es más simple que mantener una copia al día. Si uno
 * de los dos no responde, el reporte dice cuál (503) en vez de mostrar cifras a
 * medias (RNF-DIS-01).
 *
 * Los cálculos y el PDF son los del sistema anterior (RF-PRO-08, RF-INV-08).
 */

const redondearCantidad = (v: number) => Math.round(v * 1000) / 1000;
const formatearCantidad = (v: number) => v.toLocaleString('es-BO', { maximumFractionDigits: 3 });
const recortar = (texto: string, largo: number) => (texto.length > largo ? `${texto.slice(0, largo - 1)}…` : texto);

/**
 * Cuánto se espera a otro servicio. Seis meses de inventario son unas 30.000
 * líneas: en una computadora lenta tardaba más de los 10 segundos de antes. Queda
 * por debajo de los 60 en que corta el gateway. Si el servicio está apagado, el
 * error es inmediato igual.
 */
const ESPERA_MAXIMA = 45_000;

async function preguntar<T>(servicio: string, url: string): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { signal: AbortSignal.timeout(ESPERA_MAXIMA) });
  } catch {
    throw new ErrorApp(503, `El reporte necesita a ${servicio}, que no responde. Intente de nuevo en unos minutos.`);
  }
  if (!r.ok) throw new ErrorApp(503, `${servicio} no pudo dar los datos del reporte (respondió ${r.status}).`);
  return (await r.json()) as T;
}

const parametros = (f: { desde: string; hasta: string } & ConCorte, extra: Record<string, number | undefined>) => {
  const { desde, hasta } = rangoDelPeriodo(f);
  const p = new URLSearchParams({ desde: desde.toISOString(), hasta: hasta.toISOString() });
  for (const [k, v] of Object.entries(extra)) if (v) p.set(k, String(v));
  return p.toString();
};

/**
 * El mismo reporte del período anterior, o nulo si no hay con qué comparar.
 *
 * Aquí no hay una copia local que diga cuándo empezó el registro: se mira el
 * primer día con movimiento de ese período. Si llega tarde (más de tres días, o
 * del 15 % del período), el registro empezó a la mitad y compararlo engaña. Si
 * el servicio no responde, sale el reporte sin la comparación: es un agregado.
 */
async function comparar<F extends { desde: string; hasta: string }, R>(
  filtro: F,
  calcular: (f: F & ConCorte) => Promise<R>,
  primeraFecha: (r: R) => string | undefined,
): Promise<{ desde: string; hasta: string; etiqueta: string; reporte: R } | null> {
  const anterior = comparable(filtro);
  if (!anterior) return null;
  const { desde, hasta, etiqueta, corte } = anterior;
  try {
    const reporte = await calcular({ ...filtro, desde, hasta, corte });
    const primera = primeraFecha(reporte);
    if (!primera) return null;
    const tarde = diasDelRango(desde, diaLocal(new Date(primera))) - 1;
    return tarde > Math.max(3, diasDelRango(desde, hasta) * 0.15) ? null : { desde, hasta, etiqueta, reporte };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Producción                                                          */
/* ------------------------------------------------------------------ */

interface OrdenDeCatalogo {
  idOrden: number;
  fecha: string;
  producto: string;
  receta: string;
  cantidad: number;
  cantidadObtenida: number;
  costoTotal: number | null;
  insumos: { idInsumo: number; insumo: string; unidad: string; cantidad: number; costoUnitario: number }[];
}

type ProduccionDelPeriodo = Omit<ReporteProduccionDTO, 'costos' | 'comparacion' | 'hallazgos'>;

export async function produccion(filtro: FiltroProduccion): Promise<ReporteProduccionDTO> {
  const base = await calcularProduccion(filtro);
  const antes = await comparar(filtro, calcularProduccion, (r) => r.corridas.map((c) => c.fecha).sort()[0]);
  const reporte = {
    ...base,
    costos: antes ? costosPorUnidad(base.porProducto, antes.reporte.porProducto) : [],
    comparacion: antes && { desde: antes.desde, hasta: antes.hasta, etiqueta: antes.etiqueta, resumen: antes.reporte.resumen },
  };
  return { ...reporte, hallazgos: hallazgosDeProduccion(reporte) };
}

async function calcularProduccion(filtro: FiltroProduccion & ConCorte): Promise<ProduccionDelPeriodo> {
  const { producto, ordenes } = await preguntar<{ producto: string | null; ordenes: OrdenDeCatalogo[] }>(
    'ms-catalogo',
    `${env.catalogoUrl}/interno/ordenes/reporte?${parametros(filtro, { idProducto: filtro.idProducto })}`,
  );

  const porProducto = new Map<string, { corridas: number; unidades: number; costo: number }>();
  const insumos = new Map<number, { insumo: string; unidad: string; cantidad: number; costo: number }>();
  let unidades = 0;
  let merma = 0;
  let costoTotal = 0;

  const corridas: LineaCorridaDTO[] = ordenes.map((o) => {
    // Lo consumido quedó guardado al finalizar (HU-10): es el costo de entonces.
    const costoDeInsumos = dosDecimales(o.insumos.reduce((t, i) => t + i.cantidad * i.costoUnitario, 0));
    const costo = o.costoTotal ?? costoDeInsumos;
    for (const i of o.insumos) {
      const a = insumos.get(i.idInsumo) ?? { insumo: i.insumo, unidad: i.unidad, cantidad: 0, costo: 0 };
      a.cantidad = redondearCantidad(a.cantidad + i.cantidad);
      a.costo = dosDecimales(a.costo + i.cantidad * i.costoUnitario);
      insumos.set(i.idInsumo, a);
    }
    const perdida = Math.max(0, o.cantidad - o.cantidadObtenida);
    unidades += o.cantidadObtenida;
    merma += perdida;
    costoTotal = dosDecimales(costoTotal + costo);
    const p = porProducto.get(o.producto) ?? { corridas: 0, unidades: 0, costo: 0 };
    p.corridas += 1;
    p.unidades += o.cantidadObtenida;
    p.costo = dosDecimales(p.costo + costo);
    porProducto.set(o.producto, p);
    return {
      idOrden: o.idOrden,
      fecha: o.fecha,
      producto: o.producto,
      receta: o.receta,
      cantidad: o.cantidadObtenida,
      merma: perdida,
      instantanea: false,
      costo,
      costoUnitario: o.cantidadObtenida === 0 ? 0 : dosDecimales(costo / o.cantidadObtenida),
    };
  });

  return {
    desde: filtro.desde,
    hasta: filtro.hasta,
    producto: filtro.idProducto ? (producto ?? `producto ${filtro.idProducto}`) : null,
    generadoEn: new Date().toISOString(),
    resumen: {
      corridas: ordenes.length,
      unidades,
      merma,
      costoTotal,
      costoUnitarioPromedio: unidades === 0 ? 0 : dosDecimales(costoTotal / unidades),
    },
    porProducto: [...porProducto].map(([nombre, p]) => ({ producto: nombre, ...p })).sort((a, b) => b.unidades - a.unidades),
    insumosConsumidos: [...insumos.values()].sort((a, b) => b.costo - a.costo),
    corridas,
    perdidas: perdidasDeProduccion(corridas),
  };
}

export function documentoDeProduccion(r: ReporteProduccionDTO): DocumentoReporte {
  return {
    titulo: 'Reporte de producción',
    alcance: `${fechaLegible(r.desde)} al ${fechaLegible(r.hasta)} · ${r.producto ?? 'todos los productos'}`,
    generadoEn: r.generadoEn,
    cifras: [
      { etiqueta: 'Unidades preparadas', valor: r.resumen.unidades.toLocaleString('es-BO') },
      { etiqueta: 'Costó prepararlas', valor: bolivianos(r.resumen.costoTotal) },
      { etiqueta: 'Cada unidad costó', valor: bolivianos(r.resumen.costoUnitarioPromedio) },
      { etiqueta: 'Unidades perdidas', valor: r.resumen.merma.toLocaleString('es-BO') },
    ],
    hallazgos: r.hallazgos,
    secciones: [
      {
        titulo: '¿Qué se preparó?',
        ayuda: 'Tandas: cuántas veces se preparó. Cada unidad: lo que cuestan sus ingredientes.',
        columnas: [
          { titulo: 'Producto', proporcion: 0.38 },
          { titulo: 'Tandas', proporcion: 0.12, alinear: 'right' },
          { titulo: 'Unidades', proporcion: 0.14, alinear: 'right' },
          { titulo: 'Costó', proporcion: 0.18, alinear: 'right' },
          { titulo: 'Cada unidad', proporcion: 0.18, alinear: 'right' },
        ],
        filas: r.porProducto.map((p) => [
          p.producto,
          String(p.corridas),
          String(p.unidades),
          bolivianos(p.costo),
          p.unidades > 0 ? bolivianos(p.costo / p.unidades) : '—',
        ]),
        vacio: 'No se terminó ninguna orden en el período seleccionado.',
      },
      ...(r.costos.length && r.comparacion
        ? [
            {
              titulo: '¿Cuesta más preparar que antes?',
              ayuda: `Lo que cuesta cada unidad ahora y en ${r.comparacion.etiqueta}.`,
              columnas: [
                { titulo: 'Producto', proporcion: 0.46 },
                { titulo: 'Antes', proporcion: 0.18, alinear: 'right' as const },
                { titulo: 'Ahora', proporcion: 0.18, alinear: 'right' as const },
                { titulo: 'Cambio', proporcion: 0.18, alinear: 'right' as const },
              ],
              filas: r.costos.map((c) => [c.producto, bolivianos(c.antes), bolivianos(c.ahora), `${c.cambio > 0 ? '+' : ''}${formatearPorcentaje(c.cambio)}`]),
            },
          ]
        : []),
      ...(r.perdidas.porProducto.length
        ? [
            {
              titulo: '¿Qué se pierde al preparar?',
              ayuda: 'Unidades que se planearon y no salieron. Costó: los ingredientes que se usaron en ellas.',
              columnas: [
                { titulo: 'Producto', proporcion: 0.46 },
                { titulo: 'Se perdieron', proporcion: 0.18, alinear: 'right' as const },
                { titulo: 'De cada 100', proporcion: 0.18, alinear: 'right' as const },
                { titulo: 'Costó', proporcion: 0.18, alinear: 'right' as const },
              ],
              filas: r.perdidas.porProducto.map((p) => [p.producto, String(p.perdidas), formatearCantidad(p.deCada100), bolivianos(p.costo)]),
            },
          ]
        : []),
      {
        titulo: '¿En qué ingredientes se gasta?',
        columnas: [
          { titulo: 'Ingrediente', proporcion: 0.5 },
          { titulo: 'Se usó', proporcion: 0.25, alinear: 'right' },
          { titulo: 'Costó', proporcion: 0.25, alinear: 'right' },
        ],
        filas: r.insumosConsumidos.map((i) => [i.insumo, `${formatearCantidad(i.cantidad)} ${i.unidad}`, bolivianos(i.costo)]),
      },
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Movimientos de inventario                                           */
/* ------------------------------------------------------------------ */

interface MovimientosDeInventario {
  item: string | null;
  movimientos: (LineaMovimientoReporteDTO & { idItem: number })[];
  existencias: { tipoItem: TipoItemInventario; idItem: number; existencia: number }[];
}

type InventarioDelPeriodo = Omit<ReporteInventarioDTO, 'comparacion' | 'hallazgos'>;

/** Cuántos movimientos se mandan a la pantalla cuando se ven todos los ítems. */
const MOVIMIENTOS_RECIENTES = 1000;

/** Con un período más largo, la lista de movimientos es muy grande para pedirla dos veces. */
const DIAS_PARA_COMPARAR = 62;

export async function inventario(filtro: FiltroInventario): Promise<ReporteInventarioDTO> {
  const base = await calcularInventario(filtro);
  const antes =
    diasDelRango(filtro.desde, filtro.hasta) > DIAS_PARA_COMPARAR
      ? null
      : await comparar(filtro, calcularInventario, (r) => r.primera);
  const { primera: _primera, ...delPeriodo } = base;
  const reporte = {
    ...delPeriodo,
    comparacion: antes && { desde: antes.desde, hasta: antes.hasta, etiqueta: antes.etiqueta, resumen: antes.reporte.resumen },
  };
  return { ...reporte, hallazgos: hallazgosDeInventario(reporte) };
}

/** `primera`: la fecha del primer movimiento del período, para saber si se puede comparar. */
async function calcularInventario(filtro: FiltroInventario & ConCorte): Promise<InventarioDelPeriodo & { primera: string | undefined }> {
  const datos = await preguntar<MovimientosDeInventario>(
    'ms-inventario',
    `${env.inventarioUrl}/interno/movimientos/reporte?${parametros(filtro, { idIngrediente: filtro.idIngrediente, idProducto: filtro.idProducto })}`,
  );

  const porItem = new Map<string, ItemReporteInventarioDTO & { id: number }>();
  let producido = 0;
  for (const m of datos.movimientos) {
    const clave = `${m.tipoItem}:${m.idItem}`;
    const a = porItem.get(clave) ?? { tipo: m.tipoItem, id: m.idItem, item: m.item, unidad: m.unidad, entradas: 0, salidas: 0, neto: 0, existencia: 0 };
    if (m.tipo === 'Ingreso') {
      a.entradas = redondearCantidad(a.entradas + m.cantidad);
      if (m.motivo === 'Produccion') producido = dosDecimales(producido + (m.costo ?? 0));
    } else {
      a.salidas = redondearCantidad(a.salidas + m.cantidad);
    }
    porItem.set(clave, a);
  }
  const existencia = new Map(datos.existencias.map((e) => [`${e.tipoItem}:${e.idItem}`, e.existencia]));
  const comprado = compras(datos.movimientos);
  const perdidas = perdidasDeInventario(datos.movimientos);

  const etiqueta = filtro.idIngrediente
    ? `insumo ${datos.item ?? filtro.idIngrediente}`
    : filtro.idProducto
      ? `producto ${datos.item ?? filtro.idProducto}`
      : null;

  return {
    desde: filtro.desde,
    hasta: filtro.hasta,
    filtro: etiqueta,
    generadoEn: new Date().toISOString(),
    resumen: {
      ingresos: datos.movimientos.filter((m) => m.tipo === 'Ingreso').length,
      egresos: datos.movimientos.filter((m) => m.tipo === 'Egreso').length,
      gastado: comprado.total,
      producido,
      perdido: perdidas.total,
    },
    porItem: [...porItem.entries()]
      .map(([clave, { id: _id, ...i }]) => ({
        ...i,
        neto: redondearCantidad(i.entradas - i.salidas),
        existencia: existencia.get(clave) ?? 0,
      }))
      .sort((a, b) => a.tipo.localeCompare(b.tipo) || a.item.localeCompare(b.item)),
    movimientos: (etiqueta === null ? datos.movimientos.slice(-MOVIMIENTOS_RECIENTES) : datos.movimientos).map(({ idItem: _id, ...m }) => m),
    totalMovimientos: datos.movimientos.length,
    primera: datos.movimientos[0]?.fecha,
    compras: comprado,
    perdidas,
    reposicion: reposicion(filtro, datos.movimientos, existencia),
  };
}

const diaLegible = (iso: string) => {
  const f = new Date(iso);
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${dos(f.getDate())}/${dos(f.getMonth() + 1)}/${f.getFullYear()}`;
};

export function documentoDeInventario(r: ReporteInventarioDTO): DocumentoReporte {
  // Con un solo ítem, las cifras dicen cuánto entró y salió; con todos, solo cuentan
  // movimientos: no se suman kilos con litros ni con unidades.
  const unico = r.filtro !== null && r.porItem.length === 1 ? r.porItem[0] : null;
  const porComprar = (r.reposicion?.items ?? []).filter((i) => i.estado === 'agotado' || i.estado === 'urgente' || i.estado === 'pronto');
  return {
    titulo: 'Reporte de inventario',
    alcance: `${fechaLegible(r.desde)} al ${fechaLegible(r.hasta)} · ${r.filtro ?? 'todos los insumos y productos'}`,
    generadoEn: r.generadoEn,
    cifras: unico
      ? [
          { etiqueta: 'Entró', valor: `${formatearCantidad(unico.entradas)} ${unico.unidad}` },
          { etiqueta: 'Salió', valor: `${formatearCantidad(unico.salidas)} ${unico.unidad}` },
          { etiqueta: 'Hay hoy', valor: `${formatearCantidad(unico.existencia)} ${unico.unidad}` },
          // Lo que se prepara en la cocina no se compra: se dice lo que costó prepararlo.
          r.resumen.gastado === 0 && r.resumen.producido > 0
            ? { etiqueta: 'Costó prepararlo', valor: bolivianos(r.resumen.producido) }
            : { etiqueta: 'Gastado en compras', valor: bolivianos(r.resumen.gastado) },
        ]
      : [
          { etiqueta: 'Gastado en compras', valor: bolivianos(r.resumen.gastado) },
          { etiqueta: 'Se perdió (estimado)', valor: bolivianos(r.resumen.perdido) },
        ],
    hallazgos: r.hallazgos,
    notas: [
      'Gastado en compras no incluye lo preparado en la cocina: sus ingredientes ya se contaron al comprarlos.',
      'Lo perdido es lo que se sacó como merma (vencido, dañado o que no se vendió), con el costo promedio de lo que entró en el período.',
    ],
    secciones: [
      ...(porComprar.length
        ? [
            {
              titulo: '¿Qué hay que comprar pronto?',
              ayuda: `Para cuántos días alcanza lo que hay hoy, al ritmo de los ${r.reposicion!.diasDeUso} días hasta el ${fechaLegible(r.reposicion!.hasta)}.`,
              columnas: [
                { titulo: 'Insumo o producto', proporcion: 0.34 },
                { titulo: 'Hay hoy', proporcion: 0.18, alinear: 'right' as const },
                { titulo: 'Se usa por día', proporcion: 0.2, alinear: 'right' as const },
                { titulo: 'Alcanza para', proporcion: 0.28, alinear: 'right' as const },
              ],
              filas: porComprar.map((i) => [
                recortar(i.item, 34),
                `${formatearCantidad(i.existencia)} ${i.unidad}`,
                `${formatearCantidad(i.usoPorDia)} ${i.unidad}`,
                i.estado === 'agotado' ? 'se acabó' : `${formatearCantidad(i.dias)} día(s)${i.estado === 'urgente' ? ' - comprar ya' : ''}`,
              ]),
            },
          ]
        : []),
      ...(!unico && r.compras.porItem.length
        ? [
            {
              titulo: '¿En qué se fue el dinero de las compras?',
              columnas: [
                { titulo: 'Insumo o producto', proporcion: 0.4 },
                { titulo: 'Se compró', proporcion: 0.2, alinear: 'right' as const },
                { titulo: 'Se pagó', proporcion: 0.2, alinear: 'right' as const },
                { titulo: 'De cada Bs 100', proporcion: 0.2, alinear: 'right' as const },
              ],
              filas: r.compras.porItem.slice(0, FILAS_EN_PDF).map((i) => [
                recortar(i.item, 38),
                `${formatearCantidad(i.cantidad)} ${i.unidad}`,
                bolivianos(i.total),
                formatearCantidad(i.deCada100),
              ]),
            },
          ]
        : []),
      ...(!unico && r.perdidas.porItem.length
        ? [
            {
              titulo: '¿Qué se perdió?',
              columnas: [
                { titulo: 'Insumo o producto', proporcion: 0.5 },
                { titulo: 'Cantidad', proporcion: 0.25, alinear: 'right' as const },
                { titulo: 'Costaba (estimado)', proporcion: 0.25, alinear: 'right' as const },
              ],
              filas: r.perdidas.porItem.slice(0, FILAS_EN_PDF).map((i) => [
                recortar(i.item, 46),
                `${formatearCantidad(i.cantidad)} ${i.unidad}`,
                i.costo === null ? 'sin datos' : bolivianos(i.costo),
              ]),
            },
          ]
        : []),
      {
        titulo: '¿Cuánto entró, salió y queda?',
        ayuda: 'Las salidas incluyen lo usado en la cocina, lo vendido y lo que se perdió.',
        columnas: [
          { titulo: 'Insumo o producto', proporcion: 0.4 },
          { titulo: 'Entró', proporcion: 0.2, alinear: 'right' },
          { titulo: 'Salió', proporcion: 0.2, alinear: 'right' },
          { titulo: 'Hay hoy', proporcion: 0.2, alinear: 'right' },
        ],
        filas: r.porItem.map((i) => [
          recortar(i.item, 38),
          `${formatearCantidad(i.entradas)} ${i.unidad}`,
          `${formatearCantidad(i.salidas)} ${i.unidad}`,
          `${formatearCantidad(i.existencia)} ${i.unidad}`,
        ]),
        vacio: 'No hubo movimientos en el período seleccionado.',
      },
      // Un mes entero son miles de líneas (más de cien páginas): nadie las lee
      // impresas. Salen solo si son pocas; todas se buscan en la pantalla.
      r.totalMovimientos <= MOVIMIENTOS_EN_PDF
        ? {
            titulo: 'Cada movimiento',
            columnas: [
              { titulo: 'Fecha', proporcion: 0.12 },
              { titulo: 'Qué pasó', proporcion: 0.2 },
              { titulo: 'Insumo o producto', proporcion: 0.25 },
              { titulo: 'Cantidad', proporcion: 0.15, alinear: 'right' as const },
              { titulo: 'De dónde o para qué', proporcion: 0.28 },
            ],
            filas: r.movimientos.map((m) => [
              diaLegible(m.fecha),
              quePaso(m),
              recortar(m.item, 26),
              `${formatearCantidad(m.cantidad)} ${m.unidad}`,
              recortar(m.referencia ?? '—', 32),
            ]),
          }
        : {
            titulo: 'Cada movimiento',
            columnas: [],
            filas: [],
            vacio: `Fueron ${r.totalMovimientos.toLocaleString('es-BO')} movimientos. En la pantalla del reporte se pueden buscar, y al elegir un insumo o producto se ven todos los suyos.`,
          },
    ],
  };
}

/** Filas de una lista larga en el PDF (la lista completa está en la pantalla). */
const FILAS_EN_PDF = 15;
const MOVIMIENTOS_EN_PDF = 150;

/** «Entró por compra», «Salió por venta»: el tipo y el motivo en una sola frase. */
const MOTIVO_EN_PALABRAS: Record<string, string> = {
  Compra: 'compra',
  Produccion: 'producción',
  Venta: 'venta',
  Pedido: 'venta',
  Merma: 'pérdida',
  Ajuste: 'conteo',
  Devolucion: 'devolución',
  Reposicion: 'reposición',
};
const quePaso = (m: { tipo: string; motivo: string }) =>
  `${m.tipo === 'Ingreso' ? 'Entró' : 'Salió'} por ${MOTIVO_EN_PALABRAS[m.motivo] ?? m.motivo.toLowerCase()}`;

/* ------------------------------------------------------------------ */
/* PDF y correo                                                        */
/* ------------------------------------------------------------------ */

export type NombreOperacion = 'produccion' | 'inventario';

async function documento(nombre: NombreOperacion, filtro: FiltroProduccion | FiltroInventario): Promise<DocumentoReporte> {
  return nombre === 'produccion'
    ? documentoDeProduccion(await produccion(filtro as FiltroProduccion))
    : documentoDeInventario(await inventario(filtro as FiltroInventario));
}

export async function pdf(nombre: NombreOperacion, filtro: FiltroProduccion | FiltroInventario): Promise<{ pdf: Buffer; archivo: string }> {
  return { pdf: await generarPdf(await documento(nombre, filtro)), archivo: `${nombre}-${filtro.desde}-a-${filtro.hasta}.pdf` };
}

export async function enviar(nombre: NombreOperacion, filtro: FiltroProduccion | FiltroInventario, para: string[]) {
  const doc = await documento(nombre, filtro);
  const resultado = await avisoService.reporte({
    para,
    titulo: doc.titulo,
    descripcion: `${doc.titulo} del ${fechaLegible(filtro.desde)} al ${fechaLegible(filtro.hasta)}.`,
    hallazgos: doc.hallazgos,
    adjunto: { nombre: `${nombre}-${filtro.desde}-a-${filtro.hasta}.pdf`, contenido: await generarPdf(doc), tipo: 'application/pdf' },
  });
  return { ...resultado, para };
}
