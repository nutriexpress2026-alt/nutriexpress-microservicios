import { describe, expect, it } from 'vitest';
import type { LineaMovimientoReporteDTO, LineaProductoReporteDTO, ReporteVentasDTO } from '../src/dtos/reporte.dto.js';
import {
  agruparProductos,
  bs,
  cambio,
  cancelaciones,
  compras,
  costosPorUnidad,
  deCada100,
  evolucionMensual,
  hallazgosDeInventario,
  hallazgosDePedidos,
  hallazgosDeProduccion,
  hallazgosDeVentas,
  lista,
  mejorTramo,
  perdidasDeInventario,
  perdidasDeProduccion,
  porDiaDeLaSemana,
  porHora,
  reposicion,
  tiemposDeEntrega,
} from '../src/services/analisis.js';
import { comparable, diasTerminados, hastaHoy, periodoAnterior } from '../src/utils/periodo.js';

/**
 * Las conclusiones de los reportes (HU-28, HU-29, HU-30). Las lee quien decide, y
 * en palabras simples se creen sin revisar: aquí se prueba que sean ciertas y
 * que no salgan cuando los datos no alcanzan.
 */

/** «Bs 1.234» sin los espacios duros que usa Intl. */
const limpio = (t: string) => t.replace(/\s/g, ' ');
const NOVIEMBRE = { desde: '2026-11-01', hasta: '2026-11-30' };
const HOY = '2026-11-30';

describe('Con qué se compara', () => {
  const aLas = (hora: number) => new Date(2026, 10, 12, hora, 30);

  it('si hoy no terminó, el período anterior se corta a la misma hora', () => {
    const hoy = comparable({ desde: '2026-11-12', hasta: '2026-11-12' }, aLas(10))!;
    expect(hoy).toMatchObject({ desde: '2026-11-11', hasta: '2026-11-11', etiqueta: 'el día anterior hasta esta hora' });
    expect(hoy.corte).toEqual(new Date(2026, 10, 11, 10, 30));
  });

  it('en un período largo también se corta, pero no hace falta decirlo', () => {
    // El rango pedido termina a fin de mes: lo que cuenta es hasta hoy.
    const mes = comparable(NOVIEMBRE, aLas(18))!;
    expect(mes).toMatchObject({ desde: '2026-10-01', hasta: '2026-10-12', etiqueta: 'los mismos días de octubre' });
    expect(mes.corte).toEqual(new Date(2026, 9, 12, 18, 30));
  });

  it('un período que ya terminó se compara completo', () => {
    expect(comparable({ desde: '2026-11-01', hasta: '2026-11-10' }, aLas(10))).toMatchObject({
      hasta: '2026-10-10', etiqueta: 'los mismos días de octubre', corte: undefined,
    });
    expect(comparable({ desde: '2026-12-01', hasta: '2026-12-31' }, aLas(10))).toBeNull();
  });

  it('los promedios por día no cuentan el de hoy', () => {
    expect(diasTerminados(NOVIEMBRE, '2026-11-12')).toEqual({ desde: '2026-11-01', hasta: '2026-11-11' });
    expect(diasTerminados({ desde: '2026-11-01', hasta: '2026-11-10' }, '2026-11-12')).toEqual({ desde: '2026-11-01', hasta: '2026-11-10' });
    expect(diasTerminados({ desde: '2026-11-12', hasta: '2026-11-12' }, '2026-11-12')).toBeNull();
  });
});

