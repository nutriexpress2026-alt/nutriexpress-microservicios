/**
 * Cálculos de los gráficos de los reportes: series en el tiempo, los que más
 * pesan, la comparación con el período anterior y el «de cada 100». Las
 * conclusiones (qué pasó y qué hacer) las calcula ms-reportes (analisis.ts).
 *
 * Son funciones puras (sin React) para poder probarlas solas: un gráfico que
 * dibuja mal los datos se ve bonito igual, y el error no lo nota nadie.
 */

import { fechaIsoLocal } from './formato';

/** Más días que esto ya no caben como columnas legibles: se agrupa por mes. */
export const MAXIMO_DIAS = 62;

/** Un período de una serie en el tiempo: el día o el mes y lo que sumó. */
export type PuntoTiempo<V extends Record<string, number>> = V & {
  /** «2026-11-25» o «2026-11». */
  clave: string;
  /** Corta, para el eje: «25 nov» o «nov 26». */
  etiqueta: string;
  /** Larga, para el recuadro al pasar el ratón: «martes, 25 de noviembre». */
  etiquetaLarga: string;
};

/** «2026-11-25» como fecha local (`new Date('2026-11-25')` sería medianoche de Greenwich). */
function diaLocal(iso: string): Date {
  const [anio, mes, dia] = iso.slice(0, 10).split('-').map(Number);
  return new Date(anio, mes - 1, dia);
}

const esDia = (texto: string) => /^\d{4}-\d{2}-\d{2}$/.test(texto);

/**
 * El día de un registro en la hora de quien mira. Acepta un día suelto
 * («2026-11-25», como lo manda ms-reportes en `porDia`) o un instante completo
 * («2026-11-26T01:30:00Z», que en Bolivia todavía es el 25).
 */
export function diaDe(fecha: string): string {
  return esDia(fecha) ? fecha : fechaIsoLocal(new Date(fecha));
}

