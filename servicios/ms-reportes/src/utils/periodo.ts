import { diaLocal, limitesDelDia } from './fechas.js';

/**
 * El período con el que se compara un reporte (HU-28, HU-29, HU-30). Las fechas
 * son días del calendario («2026-11-01»): se calculan en UTC, sin horas de por
 * medio.
 */

const UN_DIA = 86_400_000;
const aFecha = (iso: string) => new Date(`${iso}T00:00:00Z`);
const aIso = (fecha: Date) => fecha.toISOString().slice(0, 10);
const ultimoDiaDelMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** Cuántos días tiene el rango, contando los dos extremos. */
export const diasDelRango = (desde: string, hasta: string) =>
  Math.round((aFecha(hasta).getTime() - aFecha(desde).getTime()) / UN_DIA) + 1;

/** El día siguiente (n = 1), o n días antes (n negativo). */
export const masDias = (iso: string, n: number) => aIso(new Date(aFecha(iso).getTime() + n * UN_DIA));

export interface Periodo {
  desde: string;
  hasta: string;
}

/**
 * El rango hasta hoy: los días que todavía no llegaron no son días sin ventas.
 * Nulo si el rango entero está en el futuro.
 */
export function hastaHoy(periodo: Periodo, hoy = diaLocal(new Date())): Periodo | null {
  if (periodo.desde > hoy) return null;
  return { desde: periodo.desde, hasta: periodo.hasta < hoy ? periodo.hasta : hoy };
}

/**
 * Con qué comparar, para que la comparación sea justa:
 *
 * - Un mes completo, con el mes anterior completo.
 * - Los primeros días de un mes, con **los mismos días** del mes anterior: del 1
 *   al 10 de noviembre contra del 1 al 10 de octubre, no contra octubre entero.
 * - Cualquier otro rango, con la misma cantidad de días justo antes.
 *
 * `etiqueta` completa la frase «en …»: «en octubre», «en los 7 días anteriores».
 */
export function periodoAnterior({ desde, hasta }: Periodo): Periodo & { etiqueta: string } {
  const inicio = aFecha(desde);
  const fin = aFecha(hasta);
  const dias = diasDelRango(desde, hasta);
  const mismoMes = inicio.getUTCFullYear() === fin.getUTCFullYear() && inicio.getUTCMonth() === fin.getUTCMonth();

  if (dias > 1 && inicio.getUTCDate() === 1 && mismoMes) {
    const completo = fin.getUTCDate() === ultimoDiaDelMes(fin.getUTCFullYear(), fin.getUTCMonth());
    const mesAnterior = new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() - 1, 1));
    const [anio, mes] = [mesAnterior.getUTCFullYear(), mesAnterior.getUTCMonth()];
    const ultimo = ultimoDiaDelMes(anio, mes);
    return {
      desde: aIso(mesAnterior),
      hasta: aIso(new Date(Date.UTC(anio, mes, completo ? ultimo : Math.min(fin.getUTCDate(), ultimo)))),
      etiqueta: completo ? MESES[mes] : `los mismos días de ${MESES[mes]}`,
    };
  }

  return {
    desde: masDias(desde, -dias),
    hasta: masDias(desde, -1),
    etiqueta: dias === 1 ? 'el día anterior' : `los ${dias} días anteriores`,
  };
}

/** En un período más largo, unas horas no cambian nada: decirlas sería ruido. */
const DIAS_PARA_DECIR_LA_HORA = 7;

/**
 * Con qué período se compara y hasta qué momento.
 *
 * Si el período incluye hoy, que todavía no terminó, el anterior se corta a esta
 * misma hora. Si no, a las 10 de la mañana «Hoy» diría que se vendió mucho menos
 * que ayer, todos los días. Nulo si el período entero está en el futuro.
 */
export function comparable(
  periodo: Periodo,
  ahora = new Date(),
): (Periodo & { etiqueta: string; corte: Date | undefined }) | null {
  const hoy = diaLocal(ahora);
  const real = hastaHoy(periodo, hoy);
  if (!real) return null;
  const anterior = periodoAnterior(real);
  if (real.hasta !== hoy) return { ...anterior, corte: undefined };

  const corte = limitesDelDia(anterior.hasta, false);
  corte.setHours(ahora.getHours(), ahora.getMinutes(), ahora.getSeconds(), ahora.getMilliseconds());
  const corto = diasDelRango(real.desde, real.hasta) <= DIAS_PARA_DECIR_LA_HORA;
  return { ...anterior, etiqueta: corto ? `${anterior.etiqueta} hasta esta hora` : anterior.etiqueta, corte };
}

/**
 * Los días del período que ya terminaron, para los promedios por día: hoy, a
 * medias, los bajaría. Nulo si todavía no terminó ninguno.
 */
export function diasTerminados(periodo: Periodo, hoy = diaLocal(new Date())): Periodo | null {
  const ayer = masDias(hoy, -1);
  return hastaHoy(periodo, ayer);
}