describe('Período anterior', () => {
  it('un mes completo se compara con el mes anterior completo', () => {
    expect(periodoAnterior(NOVIEMBRE)).toEqual({ desde: '2026-10-01', hasta: '2026-10-31', etiqueta: 'octubre' });
    expect(periodoAnterior({ desde: '2026-01-01', hasta: '2026-01-31' })).toEqual({ desde: '2025-12-01', hasta: '2025-12-31', etiqueta: 'diciembre' });
  });

  it('medio mes se compara con los mismos días, no con el mes entero', () => {
    expect(periodoAnterior({ desde: '2026-11-01', hasta: '2026-11-10' })).toEqual({
      desde: '2026-10-01',
      hasta: '2026-10-10',
      etiqueta: 'los mismos días de octubre',
    });
    // Febrero no tiene día 30.
    expect(periodoAnterior({ desde: '2027-03-01', hasta: '2027-03-30' }).hasta).toBe('2027-02-28');
  });

  it('otro rango se compara con la misma cantidad de días justo antes', () => {
    expect(periodoAnterior({ desde: '2026-11-09', hasta: '2026-11-15' })).toEqual({
      desde: '2026-11-02',
      hasta: '2026-11-08',
      etiqueta: 'los 7 días anteriores',
    });
    expect(periodoAnterior({ desde: '2026-11-01', hasta: '2026-11-01' })).toMatchObject({ desde: '2026-10-31', etiqueta: 'el día anterior' });
  });

  it('los días que todavía no llegaron no cuentan', () => {
    expect(hastaHoy(NOVIEMBRE, '2026-11-12')).toEqual({ desde: '2026-11-01', hasta: '2026-11-12' });
    expect(hastaHoy({ desde: '2026-12-01', hasta: '2026-12-31' }, '2026-11-12')).toBeNull();
  });
});

describe('Palabras', () => {
  it('dice las cifras como las diría una persona', () => {
    expect(limpio(bs(23388.4))).toBe('Bs 23.388');
    expect(limpio(bs(5.6))).toBe('Bs 5,60');
    expect(lista(['Pollo', 'Palta'])).toBe('Pollo y Palta');
    expect(lista(['Pollo', 'Palta', 'Tomate', 'Queso', 'Huevo'])).toBe('Pollo, Palta, Tomate y 2 más');
    expect(deCada100(7.5)).toBe('8 de cada 100');
    expect(deCada100(0.4)).toBe('menos de 1 de cada 100');
  });

  it('sin nada antes no inventa un porcentaje', () => {
    expect(cambio(120, 100)).toBe(20);
    expect(cambio(120, 0)).toBeNull();
    expect(cambio(120, null)).toBeNull();
  });
});

describe('Días de la semana y horas', () => {
  it('es el promedio de los días que ya pasaron, no la suma', () => {
    // Del 1 (domingo) al 21 de noviembre hay tres de cada día; hoy es 21.
    const semana = porDiaDeLaSemana(
      NOVIEMBRE,
      [
        { dia: '2026-11-02', total: 300, cantidad: 6 },
        { dia: '2026-11-09', total: 150, cantidad: 3 },
      ],
      // Es domingo 22 y todavía no terminó: cuentan los tres domingos anteriores.
      '2026-11-22',
    );
    expect(semana.map((d) => d.veces)).toEqual([3, 3, 3, 3, 3, 3, 3]);
    expect(semana[0]).toEqual({ dia: 'Lunes', veces: 3, total: 150, cantidad: 3 });
  });

  it('con menos de dos semanas no habla de días de la semana', () => {
    expect(porDiaDeLaSemana({ desde: '2026-11-01', hasta: '2026-11-10' }, [], HOY)).toEqual([]);
    // El rango es de un mes, pero solo pasaron cinco días.
    expect(porDiaDeLaSemana(NOVIEMBRE, [], '2026-11-05')).toEqual([]);
  });

  it('va de la primera a la última hora con movimiento, con las del medio en cero', () => {
    const a = (h: number) => new Date(2026, 10, 20, h, 30);
    expect(porHora([{ fecha: a(9), total: 10 }, { fecha: a(11), total: 20 }, { fecha: a(11), total: 5 }])).toEqual([
      { hora: 9, cantidad: 1, total: 10 },
      { hora: 10, cantidad: 0, total: 0 },
      { hora: 11, cantidad: 2, total: 25 },
    ]);
    expect(porHora([])).toEqual([]);
  });

  it('encuentra las tres horas seguidas con más movimiento, si hay suficiente', () => {
    const horas = [2, 3, 20, 25, 15, 5, 10].map((cantidad, i) => ({ hora: 9 + i, cantidad, total: 0 }));
    expect(mejorTramo(horas)).toEqual({ desde: 11, hasta: 14, parte: 75 });
    expect(mejorTramo(horas.map((h) => ({ ...h, cantidad: 1 })))).toBeNull();
  });
});

