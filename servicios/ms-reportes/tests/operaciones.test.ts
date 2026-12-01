import { cabecera, cerrarServidorDeClave } from './sesion-de-prueba.js';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { cerrarServiciosFalsos, control, operaciones } from './servicios-falsos.js';
import { app } from '../src/app.js';
import { mongo } from '../src/config/mongo.js';
import { buzonLocal } from '../src/config/correo.js';
import { diaLocal } from '../src/utils/fechas.js';

/** HU-30 · Reporte de producción y de movimientos de inventario (composición por API). */
const admin = cabecera({ idUsuario: 1, rol: 'Administrador', cargo: 'Administrador', permisos: ['ORDEN_PRODUCCION_GESTIONAR', 'STOCK_CONSULTAR'] });
const vendedor = cabecera({ idUsuario: 3, rol: 'Empleado', cargo: 'Vendedor', permisos: ['VENTA_LEER'] });
const RANGO = 'desde=2026-11-20&hasta=2026-11-30';

afterAll(async () => {
  await mongo.close();
  await cerrarServiciosFalsos();
  await cerrarServidorDeClave();
});

describe('HU-30 · Producción', () => {
  it('suma lo obtenido, la merma y el costo guardado de cada orden', async () => {
    operaciones.ordenes = [
      {
        idOrden: 1, fecha: '2026-11-26T15:00:00.000Z', idProducto: 1, producto: 'Ensalada Cesar', receta: 'Clásica',
        cantidad: 10, cantidadObtenida: 9, costoTotal: 90,
        insumos: [
          { idInsumo: 1, insumo: 'Lechuga', unidad: 'kg', cantidad: 2, costoUnitario: 15 },
          { idInsumo: 2, insumo: 'Pollo', unidad: 'kg', cantidad: 1.5, costoUnitario: 40 },
        ],
      },
      {
        idOrden: 2, fecha: '2026-11-27T15:00:00.000Z', idProducto: 2, producto: 'Jugo verde', receta: 'Base',
        cantidad: 5, cantidadObtenida: 5, costoTotal: null,
        insumos: [{ idInsumo: 3, insumo: 'Espinaca', unidad: 'kg', cantidad: 0.5, costoUnitario: 20 }],
      },
    ];
    const r = await request(app).get(`/api/reportes/produccion?${RANGO}`).set(admin).expect(200);
    expect(r.body.resumen).toEqual({ corridas: 2, unidades: 14, merma: 1, costoTotal: 100, costoUnitarioPromedio: 7.14 });
    expect(r.body.insumosConsumidos[0]).toEqual({ insumo: 'Pollo', unidad: 'kg', cantidad: 1.5, costo: 60 });
    expect(r.body.corridas[0]).toMatchObject({ idOrden: 1, cantidad: 9, merma: 1, costoUnitario: 10 });
    // El período viaja a ms-catalogo como el día completo en hora de La Paz.
    expect(operaciones.consultas.map(decodeURIComponent).join('\n')).toMatch(/desde=2026-11-20T04:00:00.000Z&hasta=2026-12-01T03:59:59.999Z/);
    // Lo perdido cuesta lo que se usó en lo planificado: 10 por Bs 90, una no salió.
    expect(r.body.perdidas).toEqual({ costo: 9, porProducto: [{ producto: 'Ensalada Cesar', perdidas: 1, planificadas: 10, costo: 9, deCada100: 10 }] });
    expect(r.body.hallazgos[0].titulo).toMatch(/^Se prepararon 14 unidades/);
  });

  it('se compara con el período anterior solo si hay datos desde su comienzo', async () => {
    const orden = (idOrden: number, fecha: string, costoTotal: number) => ({
      idOrden, fecha, idProducto: 1, producto: 'Ensalada Cesar', receta: 'Clásica', cantidad: 10, cantidadObtenida: 10, costoTotal, insumos: [],
    });
    // El falso responde según el período que se le pide, como ms-catalogo.
    const enElPeriodo = (ordenes: { fecha: string }[]) => {
      operaciones.ordenesDe = (desde, hasta) => ordenes.filter((o) => o.fecha >= desde && o.fecha <= hasta);
    };
    try {
      enElPeriodo([orden(1, '2026-11-03T15:00:00.000Z', 100), orden(2, '2026-11-12T15:00:00.000Z', 120)]);
      const r = await request(app).get('/api/reportes/produccion?desde=2026-11-09&hasta=2026-11-15').set(admin).expect(200);
      expect(r.body.comparacion).toMatchObject({ desde: '2026-11-02', hasta: '2026-11-08', etiqueta: 'los 7 días anteriores', resumen: { costoTotal: 100 } });
      expect(r.body.costos).toEqual([{ producto: 'Ensalada Cesar', antes: 10, ahora: 12, cambio: 20 }]);

      // El registro empezó a la mitad del período anterior: comparar engaña.
      enElPeriodo([orden(1, '2026-11-07T15:00:00.000Z', 100), orden(2, '2026-11-12T15:00:00.000Z', 120)]);
      const incompleto = await request(app).get('/api/reportes/produccion?desde=2026-11-09&hasta=2026-11-15').set(admin).expect(200);
      expect(incompleto.body).toMatchObject({ comparacion: null, costos: [] });
    } finally {
      operaciones.ordenesDe = null;
    }
  });

  it('hoy, que no terminó, se compara con ayer hasta la misma hora', async () => {
    const hoy = diaLocal(new Date());
    operaciones.consultas.length = 0;
    const antes = Date.now();
    await request(app).get(`/api/reportes/produccion?desde=${hoy}&hasta=${hoy}`).set(admin).expect(200);
    const despues = Date.now();

    const [actual, anterior] = operaciones.consultas.map((c) => new URL(c, 'http://falso').searchParams);
    // Lo de hoy se pide entero; lo de ayer, solo hasta hace exactamente 24 horas.
    expect(actual.get('hasta')).toMatch(/T03:59:59\.999Z$/);
    const corte = Date.parse(anterior.get('hasta')!) + 86_400_000;
    expect(corte).toBeGreaterThanOrEqual(antes);
    expect(corte).toBeLessThanOrEqual(despues);
  });

  it('se descarga en PDF', async () => {
    const r = await request(app).get(`/api/reportes/produccion.pdf?${RANGO}`).set(admin).buffer().expect(200);
    expect(r.body.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('pide el permiso de gestionar órdenes', async () => {
    await request(app).get(`/api/reportes/produccion?${RANGO}`).set(vendedor).expect(403);
  });
});

describe('HU-30 · Movimientos de inventario', () => {
  it('cuenta entradas, salidas (también lo vendido) y la existencia de hoy', async () => {
    operaciones.movimientos = [
      { fecha: '2026-11-21T14:00:00.000Z', tipo: 'Ingreso', motivo: 'Compra', tipoItem: 'Insumo', idItem: 1, item: 'Lechuga', unidad: 'kg', cantidad: 5, costo: 75, referencia: 'Mercado · F-12' },
      { fecha: '2026-11-26T15:00:00.000Z', tipo: 'Egreso', motivo: 'Produccion', tipoItem: 'Insumo', idItem: 1, item: 'Lechuga', unidad: 'kg', cantidad: 2, costo: null, referencia: 'Orden #1' },
      { fecha: '2026-11-26T15:00:00.000Z', tipo: 'Ingreso', motivo: 'Produccion', tipoItem: 'Producto', idItem: 1, item: 'Ensalada Cesar', unidad: 'u', cantidad: 9, costo: 90, referencia: null },
      { fecha: '2026-11-27T18:00:00.000Z', tipo: 'Egreso', motivo: 'Venta', tipoItem: 'Producto', idItem: 1, item: 'Ensalada Cesar', unidad: 'u', cantidad: 3, costo: null, referencia: 'Venta de mostrador' },
    ];
    operaciones.existencias = [
      { tipoItem: 'Insumo', idItem: 1, existencia: 3 },
      { tipoItem: 'Producto', idItem: 1, existencia: 6 },
    ];
    const r = await request(app).get(`/api/reportes/inventario?${RANGO}`).set(admin).expect(200);
    // Lo gastado es la compra (75). La ensalada (90) se hizo con esa lechuga: no se paga
    // otra vez. Antes se sumaban las dos (165).
    expect(r.body.resumen).toEqual({ ingresos: 2, egresos: 2, gastado: 75, producido: 90, perdido: 0 });
    expect(r.body.compras.porItem).toEqual([{ item: 'Lechuga', tipo: 'Insumo', unidad: 'kg', cantidad: 5, total: 75, deCada100: 100 }]);
    // Se repone lo que se compra; la ensalada se prepara en la cocina.
    expect(r.body.reposicion.items.map((i: { item: string }) => i.item)).toEqual(['Lechuga']);
    expect(r.body.porItem).toEqual([
      { tipo: 'Insumo', item: 'Lechuga', unidad: 'kg', entradas: 5, salidas: 2, neto: 3, existencia: 3 },
      { tipo: 'Producto', item: 'Ensalada Cesar', unidad: 'u', entradas: 9, salidas: 3, neto: 6, existencia: 6 },
    ]);
    expect(r.body.movimientos.map((m: { motivo: string }) => m.motivo)).toContain('Venta');
  });

  it('el PDF no imprime miles de movimientos, y el correo trae lo más importante', async () => {
    const pocos = await request(app).get(`/api/reportes/inventario.pdf?${RANGO}`).set(admin).buffer().expect(200);
    const unMovimiento = operaciones.movimientos[0] as object;
    const antes = operaciones.movimientos;
    try {
      operaciones.movimientos = Array.from({ length: 3000 }, () => unMovimiento);
      const muchos = await request(app).get(`/api/reportes/inventario.pdf?${RANGO}`).set(admin).buffer().expect(200);
      // A la pantalla van los 1.000 más recientes; las cifras salen de los 3.000.
      const r = await request(app).get(`/api/reportes/inventario?${RANGO}`).set(admin).expect(200);
      expect(r.body.movimientos).toHaveLength(1000);
      expect(r.body).toMatchObject({ totalMovimientos: 3000, resumen: { gastado: 225000 } });
      expect(r.body).not.toHaveProperty('primera');
      const uno = await request(app).get(`/api/reportes/inventario?${RANGO}&idIngrediente=1`).set(admin).expect(200);
      expect(uno.body.movimientos).toHaveLength(3000);
      const paginas = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type \/Page\b(?!s)/g)!.length;
      expect(paginas(muchos.body)).toBeLessThanOrEqual(paginas(pocos.body) + 1);
      // Sin hojas en blanco: el número de página se escribía en una hoja aparte.
      expect(paginas(pocos.body)).toBe(1);
    } finally {
      operaciones.movimientos = antes;
    }

    await request(app).post('/api/reportes/inventario/enviar').set(admin)
      .send({ desde: '2026-11-20', hasta: '2026-11-30', para: 'gerencia@tecnologia.web' }).expect(200);
    expect(buzonLocal.at(-1)!.texto).toMatch(/Lo más importante:\n- /);
    expect(buzonLocal.at(-1)!.texto).toMatch(/Se gastaron Bs\s75 en compras/);
  });

  it('se filtra por un insumo o por un producto, no por los dos', async () => {
    await request(app).get(`/api/reportes/inventario?${RANGO}&idIngrediente=1`).set(admin).expect(200);
    expect(operaciones.consultas.at(-1)).toMatch(/idIngrediente=1/);
    await request(app).get(`/api/reportes/inventario?${RANGO}&idIngrediente=1&idProducto=1`).set(admin).expect(400);
  });

  it('si inventario no responde, lo dice en vez de mostrar cifras a medias', async () => {
    control.inventarioCaido = true;
    try {
      const r = await request(app).get(`/api/reportes/inventario?${RANGO}`).set(admin).expect(503);
      expect(r.body.error).toMatch(/ms-inventario/);
    } finally {
      control.inventarioCaido = false;
    }
  });
});
