/** Formato de moneda, fechas y cantidades. Boliviano y locale es-BO. */

export function formatearBs(monto: number): string {
  return new Intl.NumberFormat('es-BO', {
    style: 'currency',
    currency: 'BOB',
    minimumFractionDigits: 2,
  }).format(monto);
}

/**
 * «Bs 1.064», sin centavos, para leer de un vistazo en una frase o un gráfico.
 * Los importes chicos (el costo de una unidad) sí los llevan: «Bs 5,44».
 */
export function formatearBsCorto(monto: number): string {
  if (Math.abs(monto) < 20) return formatearBs(monto);
  return new Intl.NumberFormat('es-BO', {
    style: 'currency',
    currency: 'BOB',
    maximumFractionDigits: 0,
  }).format(monto);
}

export function formatearFecha(iso: string): string {
  return new Intl.DateTimeFormat('es-BO', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function formatearDia(iso: string): string {
  return new Intl.DateTimeFormat('es-BO', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));
}

/** Hoy en Bolivia, «AAAA-MM-DD» (lo que usa un `<input type="date">`). */
export function hoyEnBolivia(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());
}

/**
 * Años cumplidos a `hoy`: los años, menos uno si aún no llegó el cumpleaños.
 *
 * Es solo la vista previa del formulario de registro. La edad que se muestra
 * después la calcula la base (vista `cliente_con_edad` de ms-identidad), con la
 * misma regla.
 */
export function edadAl(nacimiento: string, hoy = hoyEnBolivia()): number {
  const anios = Number(hoy.slice(0, 4)) - Number(nacimiento.slice(0, 4));
  return hoy.slice(5) < nacimiento.slice(5) ? anios - 1 : anios;
}

/**
 * «15 de marzo de 2000», de una fecha sin hora («AAAA-MM-DD»).
 *
 * `formatearDia` no sirve aquí: lee «2000-03-15» como medianoche UTC, que en
 * Bolivia todavía es el 14.
 */
export function formatearFechaSinHora(fecha: string): string {
  return new Intl.DateTimeFormat('es-BO', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${fecha}T00:00:00Z`));
}

/**
 * Cantidades con hasta dos decimales, sin ceros de relleno.
 *
 * Los insumos se miden en fracciones —0,24 kg— y los productos en unidades
 * enteras; una sola función evita mostrar "3,00 u" donde basta con "3".
 */
export function formatearCantidad(valor: number): string {
  // Tres decimales: el gramo y el mililitro. Con dos, 0,125 kg se leía 0,13.
  return new Intl.NumberFormat('es-BO', { maximumFractionDigits: 3 }).format(valor);
}

/**
 * Una cantidad con su unidad, para leerla de un vistazo: «10 unidades» en vez de
 * «10 u», y «8,88 L» en vez de «8,881 L». Dos decimales, y no uno, para que las
 * restas que se ven en pantalla den bien. La cifra exacta está en las pantallas
 * de stock y de movimientos.
 */
export function formatearMedida(valor: number, unidad: string): string {
  const tamano = Math.abs(valor);
  const decimales = tamano > 0 && tamano < 0.1 ? 3 : 2;
  const cifra = new Intl.NumberFormat('es-BO', { maximumFractionDigits: decimales }).format(valor);
  if (unidad !== 'u') return `${cifra} ${unidad}`;
  return `${cifra} ${cifra === '1' ? 'unidad' : 'unidades'}`;
}

/** Antigüedad en palabras, para saber de un vistazo cuánto lleva algo esperando. */
export function tiempoTranscurrido(iso: string): string {
  const minutos = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutos < 1) return 'recién llegado';
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  return `hace ${Math.floor(horas / 24)} d`;
}

/**
 * Hace cuánto, con segundos: para lo que se renueva a cada rato, como la
 * posición del repartidor. «Hace 1 min» diría lo mismo de algo de hace 5
 * segundos que de hace 110.
 */
export function formatearAntiguedad(segundos: number): string {
  if (segundos < 10) return 'recién';
  if (segundos < 60) return `hace ${segundos} s`;
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return `hace ${minutos} min`;
  return `hace ${Math.floor(minutos / 60)} h`;
}

/** «12,5 %», con un decimal y coma, como el resto de los números. */
export function formatearPorcentaje(valor: number): string {
  const numero = new Intl.NumberFormat('es-BO', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(valor);
  return `${numero} %`;
}

/**
 * «2026-09-25»: el día de una fecha en la hora de quien mira.
 *
 * `toISOString` da el día de Greenwich, y pasadas las 20:00 en Bolivia ya es
 * el día siguiente: «las ventas de hoy» habrían sido las de mañana.
 */
export function fechaIsoLocal(fecha: Date = new Date()): string {
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`;
}
