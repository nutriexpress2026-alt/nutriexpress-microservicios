import { describe, it, expect } from 'vitest';
import {
  agruparEnElTiempo,
  carrera,
  deCada100,
  diaDe,
  esPorMes,
  principales,
  promedioPorDia,
  repartirEnCien,
  variacion,
} from '@/lib/series';

/**
 * Los cálculos de los gráficos de los reportes. Un gráfico que suma mal se ve
 * igual de bonito: por eso se prueban los números, no el dibujo.
 */

const ceros = { total: 0, ventas: 0 };

describe('agruparEnElTiempo', () => {
  it('suma por día y rellena con cero los días sin ventas', () => {
    const puntos = agruparEnElTiempo(
      '2026-11-01',
      '2026-11-04',
      [
        { dia: '2026-11-01', valores: { total: 10, ventas: 1 } },
        { dia: '2026-11-01', valores: { total: 5, ventas: 1 } },
        { dia: '2026-11-04', valores: { total: 7, ventas: 1 } },
      ],
      ceros,
    );

    expect(puntos.map((p) => p.clave)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04']);
    expect(puntos.map((p) => p.total)).toEqual([15, 0, 0, 7]);
    expect(puntos[0].ventas).toBe(2);
    expect(esPorMes(puntos)).toBe(false);
  });

  it('con un rango de más de dos meses agrupa por mes', () => {
    const puntos = agruparEnElTiempo(
      '2026-01-15',
      '2026-04-10',
      [
        { dia: '2026-01-20', valores: { total: 3, ventas: 1 } },
        { dia: '2026-03-02', valores: { total: 4, ventas: 1 } },
        { dia: '2026-03-30', valores: { total: 6, ventas: 1 } },
      ],
      ceros,
    );

    expect(esPorMes(puntos)).toBe(true);
    expect(puntos.map((p) => p.clave)).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
    expect(puntos.map((p) => p.total)).toEqual([3, 0, 10, 0]);
  });

  it('lo que cae fuera del rango no se dibuja', () => {
    const puntos = agruparEnElTiempo(
      '2026-11-01',
      '2026-11-02',
      [{ dia: '2026-11-09', valores: { total: 99, ventas: 1 } }],
      ceros,
    );

    expect(puntos.map((p) => p.total)).toEqual([0, 0]);
  });

  it('sin un rango válido usa el que cubren los datos', () => {
    const puntos = agruparEnElTiempo(
      '',
      '',
      [
        { dia: '2026-11-03', valores: { total: 1, ventas: 1 } },
        { dia: '2026-11-05', valores: { total: 2, ventas: 1 } },
      ],
      ceros,
    );

    expect(puntos.map((p) => p.clave)).toEqual(['2026-11-03', '2026-11-04', '2026-11-05']);
    expect(agruparEnElTiempo('', '', [], ceros)).toEqual([]);
  });
});

describe('diaDe', () => {
  it('deja igual un día suelto y pasa un instante al día local', () => {
    expect(diaDe('2026-11-25')).toBe('2026-11-25');
    const instante = new Date(2026, 10, 25, 22, 30); // 22:30 del 25, hora local
    expect(diaDe(instante.toISOString())).toBe('2026-11-25');
  });
});

const barras = (valores: number[]) => valores.map((valor, i) => ({ nombre: `P${i + 1}`, valor }));

describe('principales', () => {
  it('ordena de mayor a menor y dice aparte cuántos quedan y cuánto suman', () => {
    const { barras: primeras, resto } = principales(barras([1, 2, 3, 4, 5, 6]), 3);

    expect(primeras.map((b) => b.valor)).toEqual([6, 5, 4]);
    expect(resto).toEqual({ cuantos: 3, suma: 6 });
  });

  it('no deja afuera a uno solo: ocuparía lo mismo que la frase', () => {
    const { barras: primeras, resto } = principales(barras([1, 2, 3, 4]), 3);

    expect(primeras).toHaveLength(4);
    expect(resto).toBeNull();
  });
});

describe('variacion', () => {
  it('da el cambio en porcentaje, y nada si no hay con qué comparar', () => {
    expect(variacion(120, 100)).toBe(20);
    expect(variacion(75, 100)).toBe(-25);
    expect(variacion(50, 0)).toBeNull();
    expect(variacion(null, 100)).toBeNull();
    expect(variacion(50, undefined)).toBeNull();
  });
});

describe('promedioPorDia', () => {
  const dias = (...valores: number[]) =>
    valores.map((total, i) => ({ clave: `2026-11-${String(10 + i)}`, total }));
  const promedio = (puntos: ReturnType<typeof dias>, hoy = '2026-11-30') => promedioPorDia(puntos, (d) => d.total, hoy);

  it('no cuenta los días cerrados ni el de hoy, que está a medias', () => {
    expect(promedio(dias(100, 0, 50))).toBe(75);
    // Hoy es 12 y van Bs 5: no bajan lo normal de un día.
    expect(promedio(dias(100, 50, 5), '2026-11-12')).toBe(75);
  });

  it('con un solo día no hay promedio que dar', () => {
    expect(promedio(dias(100, 0))).toBeNull();
    expect(promedio([])).toBeNull();
  });
});

describe('deCada100', () => {
  it('redondea, y sin total da cero', () => {
    expect(deCada100(1, 3)).toBe(33);
    expect(deCada100(5, 0)).toBe(0);
  });
});

describe('carrera', () => {
  const octubre = {
    desde: '2026-10-01',
    hasta: '2026-10-04',
    dias: [
      { dia: '2026-10-01', total: 10 },
      { dia: '2026-10-03', total: 20 },
    ],
  };
  const noviembre = {
    desde: '2026-11-01',
    hasta: '2026-11-04',
    dias: [
      { dia: '2026-11-01', total: 15 },
      { dia: '2026-11-02', total: 5 },
    ],
  };

  it('suma día a día los dos períodos, el primero con el primero', () => {
    const puntos = carrera(noviembre, octubre, '2026-11-30');

    expect(puntos.map((p) => p.ahora)).toEqual([15, 20, 20, 20]);
    expect(puntos.map((p) => p.antes)).toEqual([10, 10, 30, 30]);
    expect(puntos[1].titulo).toBe('Día 2');
  });

  it('no dibuja los días que todavía no llegaron', () => {
    const puntos = carrera(noviembre, octubre, '2026-11-02');

    expect(puntos.map((p) => p.ahora)).toEqual([15, 20, undefined, undefined]);
    expect(puntos.map((p) => p.antes)).toEqual([10, 10, 30, 30]);
  });

  it('si un período es más largo, el otro queda vacío al final', () => {
    const puntos = carrera(noviembre, { ...octubre, hasta: '2026-10-05' }, '2026-11-30');

    expect(puntos).toHaveLength(5);
    expect(puntos[4]).toMatchObject({ ahora: undefined, antes: 30 });
  });
});

describe('repartirEnCien', () => {
  const suma = (valores: number[]) => valores.reduce((s, v) => s + v, 0);

  it('siempre reparte 100 cuadritos', () => {
    expect(repartirEnCien([1, 1, 1])).toEqual([34, 33, 33]);
    expect(suma(repartirEnCien([271, 4, 22]))).toBe(100);
  });

  it('lo que existe tiene al menos un cuadrito', () => {
    // 2 de 1.000 redondeado es cero, y no puede desaparecer del dibujo.
    expect(repartirEnCien([998, 2])).toEqual([99, 1]);
    expect(repartirEnCien([990, 4, 3, 2, 1])).toEqual([96, 1, 1, 1, 1]);
  });

  it('sin nada que repartir, todo es cero', () => {
    expect(repartirEnCien([0, 0])).toEqual([0, 0]);
    expect(repartirEnCien([5, 0])).toEqual([100, 0]);
  });
});