const producto = (idProducto: number, nombre: string, unidades: number, precio: number, costo: number | null): LineaProductoReporteDTO => ({
  idProducto,
  nombre,
  unidades,
  importe: unidades * precio,
  participacion: 0,
  costo: costo === null ? null : unidades * costo,
  ganancia: costo === null ? null : unidades * (precio - costo),
  margen: costo === null ? null : ((precio - costo) / precio) * 100,
  unidadesSinCosto: costo === null ? unidades : 0,
});

describe('Qué hacer con cada producto', () => {
  const MENU = [
    producto(1, 'Ensalada', 60, 30, 10), // se vende mucho y deja 20
    producto(2, 'Agua', 70, 5, 3), // se vende mucho y deja 2
    producto(3, 'Trucha', 10, 60, 20), // se vende poco y deja 40
    producto(4, 'Tortilla', 12, 12, 8), // se vende poco y deja 4
  ];

  it('separa los que hay que cuidar, revisar de precio, promocionar y replantear', () => {
    const grupos = agruparProductos(NOVIEMBRE, MENU, HOY);
    expect(Object.fromEntries(grupos.map((g) => [g.nombre, g.grupo]))).toEqual({
      Ensalada: 'cuidar',
      Agua: 'precio',
      Trucha: 'promocionar',
      Tortilla: 'replantear',
    });
    expect(grupos[0]).toMatchObject({ nombre: 'Ensalada', ganancia: 1200, gananciaPorUnidad: 20 });
  });

  it('no clasifica con pocos días, pocas unidades o productos sin costo', () => {
    expect(agruparProductos({ desde: '2026-11-01', hasta: '2026-11-07' }, MENU, HOY)).toEqual([]);
    expect(agruparProductos(NOVIEMBRE, MENU.map((p) => producto(p.idProducto, p.nombre, 2, 10, 5)), HOY)).toEqual([]);
    expect(agruparProductos(NOVIEMBRE, [...MENU.slice(0, 3), producto(5, 'Nuevo', 30, 10, null)], HOY)).toEqual([]);
  });
});

function ventas(o: Partial<Omit<ReporteVentasDTO, 'hallazgos'>> = {}): Omit<ReporteVentasDTO, 'hallazgos'> {
  return {
    ...NOVIEMBRE,
    producto: null,
    vendedor: null,
    generadoEn: '',
    resumen: { cantidadVentas: 100, unidades: 200, total: 5000, ticketPromedio: 50, costo: 1000, ganancia: 4000, margen: 80, unidadesSinCosto: 0 },
    porProducto: [],
    porMetodoPago: [],
    porVendedor: [],
    porDia: [],
    anuladas: { cantidad: 0, total: 0 },
    porHora: [],
    semana: [],
    grupos: [],
    comparacion: null,
    ...o,
  };
}
const frente = (total: number, cantidadVentas: number) => ({
  desde: '2026-10-01',
  hasta: '2026-10-31',
  etiqueta: 'octubre',
  porDia: [],
  resumen: { ...ventas().resumen, total, cantidadVentas, ticketPromedio: total / cantidadVentas },
});