const formatoDia = new Intl.DateTimeFormat('es-BO', { day: 'numeric', month: 'short' });
const formatoDiaLargo = new Intl.DateTimeFormat('es-BO', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const formatoMes = new Intl.DateTimeFormat('es-BO', { month: 'short', year: '2-digit' });
const formatoMesLargo = new Intl.DateTimeFormat('es-BO', { month: 'long', year: 'numeric' });

/**
 * Suma los registros por día (o por mes, si el rango pasa de `MAXIMO_DIAS`) y
 * rellena con ceros los períodos sin movimiento.
 *
 * Los ceros importan: sin ellos, un gráfico con ventas el lunes y el viernes
 * pone las dos columnas juntas y parece que se vendió todos los días.
 */
export function agruparEnElTiempo<V extends Record<string, number>>(
  desde: string,
  hasta: string,
  registros: { dia: string; valores: Partial<V> }[],
  ceros: V,
): PuntoTiempo<V>[] {
  let inicio = esDia(desde) ? diaLocal(desde) : null;
  let fin = esDia(hasta) ? diaLocal(hasta) : null;

  // Sin un rango válido, el que cubren los datos.
  if (!inicio || !fin || inicio > fin) {
    const dias = registros.map((r) => r.dia).filter(esDia).sort();
    if (dias.length === 0) return [];
    inicio = diaLocal(dias[0]);
    fin = diaLocal(dias[dias.length - 1]);
  }

  const totalDias = Math.round((fin.getTime() - inicio.getTime()) / 86_400_000) + 1;
  const porMes = totalDias > MAXIMO_DIAS;
  const claveDe = (dia: string) => (porMes ? dia.slice(0, 7) : dia);

  const puntos = new Map<string, PuntoTiempo<V>>();
  const cursor = new Date(inicio);
  while (cursor <= fin) {
    const dia = fechaIsoLocal(cursor);
    const clave = claveDe(dia);
    if (!puntos.has(clave)) {
      puntos.set(clave, {
        ...ceros,
        clave,
        etiqueta: porMes ? formatoMes.format(cursor) : formatoDia.format(cursor),
        etiquetaLarga: porMes ? formatoMesLargo.format(cursor) : formatoDiaLargo.format(cursor),
      });
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  for (const { dia, valores } of registros) {
    // Fuera del rango no se dibuja: el eje es el período que se consultó.
    const punto = puntos.get(claveDe(dia));
    if (!punto) continue;
    for (const [nombre, valor] of Object.entries(valores) as [keyof V & string, number][]) {
      (punto as Record<string, number>)[nombre] += valor ?? 0;
    }
  }

  return [...puntos.values()];
}

/** Si la serie quedó agrupada por mes (el rango pasó de `MAXIMO_DIAS`). */
export const esPorMes = (puntos: { clave: string }[]) => puntos[0]?.clave.length === 7;

/** «1 venta», «1.018 ventas». */
export const plural = (n: number, uno: string, varios: string) =>
  `${n.toLocaleString('es-BO', { useGrouping: 'always' })} ${n === 1 ? uno : varios}`;

/** Una barra de una lista: un producto, un insumo, un vendedor. */
export interface BarraRanking {
  nombre: string;
  valor: number;
  /** Lo que se dice debajo del nombre («12 unidades»). */
  detalle?: string;
}

/**
 * Los que más pesan y, aparte, cuántos quedan y cuánto suman.
 *
 * No se dibuja una barra «Otros»: la suma de quince productos chicos es más
 * grande que el primero, y la barra más alta terminaba siendo la que no dice
 * nada. Va escrita debajo del gráfico; cada uno está en la tabla.
 */
export function principales(
  barras: BarraRanking[],
  maximo = 8,
): { barras: BarraRanking[]; resto: { cuantos: number; suma: number } | null } {
  const ordenadas = [...barras].sort((a, b) => b.valor - a.valor);
  // Uno solo afuera ocupa lo mismo que la frase que lo reemplaza.
  if (ordenadas.length <= maximo + 1) return { barras: ordenadas, resto: null };
  const afuera = ordenadas.slice(maximo);
  return {
    barras: ordenadas.slice(0, maximo),
    resto: { cuantos: afuera.length, suma: Math.round(afuera.reduce((s, b) => s + b.valor, 0) * 100) / 100 },
  };
}

/** Cuánto cambió, en porcentaje. Nulo si no hay con qué comparar. */
export function variacion(actual: number | null, anterior: number | null | undefined): number | null {
  if (actual === null || anterior === null || anterior === undefined || anterior <= 0) return null;
  return Math.round(((actual - anterior) / anterior) * 1000) / 10;
}

/**
 * Lo normal de un día: el promedio de los días que tuvieron movimiento. No lo
 * bajan los días cerrados, los que todavía no llegaron ni el de hoy, que está a
 * medias.
 */
export function promedioPorDia<P extends { clave: string }>(
  puntos: P[],
  valor: (punto: P) => number,
  hoy = fechaIsoLocal(),
): number | null {
  const conMovimiento = puntos
    .filter((p) => p.clave < hoy)
    .map(valor)
    .filter((v) => v > 0);
  if (conMovimiento.length < 2) return null;
  return Math.round((conMovimiento.reduce((s, v) => s + v, 0) / conMovimiento.length) * 100) / 100;
}

/** Cuántos de cada 100: «18 de cada 100». */
export const deCada100 = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 100) : 0);

/* ------------------------------------------------------------------ */
/* Este período contra el anterior                                     */
/* ------------------------------------------------------------------ */

export interface PuntoCarrera {
  /** El día de este período, para el eje: «25 nov». */
  etiqueta: string;
  /** «Día 3». */
  titulo: string;
  /** Lo acumulado hasta ese día en este período. Vacío después de hoy. */
  ahora?: number;
  /** Lo acumulado hasta el mismo día del período anterior. */
  antes?: number;
}

/**
 * Lo vendido acumulado, día por día, de los dos períodos a la vez: el día 1 con
 * el día 1, el 2 con el 2. Así se ve si va adelante o atrás, como en una carrera.
 */
export function carrera(
  ahora: { desde: string; hasta: string; dias: { dia: string; total: number }[] },
  antes: { desde: string; hasta: string; dias: { dia: string; total: number }[] },
  hoy = fechaIsoLocal(),
): PuntoCarrera[] {
  const acumulada = (p: typeof ahora) => {
    const porDia = new Map(p.dias.map((d) => [d.dia, d.total]));
    const serie: { dia: string; suma: number }[] = [];
    let suma = 0;
    for (const cursor = diaLocal(p.desde); cursor <= diaLocal(p.hasta); cursor.setDate(cursor.getDate() + 1)) {
      const dia = fechaIsoLocal(cursor);
      suma += porDia.get(dia) ?? 0;
      serie.push({ dia, suma: Math.round(suma * 100) / 100 });
    }
    return serie;
  };
  const [a, b] = [acumulada(ahora), acumulada(antes)];
  return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => ({
    etiqueta: a[i] ? formatoDia.format(diaLocal(a[i].dia)) : `día ${i + 1}`,
    titulo: `Día ${i + 1}`,
    // Los días que no llegaron no se dibujan: la línea quedaría plana, como si no se vendiera.
    ahora: a[i] && a[i].dia <= hoy ? a[i].suma : undefined,
    antes: b[i]?.suma,
  }));
}

/* ------------------------------------------------------------------ */
/* De cada 100                                                         */
/* ------------------------------------------------------------------ */

/**
 * Reparte 100 cuadritos entre las partes. Se redondea por los restos más
 * grandes, para que siempre sumen 100, y lo que existe tiene al menos uno:
 * que haya 2 pedidos sin entregar de 300 no puede desaparecer del dibujo.
 */
export function repartirEnCien(valores: number[]): number[] {
  const total = valores.reduce((s, v) => s + v, 0);
  if (total <= 0) return valores.map(() => 0);
  const exactos = valores.map((v) => (v / total) * 100);
  const partes = exactos.map((v, i) => (valores[i] > 0 ? Math.max(Math.floor(v), 1) : 0));
  let faltan = 100 - partes.reduce((s, v) => s + v, 0);
  const porResto = exactos.map((v, i) => ({ i, resto: v - Math.floor(v) })).filter(({ i }) => valores[i] > 0);
  porResto.sort((x, y) => y.resto - x.resto);
  for (let k = 0; faltan > 0; k = (k + 1) % porResto.length, faltan -= 1) partes[porResto[k].i] += 1;
  // Los que recibieron uno de más se lo quitan a la parte más grande.
  while (faltan < 0) {
    partes[partes.indexOf(Math.max(...partes))] -= 1;
    faltan += 1;
  }
  return partes;
}
