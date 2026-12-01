import { fechaIsoLocal } from './formato';

export interface PeriodoRapido {
  nombre: string;
  desde: string;
  hasta: string;
}

/** El período con que se abren los reportes. */
export const PERIODO_INICIAL = '30 días';

/**
 * Los períodos que se eligen con un botón. Casi siempre se quiere uno de estos:
 * así no hace falta pensar en fechas.
 *
 * Los reportes se abren con los últimos 30 días y no con el mes en curso, que
 * en los primeros días del mes sale casi vacío.
 */
export function periodosRapidos(hoy = new Date()): PeriodoRapido[] {
  const [anio, mes, dia] = [hoy.getFullYear(), hoy.getMonth(), hoy.getDate()];
  const fecha = (a: number, m: number, d: number) => fechaIsoLocal(new Date(a, m, d));
  const hasta = fecha(anio, mes, dia);
  return [
    { nombre: 'Hoy', desde: hasta, hasta },
    { nombre: '7 días', desde: fecha(anio, mes, dia - 6), hasta },
    { nombre: PERIODO_INICIAL, desde: fecha(anio, mes, dia - 29), hasta },
    { nombre: 'Este mes', desde: fecha(anio, mes, 1), hasta },
    { nombre: 'Mes pasado', desde: fecha(anio, mes - 1, 1), hasta: fecha(anio, mes, 0) },
    { nombre: '3 meses', desde: fecha(anio, mes - 3, dia + 1), hasta },
    { nombre: '6 meses', desde: fecha(anio, mes - 6, dia + 1), hasta },
  ];
}