describe('Conclusiones de ventas', () => {
  it('dice si subieron o bajaron, cuánto y por qué', () => {
    const [subio] = hallazgosDeVentas(ventas({ comparacion: frente(4000, 100) }));
    expect(subio).toMatchObject({ tono: 'bien', titulo: 'Las ventas subieron 25 %' });
    expect(limpio(subio.detalle)).toBe(
      'Fueron Bs 5.000, y Bs 4.000 en octubre. Hubo casi la misma cantidad de ventas y en cada una se gastó 25 % más.',
    );

    const [bajo] = hallazgosDeVentas(ventas({ comparacion: frente(10000, 200) }));
    expect(bajo).toMatchObject({ tono: 'mal', titulo: 'Las ventas bajaron 50 %' });
    expect(hallazgosDeVentas(ventas({ comparacion: frente(5400, 108) }))[0].tono).toBe('atencion');
    expect(hallazgosDeVentas(ventas({ comparacion: frente(4950, 99) }))[0].titulo).toBe('Las ventas se mantienen casi igual');
  });

  it('sin período anterior no habla de subidas ni bajadas', () => {
    expect(hallazgosDeVentas(ventas()).some((h) => /subieron|bajaron|mantienen/.test(h.titulo))).toBe(false);
  });

  it('en un período largo compara el primer mes con el último, por día', () => {
    const semestre = { desde: '2026-09-01', hasta: '2026-11-30' };
    // Septiembre: 30 días de Bs 100. Noviembre va por el día 15, con Bs 150 por día.
    const dias = [
      ...Array.from({ length: 30 }, (_, i) => ({ dia: `2026-09-${String(i + 1).padStart(2, '0')}`, total: 100 })),
      ...Array.from({ length: 15 }, (_, i) => ({ dia: `2026-11-${String(i + 1).padStart(2, '0')}`, total: 150 })),
    ];
    const h = evolucionMensual('Las ventas', 'se vendían', semestre, dias, '2026-11-15')!;
    expect(h).toMatchObject({ tono: 'bien', titulo: 'Las ventas crecieron 50 % desde septiembre' });
    expect(limpio(h.detalle)).toBe('En septiembre se vendían Bs 100 por día; en noviembre, Bs 150.');
    // Con dos meses, o un mes que recién empieza, no se dice nada.
    expect(evolucionMensual('Las ventas', 'se vendían', { desde: '2026-10-01', hasta: '2026-11-30' }, dias, '2026-11-30')).toBeNull();
    expect(evolucionMensual('Las ventas', 'se vendían', semestre, dias, '2026-11-05')).toBeNull();
  });

  it('avisa primero lo que se vende por menos de lo que cuesta', () => {
    const r = ventas({ porProducto: [producto(1, 'Jugo', 10, 5, 8), producto(2, 'Ensalada', 60, 30, 10)] });
    const [primero] = hallazgosDeVentas(r);
    expect(primero).toMatchObject({ tono: 'mal', titulo: 'Jugo se vende por menos de lo que cuesta' });
    expect(limpio(primero.detalle)).toBe('Así se perdieron Bs 30 en el período.');
  });

  it('dice cuántos productos hacen la mitad, y cuándo se vende más', () => {
    const r = ventas({
      porProducto: [producto(1, 'A', 10, 50, 1), producto(2, 'B', 10, 30, 1), producto(3, 'C', 10, 10, 1), producto(4, 'D', 10, 5, 1)],
      semana: [
        { dia: 'Lunes', veces: 4, total: 100, cantidad: 5 },
        { dia: 'Sábado', veces: 4, total: 400, cantidad: 20 },
        { dia: 'Domingo', veces: 4, total: 80, cantidad: 4 },
      ],
      porHora: [10, 30, 40, 30, 10].map((cantidad, i) => ({ hora: 10 + i, cantidad, total: 0 })),
    });
    const titulos = hallazgosDeVentas(r).map((h) => h.titulo);
    // A suma 500 de 950: ya es más de la mitad.
    expect(titulos).toContain('1 de 4 productos hacen la mitad de las ventas');
    expect(titulos).toContain('Los sábados y entre las 11:00 y las 14:00 es cuando más se vende');
    expect(limpio(hallazgosDeVentas(r).at(-1)!.detalle)).toBe(
      'Los sábados se venden Bs 400 en promedio; los domingos, Bs 80. En esas tres horas se hace el 83 % del total.',
    );
  });

  it('muestra cinco como mucho, con las malas noticias después de cómo fue el período', () => {
    const r = ventas({
      comparacion: frente(4000, 100),
      porProducto: [producto(1, 'Jugo', 10, 5, 8), ...[2, 3, 4, 5].map((i) => producto(i, `P${i}`, 30, 20, 5))],
      grupos: [{ idProducto: 5, nombre: 'P5', unidades: 2, ganancia: 2, gananciaPorUnidad: 1, grupo: 'replantear' }],
      semana: [
        { dia: 'Lunes', veces: 4, total: 100, cantidad: 5 },
        { dia: 'Martes', veces: 4, total: 300, cantidad: 5 },
        { dia: 'Jueves', veces: 4, total: 200, cantidad: 5 },
      ],
      anuladas: { cantidad: 10, total: 100 },
    });
    const tonos = hallazgosDeVentas(r).map((h) => h.tono);
    expect(tonos).toEqual(['bien', 'mal', 'atencion', 'atencion', 'dato']);
  });
});

