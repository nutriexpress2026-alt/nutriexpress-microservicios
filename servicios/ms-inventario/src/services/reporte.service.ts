import { prisma } from '../config/prisma.js';

/**
 * HU-30 · Los movimientos de inventario de un período, para el reporte que
 * arma ms-reportes (composición por API: ms-reportes pregunta al momento por
 * REST interno, `GET /interno/movimientos/reporte`).
 *
 * Los movimientos nacen por muchos caminos —compras, ajustes, producción,
 * ventas, entregas, devoluciones—; en vez de publicar un evento desde cada uno,
 * ms-inventario responde la consulta con lo que tiene. «Cuenta como salida lo
 * vendido»: las ventas de mostrador y los pedidos entregados ya dejan su nota de
 * egreso con motivo Venta (Sprint 5).
 *
 * La consulta es la del sistema anterior (reporte.model.ts), adaptada al
 * esquema de este servicio.
 */

export interface FiltroMovimientos {
  desde: Date;
  hasta: Date;
  idIngrediente?: number;
  idProducto?: number;
}

export interface LineaMovimiento {
  fecha: string;
  tipo: 'Ingreso' | 'Egreso';
  motivo: string;
  tipoItem: 'Insumo' | 'Producto';
  idItem: number;
  item: string;
  unidad: string;
  cantidad: number;
  /** Lo que costó lo que entró. Nulo en los egresos: una salida no guarda costo propio. */
  costo: number | null;
  /** El proveedor y su documento, o la observación de la salida (la orden, la venta). */
  referencia: string | null;
}

/** Con un ítem elegido, solo las líneas de ese ítem; sin él, todas. */
const insumos = (f: FiltroMovimientos) => (f.idProducto ? { id_ingrediente: -1 } : f.idIngrediente ? { id_ingrediente: f.idIngrediente } : {});
const productos = (f: FiltroMovimientos) => (f.idIngrediente ? { id_producto: -1 } : f.idProducto ? { id_producto: f.idProducto } : {});

const dosDecimales = (v: number) => Math.round(v * 100) / 100;

/**
 * El nombre y la unidad de cada ítem se leen **una vez** y cada línea usa solo su
 * id: seis meses son unas 30.000 líneas de los mismos 58 ítems.
 */
export async function movimientosDelPeriodo(f: FiltroMovimientos) {
  const rango = { fecha: { gte: f.desde, lte: f.hasta } };
  const [listaInsumos, listaProductos, ingresos, egresos] = await Promise.all([
    prisma.ingrediente.findMany({ select: { id_ingrediente: true, nombre: true, unidad_medida: { select: { abreviatura: true } } } }),
    prisma.producto.findMany({ select: { id_producto: true, nombre: true } }),
    prisma.nota_ingreso.findMany({
      where: rango,
      orderBy: { fecha: 'asc' },
      select: {
        fecha: true,
        motivo: true,
        proveedor: true,
        numero_documento: true,
        detalle_ingreso_insumo: { where: insumos(f), select: { id_ingrediente: true, cantidad: true, costo_unitario: true } },
        detalle_ingreso_producto: { where: productos(f), select: { id_producto: true, cantidad: true, costo_unitario: true } },
      },
    }),
    prisma.nota_egreso.findMany({
      where: rango,
      orderBy: { fecha: 'asc' },
      select: {
        fecha: true,
        motivo: true,
        observacion: true,
        detalle_egreso_insumo: { where: insumos(f), select: { id_ingrediente: true, cantidad: true } },
        detalle_egreso_producto: { where: productos(f), select: { id_producto: true, cantidad: true } },
      },
    }),
  ]);
  // Las claves foráneas aseguran que el ítem de cada línea existe.
  const insumo = new Map(listaInsumos.map((i) => [i.id_ingrediente, { item: i.nombre, unidad: i.unidad_medida.abreviatura }]));
  const producto = new Map(listaProductos.map((p) => [p.id_producto, { item: p.nombre, unidad: 'u' }]));

  const movimientos: LineaMovimiento[] = [];
  for (const n of ingresos) {
    const referencia = [n.proveedor, n.numero_documento].filter(Boolean).join(' · ') || null;
    const base = { fecha: n.fecha.toISOString(), tipo: 'Ingreso' as const, motivo: n.motivo, referencia };
    for (const d of n.detalle_ingreso_insumo) {
      const cantidad = Number(d.cantidad);
      movimientos.push({ ...base, tipoItem: 'Insumo', idItem: d.id_ingrediente, ...insumo.get(d.id_ingrediente)!, cantidad, costo: dosDecimales(cantidad * Number(d.costo_unitario)) });
    }
    for (const d of n.detalle_ingreso_producto) {
      movimientos.push({ ...base, tipoItem: 'Producto', idItem: d.id_producto, ...producto.get(d.id_producto)!, cantidad: d.cantidad, costo: dosDecimales(d.cantidad * Number(d.costo_unitario)) });
    }
  }
  for (const n of egresos) {
    const base = { fecha: n.fecha.toISOString(), tipo: 'Egreso' as const, motivo: n.motivo, referencia: n.observacion ?? null };
    for (const d of n.detalle_egreso_insumo) {
      movimientos.push({ ...base, tipoItem: 'Insumo', idItem: d.id_ingrediente, ...insumo.get(d.id_ingrediente)!, cantidad: Number(d.cantidad), costo: null });
    }
    for (const d of n.detalle_egreso_producto) {
      movimientos.push({ ...base, tipoItem: 'Producto', idItem: d.id_producto, ...producto.get(d.id_producto)!, cantidad: d.cantidad, costo: null });
    }
  }
  // Son fechas ISO: el orden del texto ya es el del tiempo, y es más rápido que
  // `localeCompare`.
  movimientos.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));

  // Lo que hay hoy de cada ítem que se movió, para leer el neto con contexto.
  const idsInsumo = [...new Set(movimientos.filter((m) => m.tipoItem === 'Insumo').map((m) => m.idItem))];
  const idsProducto = [...new Set(movimientos.filter((m) => m.tipoItem === 'Producto').map((m) => m.idItem))];
  const [stockInsumos, stockProductos] = await Promise.all([
    prisma.ingrediente_almacen.groupBy({ by: ['id_ingrediente'], where: { id_ingrediente: { in: idsInsumo } }, _sum: { stock_actual: true } }),
    prisma.producto_almacen.groupBy({ by: ['id_producto'], where: { id_producto: { in: idsProducto } }, _sum: { stock_actual: true } }),
  ]);
  const existencias = [
    ...stockInsumos.map((s) => ({ tipoItem: 'Insumo' as const, idItem: s.id_ingrediente, existencia: Number(s._sum.stock_actual ?? 0) })),
    ...stockProductos.map((s) => ({ tipoItem: 'Producto' as const, idItem: s.id_producto, existencia: Number(s._sum.stock_actual ?? 0) })),
  ];

  return { movimientos, existencias };
}

/** El nombre de un ítem, para el título del reporte aunque no se haya movido. */
export async function nombreDeItem(f: { idIngrediente?: number; idProducto?: number }): Promise<string | null> {
  if (f.idIngrediente) return (await prisma.ingrediente.findUnique({ where: { id_ingrediente: f.idIngrediente }, select: { nombre: true } }))?.nombre ?? null;
  if (f.idProducto) return (await prisma.producto.findUnique({ where: { id_producto: f.idProducto }, select: { nombre: true } }))?.nombre ?? null;
  return null;
}