describe('Pedidos: cancelaciones y tiempos', () => {
  it('suma por motivo lo que no se cobró, en palabras', () => {
    expect(
      cancelaciones([
        { estado: 'Cancelado', motivo: 'Sin pago', total: 50 },
        { estado: 'Cancelado', motivo: 'Cliente', total: 30 },
        { estado: 'Cancelado', motivo: 'Cliente', total: 20 },
        { estado: 'Cancelado', motivo: null, total: 10 },
        { estado: 'Entregado', motivo: null, total: 99 },
      ]),
    ).toEqual([
      { motivo: 'Cliente', etiqueta: 'Lo canceló el cliente', cantidad: 2, total: 50 },
      { motivo: 'Sin pago', etiqueta: 'No se pagó a tiempo', cantidad: 1, total: 50 },
      { motivo: null, etiqueta: 'Sin motivo registrado', cantidad: 1, total: 10 },
    ]);
  });

  it('recomienda el menor tiempo que se cumple con 90 de cada 100', () => {
    // 100 entregas: 1 min, 2 min… 100 min.
    const t = tiemposDeEntrega(Array.from({ length: 100 }, (_, i) => 100 - i))!;
    expect(t).toMatchObject({ entregas: 100, mitad: 50, nueveDeDiez: 90, recomendada: 90 });
    expect(t.promesas).toContainEqual({ minutos: 90, cumple: 90 });
    expect(t.tramos.map((x) => x.cantidad)).toEqual([30, 15, 15, 40]);
  });

  it('no redondea hacia arriba lo que se cumple: 89,6 no son 90', () => {
    const minutos = [...Array.from({ length: 112 }, () => 35), ...Array.from({ length: 13 }, () => 45)];
    expect(tiemposDeEntrega(minutos)).toMatchObject({ recomendada: 50 });
    expect(tiemposDeEntrega(minutos)!.promesas).toContainEqual({ minutos: 40, cumple: 89 });
  });

  it('con muy pocas entregas, o si todas tardan muchísimo, no recomienda', () => {
    expect(tiemposDeEntrega([30, 35, 40, 45])).toBeNull();
    expect(tiemposDeEntrega([200, 210, 220, 230, 240])).toMatchObject({ recomendada: null });
  });

  const pedidos = (o: object = {}) => ({
    ...NOVIEMBRE,
    estado: null,
    repartidor: null,
    producto: null,
    generadoEn: '',
    resumen: { cantidadPedidos: 100, unidades: 100, entregados: 88, cancelados: 12, total: 8000, minutosPromedio: 44, costo: 1, ganancia: 1, margen: 1, unidadesSinCosto: 0 },
    porEstado: [],
    porProducto: [],
    porRepartidor: [],
    pedidos: [],
    cancelaciones: [
      { motivo: 'No entregado', etiqueta: 'No se pudo entregar', cantidad: 8, total: 600 },
      { motivo: 'Cliente', etiqueta: 'Lo canceló el cliente', cantidad: 4, total: 300 },
    ],
    tiempos: null,
    porHora: [],
    semana: [],
    grupos: [],
    comparacion: null,
    ...o,
  });

  it('dice cuántos se cancelan, cuánto se dejó de cobrar y qué hacer con el motivo principal', () => {
    const h = hallazgosDePedidos(pedidos()).find((x) => /cancelan/.test(x.titulo))!;
    expect(h).toMatchObject({ tono: 'mal', titulo: 'Se cancelan 12 de cada 100 pedidos' });
    expect(limpio(h.detalle)).toBe('12 pedidos cancelados: Bs 900 que no se cobraron. Lo más común (8): no se pudo entregar.');
    expect(h.accion).toMatch(/dirección y el teléfono/);
    // Viendo solo los entregados, «de cada 100 se cancelan» no tiene sentido.
    expect(hallazgosDePedidos(pedidos({ estado: 'Entregado' })).some((x) => /cancel/.test(x.titulo))).toBe(false);
  });

  it('avisa si se tarda más que antes, y si hay diferencia entre repartidores con entregas suficientes', () => {
    const tiempos = tiemposDeEntrega([30, 40, 45, 50, 55, 60]);
    const comparacion = { desde: '', hasta: '', etiqueta: 'octubre', resumen: { ...pedidos().resumen, minutosPromedio: 36 } };
    const porRepartidor = [
      { repartidor: 'Ana', asignados: 20, entregas: 20, minutosPromedio: 30 },
      { repartidor: 'Luis', asignados: 20, entregas: 20, minutosPromedio: 45 },
      { repartidor: 'Nuevo', asignados: 1, entregas: 1, minutosPromedio: 120 },
    ];
    const h = hallazgosDePedidos(pedidos({ tiempos, comparacion, porRepartidor }));
    expect(h.map((x) => x.titulo)).toContain('Las entregas tardan 8 min más que en octubre');
    expect(h.find((x) => /repartidores/.test(x.titulo))!.detalle).toBe('Ana tarda 30 min en promedio y Luis, 45 min.');
  });
});

describe('Producción', () => {
  const corrida = (producto: string, cantidad: number, merma: number, costo: number) => ({
    idOrden: 1, fecha: '2026-11-20T12:00:00Z', producto, receta: '', cantidad, merma, instantanea: false, costo, costoUnitario: 0,
  });

  it('lo perdido cuesta lo que se usó en todo lo planificado', () => {
    // 10 planificadas por Bs 90: cada una costó 9, también la que no salió.
    expect(perdidasDeProduccion([corrida('Ensalada', 9, 1, 90), corrida('Jugo', 5, 0, 10)])).toEqual({
      costo: 9,
      porProducto: [{ producto: 'Ensalada', perdidas: 1, planificadas: 10, costo: 9, deCada100: 10 }],
    });
    // Se perdió la tanda entera.
    expect(perdidasDeProduccion([corrida('Sopa', 0, 4, 20)]).costo).toBe(20);
  });

  it('compara el costo de cada unidad solo si se preparó bastante antes y ahora', () => {
    const linea = (producto: string, unidades: number, costo: number) => ({ producto, corridas: 1, unidades, costo });
    expect(
      costosPorUnidad(
        [linea('Ensalada', 10, 110), linea('Jugo', 10, 27), linea('Nuevo', 10, 10), linea('Raro', 2, 90)],
        [linea('Ensalada', 20, 200), linea('Jugo', 10, 30), linea('Raro', 2, 10)],
      ),
    ).toEqual([
      { producto: 'Ensalada', antes: 10, ahora: 11, cambio: 10 },
      { producto: 'Jugo', antes: 3, ahora: 2.7, cambio: -10 },
    ]);
  });

  it('avisa lo que subió, y no llama «mucho» a una pérdida chica', () => {
    const base = {
      ...NOVIEMBRE, producto: null, generadoEn: '', porProducto: [], insumosConsumidos: [], corridas: [], comparacion: null,
      resumen: { corridas: 10, unidades: 199, merma: 1, costoTotal: 1000, costoUnitarioPromedio: 5.03 },
      perdidas: perdidasDeProduccion([corrida('Ensalada', 199, 1, 1000)]),
      costos: [{ producto: 'Ensalada', antes: 10, ahora: 11, cambio: 10 }],
    };
    const h = hallazgosDeProduccion(base);
    expect(h[0].titulo).toMatch(/^Se prepararon 199 unidades/);
    expect(h[1]).toMatchObject({ tono: 'atencion', titulo: 'Preparar Ensalada cuesta 10 % más que antes' });
    expect(limpio(h[1].detalle)).toBe('Cada unidad pasó de Bs 10,00 a Bs 11,00.');
    expect(h[2]).toMatchObject({ tono: 'bien', titulo: 'Al preparar se pierde poco: menos de 1 de cada 100 unidades', accion: null });
  });
});

describe('Inventario', () => {
  type M = LineaMovimientoReporteDTO & { idItem: number };
  const mov = (o: Partial<M>): M => ({
    fecha: '2026-11-20T15:00:00.000Z', tipo: 'Ingreso', motivo: 'Compra', tipoItem: 'Insumo', idItem: 1, item: 'Pollo',
    unidad: 'kg', cantidad: 1, costo: null, referencia: null, ...o,
  });
  const MOVIMIENTOS = [
    mov({ cantidad: 10, costo: 300 }),
    mov({ tipo: 'Egreso', motivo: 'Produccion', cantidad: 5 }),
    // El plato preparado con ese pollo: no es otra compra.
    mov({ motivo: 'Produccion', tipoItem: 'Producto', idItem: 1, item: 'Ensalada', unidad: 'u', cantidad: 10, costo: 150 }),
    mov({ motivo: 'Reposicion', idItem: 2, item: 'Palta', cantidad: 2, costo: 40 }),
    mov({ tipo: 'Egreso', motivo: 'Merma', cantidad: 1 }),
    mov({ tipo: 'Egreso', motivo: 'Merma', tipoItem: 'Producto', idItem: 1, item: 'Ensalada', unidad: 'u', cantidad: 2 }),
    mov({ tipo: 'Egreso', motivo: 'Merma', idItem: 3, item: 'Queso', cantidad: 1 }),
  ];

  it('lo gastado son solo las compras: lo producido no se cuenta otra vez', () => {
    expect(compras(MOVIMIENTOS)).toEqual({
      total: 300,
      porDia: [{ dia: '2026-11-20', total: 300 }],
      porItem: [{ item: 'Pollo', tipo: 'Insumo', unidad: 'kg', cantidad: 10, total: 300, deCada100: 100 }],
    });
  });

  it('lo perdido se estima con su costo promedio; sin costo, lo dice en vez de contarlo como cero', () => {
    const p = perdidasDeInventario(MOVIMIENTOS);
    // Dos ensaladas de Bs 15 y un kilo de pollo de Bs 30. El queso no entró en el período.
    expect(p).toMatchObject({ total: 60, sinCosto: 1 });
    expect(p.porItem.map((i) => [i.item, i.costo])).toEqual([['Pollo', 30], ['Ensalada', 30], ['Queso', null]]);
  });

  it('dice para cuántos días alcanza lo que se compra, no lo que se cocina', () => {
    const usos = [
      mov({ cantidad: 10, costo: 300 }),
      mov({ idItem: 2, item: 'Arroz', cantidad: 50, costo: 100 }),
      mov({ tipo: 'Egreso', motivo: 'Produccion', cantidad: 20 }),
      mov({ tipo: 'Egreso', motivo: 'Produccion', idItem: 2, item: 'Arroz', cantidad: 10 }),
      // Devolver algo al proveedor no es usarlo.
      mov({ tipo: 'Egreso', motivo: 'Devolucion', cantidad: 100 }),
      mov({ tipo: 'Egreso', motivo: 'Venta', tipoItem: 'Producto', idItem: 9, item: 'Ensalada', unidad: 'u', cantidad: 30 }),
    ];
    const r = reposicion({ desde: '2026-11-11', hasta: '2026-12-31' }, usos, new Map([['Insumo:1', 1.5], ['Insumo:2', 50]]), '2026-11-20')!;
    // Del 11 al 20 de noviembre: diez días, aunque el rango termine en diciembre.
    expect(r).toMatchObject({ diasDeUso: 10, hasta: '2026-11-20' });
    expect(r.items).toEqual([
      { item: 'Pollo', tipo: 'Insumo', unidad: 'kg', existencia: 1.5, usoPorDia: 2, dias: 0.7, estado: 'urgente', valor: 45 },
      { item: 'Arroz', tipo: 'Insumo', unidad: 'kg', existencia: 50, usoPorDia: 1, dias: 50, estado: 'sobra', valor: 100 },
    ]);
    expect(reposicion({ desde: '2026-12-01', hasta: '2026-12-31' }, [], new Map(), '2026-11-20')).toBeNull();
  });

  it('lo primero es lo que hay que comprar, y después lo que se perdió', () => {
    const item = (nombre: string, estado: 'agotado' | 'urgente' | 'sobra') => ({
      item: nombre, tipo: 'Insumo' as const, unidad: 'kg', existencia: 1, usoPorDia: 1, dias: 1, estado, valor: 100,
    });
    const base = {
      ...NOVIEMBRE, filtro: null as string | null, generadoEn: '', porItem: [], movimientos: [], comparacion: null,
      resumen: { ingresos: 1, egresos: 1, gastado: 1000, producido: 500, perdido: 100 },
      compras: { total: 1000, porDia: [], porItem: [{ item: 'Pollo', tipo: 'Insumo' as const, unidad: 'kg', cantidad: 10, total: 600, deCada100: 60 }] },
      perdidas: { total: 100, sinCosto: 0, porItem: [{ item: 'Trucha', tipo: 'Insumo' as const, unidad: 'kg', cantidad: 2, costo: 100 }] },
      totalMovimientos: 0,
      reposicion: { diasDeUso: 30, hasta: '2026-11-30', items: [item('Pollo', 'agotado'), item('Palta', 'urgente'), item('Arroz', 'sobra')] },
    };
    const h = hallazgosDeInventario(base);
    expect(h[0]).toMatchObject({ tono: 'mal', titulo: 'Se acabó: Pollo', detalle: 'Además, Palta alcanza para menos de 2 días.' });
    expect(h[1]).toMatchObject({ tono: 'mal' });
    expect(limpio(h[1].titulo)).toBe('Se perdieron unos Bs 100 en artículos vencidos, dañados o que no se vendieron');
    expect(h[1].detalle).toMatch(/10 de cada 100 bolivianos/);
    expect(h.at(-1)!.detalle).toMatch(/Arroz\. Son unos Bs\s100 guardados/);
    // Sin nada urgente, igual dice lo que hay que comprar esta semana.
    const pronto = { ...base, reposicion: { ...base.reposicion, items: [{ ...item('Huevo', 'urgente'), dias: 4, estado: 'pronto' as const }] } };
    expect(hallazgosDeInventario(pronto)[0]).toMatchObject({
      titulo: 'Nada es urgente, pero 1 artículo alcanza para menos de 7 días',
      detalle: 'Lo primero que se acaba: Huevo.',
    });
    expect(hallazgosDeInventario(pronto)[0].accion).toMatch(/^Inclúyalo en la compra/);
    // Si de algo que sobra no se sabe el valor, el total no se presenta como el de todos.
    const sinPrecio = { ...base, reposicion: { ...base.reposicion, items: [item('Arroz', 'sobra'), { ...item('Canela', 'sobra'), valor: null }] } };
    expect(hallazgosDeInventario(sinPrecio).at(-1)!.detalle).toMatch(
      /Arroz y Canela\. Hay unos Bs\s100 guardados solo en Arroz: de lo demás no se sabe cuánto vale\./,
    );
  });

  it('con un solo artículo habla de ese, con sus cantidades, y no de una lista', () => {
    const uno = (estado: 'agotado' | 'urgente' | 'pronto' | 'bien' | 'sobra', dias: number, existencia: number) =>
      hallazgosDeInventario({
        ...NOVIEMBRE, filtro: 'insumo Pollo', generadoEn: '', porItem: [], movimientos: [], comparacion: null, totalMovimientos: 0,
        resumen: { ingresos: 1, egresos: 1, gastado: 1000, producido: 0, perdido: 0 },
        compras: { total: 1000, porDia: [], porItem: [] },
        perdidas: { total: 0, sinCosto: 0, porItem: [] },
        reposicion: {
          diasDeUso: 28, hasta: '2026-11-28',
          items: [{ item: 'Pollo', tipo: 'Insumo', unidad: 'kg', existencia, usoPorDia: 2.4, dias, estado, valor: null }],
        },
      });

    expect(uno('pronto', 3.3, 7.82)).toEqual([{
      tono: 'dato', titulo: 'Pollo alcanza para 3 días', detalle: 'Hay 7,82 kg y por día se usa 2,4 kg.',
      accion: 'Inclúyalo en la compra de esta semana.',
    }]);
    expect(uno('agotado', 0, 0)[0]).toMatchObject({ tono: 'mal', titulo: 'Se acabó: Pollo', accion: 'Cómprelo cuanto antes.' });
    expect(uno('urgente', 0.5, 1.2)[0]).toMatchObject({ tono: 'atencion', titulo: 'Pollo alcanza para menos de 1 día' });
    expect(uno('bien', 12, 30)[0]).toMatchObject({ tono: 'bien', titulo: 'Pollo alcanza para 12 días', accion: null });
    expect(uno('sobra', 60, 144)[0]).toMatchObject({ titulo: 'Pollo alcanza para 60 días: hay de más' });
  });
});
