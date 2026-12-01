import type {
  CancelacionDTO,
  ComprasDTO,
  CostoDeProductoDTO,
  DiaSemanaDTO,
  EstadoReposicion,
  GrupoProducto,
  HallazgoDTO,
  HoraDTO,
  LineaCorridaDTO,
  LineaMovimientoReporteDTO,
  LineaProductoReporteDTO,
  PerdidasDeInventarioDTO,
  PerdidasDeProduccionDTO,
  ProductoEnGrupoDTO,
  ReposicionDTO,
  ReporteInventarioDTO,
  ReportePedidosDTO,
  ReporteProduccionDTO,
  ReporteVentasDTO,
  TiemposDeEntregaDTO,
  TonoHallazgo,
} from '../dtos/reporte.dto.js';
import { bolivianos, dosDecimales } from '../utils/dinero.js';
import { diaLocal } from '../utils/fechas.js';
import { diasDelRango, diasTerminados, hastaHoy, masDias, type Periodo } from '../utils/periodo.js';

/**
 * Lo que los reportes **concluyen** de sus datos (HU-28, HU-29, HU-30): las
 * respuestas en palabras simples y qué se puede hacer con cada una.
 *
 * Los leen personas que deciden en el negocio y no tienen por qué saber de
 * estadística. Por eso:
 *
 * - Se calculan **en el servidor**: la pantalla, el PDF y el correo dicen lo mismo.
 * - Se habla de bolivianos, unidades y «de cada 100», no de medianas ni márgenes.
 * - Una conclusión sale solo si los datos alcanzan. Con cuatro entregas no se
 *   dice qué tiempo se puede prometer.
 *
 * Son funciones puras: se prueban solas (tests/analisis.test.ts). Los límites
 * («se pierde mucho», «alcanza para poco») son criterios de este sistema, no
 * reglas contables: están todos juntos en `CRITERIOS`, y la pantalla los explica.
 */
export const CRITERIOS = {
  /** Menos que esto (en %) es «casi igual». */
  cambioNotable: 3,
  /** Una caída de este % o más es una mala noticia; antes, solo un aviso. */
  caidaFuerte: 10,
  /** Para hablar de días de la semana u ordenar el menú: al menos dos semanas. */
  diasMinimos: 14,
  /** De cada 100 pedidos cancelados: hasta aquí es poco; desde `mucho`, es grave. */
  cancelados: { poco: 5, mucho: 10 },
  /** De cada 100 unidades preparadas que se pierden. */
  mermaProduccion: { poco: 2, mucho: 5 },
  /** De cada 100 bolivianos de compras que se pierden. */
  mermaInventario: { poco: 3, mucho: 8 },
  /** Un costo que sube (o baja) este % o más se avisa. */
  cambioDeCosto: 5,
  /** Días que alcanza un insumo: hasta cuándo es urgente, pronto, y desde cuándo sobra. */
  reposicion: { urgente: 2, pronto: 7, sobra: 45 },
  /** Entregas a tiempo para recomendar una promesa: 90 de cada 100. */
  promesa: 90,
  /** Entregas mínimas para hablar de tiempos, y de las diferencias entre repartidores. */
  entregasMinimas: { tiempos: 5, porRepartidor: 10 },
};

/* ------------------------------------------------------------------ */
/* Palabras                                                            */
/* ------------------------------------------------------------------ */

const entero = (n: number) => Math.round(n).toLocaleString('es-BO');
const decimal = (n: number) => n.toLocaleString('es-BO', { maximumFractionDigits: 1 });

/** En una frase, sin centavos: «Bs 23.388». Los importes chicos sí los llevan. */
export const bs = (monto: number) => (Math.abs(monto) < 20 ? bolivianos(monto) : `Bs ${entero(monto)}`);

export const plural = (n: number, uno: string, varios: string) => `${entero(n)} ${n === 1 ? uno : varios}`;

/** «Pollo, Palta y 3 más». */
export function lista(nombres: string[], maximo = 3): string {
  const visibles = nombres.slice(0, maximo);
  const resto = nombres.length - visibles.length;
  const todos = resto > 0 ? [...visibles, `${resto} más`] : visibles;
  return todos.length < 2 ? (todos[0] ?? '') : `${todos.slice(0, -1).join(', ')} y ${todos.at(-1)}`;
}

/** Cuánto cambió, en porcentaje. Nulo si no hay con qué comparar. */
export function cambio(actual: number | null, anterior: number | null): number | null {
  if (actual === null || anterior === null || anterior <= 0) return null;
  return Math.round(((actual - anterior) / anterior) * 1000) / 10;
}

const porcentaje = (parte: number, total: number) => (total > 0 ? (parte / total) * 100 : 0);

/** «14 de cada 100», o «menos de 1 de cada 100» cuando es muy poco. */
export function deCada100(valor: number): string {
  if (valor > 0 && valor < 1) return 'menos de 1 de cada 100';
  return `${Math.round(valor)} de cada 100`;
}

const conMayuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/**
 * Las conclusiones que se muestran: la primera (cómo fue el período) siempre
 * arriba; después las malas, las de atención y las demás. Más de cinco ya no
 * son «lo más importante».
 */
const PESO: Record<TonoHallazgo, number> = { mal: 0, atencion: 1, bien: 2, dato: 3 };
function elegir(primero: HallazgoDTO | null, otros: (HallazgoDTO | null)[], maximo = 5): HallazgoDTO[] {
  const resto = otros.filter((h): h is HallazgoDTO => h !== null).sort((a, b) => PESO[a.tono] - PESO[b.tono]);
  return [...(primero ? [primero] : []), ...resto].slice(0, maximo);
}

/* ------------------------------------------------------------------ */
/* Cuándo: días de la semana y horas                                   */
/* ------------------------------------------------------------------ */

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const enPlural = (dia: string) => (/s$/.test(dia) ? dia.toLowerCase() : `${dia.toLowerCase()}s`);

/**
 * El promedio de cada día de la semana. Promedio y no suma: un mes puede tener
 * cinco sábados y cuatro lunes. Se divide entre cuántos de ese día **ya
 * terminaron**, con ventas o sin ellas: hoy, a medias, haría parecer flojo ese
 * día de la semana. Vacío si el período es muy corto para decirlo.
 */
export function porDiaDeLaSemana(
  periodo: Periodo,
  dias: { dia: string; total: number; cantidad: number }[],
  hoy?: string,
): DiaSemanaDTO[] {
  const real = diasTerminados(periodo, hoy);
  if (!real || diasDelRango(real.desde, real.hasta) < CRITERIOS.diasMinimos) return [];
  const indice = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  const suma = DIAS.map((dia) => ({ dia, veces: 0, total: 0, cantidad: 0 }));
  for (let dia = real.desde; dia <= real.hasta; dia = masDias(dia, 1)) suma[indice(dia)].veces += 1;
  for (const d of dias) {
    if (d.dia < real.desde || d.dia > real.hasta) continue;
    const s = suma[indice(d.dia)];
    s.total += d.total;
    s.cantidad += d.cantidad;
  }
  return suma.map((s) => ({
    dia: s.dia,
    veces: s.veces,
    total: dosDecimales(s.total / s.veces),
    cantidad: Math.round((s.cantidad / s.veces) * 10) / 10,
  }));
}

/** Lo que pasó en cada hora, de la primera a la última con movimiento (sin saltos). */
export function porHora(registros: { fecha: Date; total: number }[]): HoraDTO[] {
  const horas = Array.from({ length: 24 }, (_, hora) => ({ hora, cantidad: 0, total: 0 }));
  for (const r of registros) {
    const h = horas[r.fecha.getHours()];
    h.cantidad += 1;
    h.total = dosDecimales(h.total + r.total);
  }
  const primera = horas.findIndex((h) => h.cantidad > 0);
  if (primera < 0) return [];
  return horas.slice(primera, horas.findLastIndex((h) => h.cantidad > 0) + 1);
}

/** Las tres horas seguidas con más movimiento y qué parte del total hacen. */
export function mejorTramo(horas: HoraDTO[], ancho = 3): { desde: number; hasta: number; parte: number } | null {
  const total = horas.reduce((s, h) => s + h.cantidad, 0);
  if (horas.length <= ancho || total < 30) return null;
  let mejor = { desde: 0, hasta: 0, parte: -1 };
  for (let i = 0; i + ancho <= horas.length; i += 1) {
    const parte = porcentaje(horas.slice(i, i + ancho).reduce((s, h) => s + h.cantidad, 0), total);
    if (parte > mejor.parte) mejor = { desde: horas[i].hora, hasta: horas[i].hora + ancho, parte };
  }
  return mejor;
}

/** El día más fuerte, el más flojo (de los que tuvieron movimiento) y la mejor franja horaria. */
function cuandoHayMas(
  semana: DiaSemanaDTO[],
  horas: HoraDTO[],
  { medida, formato, verbo, enDetalle, accion }: {
    medida: 'total' | 'cantidad';
    formato: (v: number) => string;
    /** «es cuando más se vende». */
    verbo: string;
    /** «Los jueves se venden Bs 1.064». */
    enDetalle: string;
    accion: string;
  },
): HallazgoDTO | null {
  const abiertos = semana.filter((d) => d[medida] > 0).sort((a, b) => b[medida] - a[medida]);
  const mejor = abiertos[0];
  const peor = abiertos.at(-1);
  const hayDia = abiertos.length >= 3 && mejor && peor && mejor[medida] >= peor[medida] * 1.2;
  const tramo = mejorTramo(horas);
  if (!hayDia && !tramo) return null;

  const cuando = [
    hayDia ? `Los ${enPlural(mejor.dia)}` : null,
    tramo ? `${hayDia ? 'entre' : 'Entre'} las ${tramo.desde}:00 y las ${tramo.hasta}:00` : null,
  ].filter(Boolean);
  return {
    tono: 'dato',
    titulo: `${cuando.join(' y ')} es cuando más se ${verbo}`,
    detalle: [
      hayDia
        ? `Los ${enPlural(mejor.dia)} ${enDetalle} ${formato(mejor[medida])} en promedio; los ${enPlural(peor.dia)}, ${formato(peor[medida])}.`
        : null,
      tramo ? `En esas tres horas se hace el ${Math.round(tramo.parte)} % del total.` : null,
    ]
      .filter(Boolean)
      .join(' '),
    accion,
  };
}

/* ------------------------------------------------------------------ */
/* Productos: los que sostienen las ventas y qué hacer con cada uno    */
/* ------------------------------------------------------------------ */

/**
 * Los productos en cuatro grupos según **cuánto se venden** y **cuánto deja cada
 * unidad** (ingeniería de menú, de Kasavana y Smith): cuidar, revisar el precio,
 * promocionar o replantear.
 *
 * Se vende «mucho» desde el 70 % del promedio de unidades por producto, y deja
 * «mucho» desde la ganancia promedio por unidad vendida. Con pocos productos,
 * pocas ventas o pocos días no se clasifica: sería adivinar.
 */
export function agruparProductos(
  periodo: Periodo,
  productos: LineaProductoReporteDTO[],
  hoy?: string,
): ProductoEnGrupoDTO[] {
  const real = hastaHoy(periodo, hoy);
  const conCosto = productos.filter((p) => p.ganancia !== null && p.unidades > p.unidadesSinCosto);
  const vendidas = (p: LineaProductoReporteDTO) => p.unidades - p.unidadesSinCosto;
  const unidades = conCosto.reduce((s, p) => s + vendidas(p), 0);
  if (!real || diasDelRango(real.desde, real.hasta) < CRITERIOS.diasMinimos || conCosto.length < 4 || unidades < 40) return [];

  const ganancia = conCosto.reduce((s, p) => s + (p.ganancia ?? 0), 0);
  const minimoUnidades = (unidades / conCosto.length) * 0.7;
  const promedioPorUnidad = ganancia / unidades;

  return conCosto
    .map((p) => {
      const porUnidad = (p.ganancia ?? 0) / vendidas(p);
      const seVende = p.unidades >= minimoUnidades;
      const deja = porUnidad >= promedioPorUnidad;
      const grupo: GrupoProducto = seVende ? (deja ? 'cuidar' : 'precio') : deja ? 'promocionar' : 'replantear';
      return {
        idProducto: p.idProducto,
        nombre: p.nombre,
        unidades: p.unidades,
        ganancia: p.ganancia ?? 0,
        gananciaPorUnidad: dosDecimales(porUnidad),
        grupo,
      };
    })
    .sort((a, b) => b.ganancia - a.ganancia);
}

/** Cuántos productos, de los que más se cobran, hacen la mitad de lo vendido. */
function losQueHacenLaMitad(productos: LineaProductoReporteDTO[]): LineaProductoReporteDTO[] {
  const total = productos.reduce((s, p) => s + p.importe, 0);
  if (productos.length < 4 || total <= 0) return [];
  const mitad: LineaProductoReporteDTO[] = [];
  let suma = 0;
  for (const p of [...productos].sort((a, b) => b.importe - a.importe)) {
    if (suma >= total / 2) break;
    mitad.push(p);
    suma += p.importe;
  }
  return mitad;
}

function hallazgosDeProductos(productos: LineaProductoReporteDTO[], grupos: ProductoEnGrupoDTO[]): (HallazgoDTO | null)[] {
  const conPerdida = productos.filter((p) => (p.ganancia ?? 0) < 0);
  const mitad = losQueHacenLaMitad(productos);
  const replantear = grupos.filter((g) => g.grupo === 'replantear');
  return [
    conPerdida.length
      ? {
          tono: 'mal',
          titulo:
            conPerdida.length === 1
              ? `${conPerdida[0].nombre} se vende por menos de lo que cuesta`
              : `${entero(conPerdida.length)} productos se venden por menos de lo que cuestan`,
          detalle: `${conPerdida.length > 1 ? `${lista(conPerdida.map((p) => p.nombre))}. ` : ''}Así se perdieron ${bs(
            -conPerdida.reduce((s, p) => s + (p.ganancia ?? 0), 0),
          )} en el período.`,
          accion: 'Suba su precio o revise cuánto cuesta prepararlo.',
        }
      : null,
    mitad.length
      ? {
          tono: 'dato',
          titulo: `${entero(mitad.length)} de ${entero(productos.length)} productos hacen la mitad de las ventas`,
          detalle: `${lista(mitad.map((p) => p.nombre), 5)}.`,
          accion: 'Que nunca falten: son los que sostienen las ventas.',
        }
      : null,
    replantear.length
      ? {
          tono: 'atencion',
          titulo: `${plural(replantear.length, 'producto se vende poco y deja poco', 'productos se venden poco y dejan poco')}`,
          detalle: `${lista(replantear.map((p) => p.nombre))}.`,
          accion:
            replantear.length === 1
              ? 'Decida si conviene mejorarlo, ofrecerlo en combo o sacarlo del menú.'
              : 'Decida si conviene mejorarlos, ofrecerlos en combo o sacarlos del menú.',
        }
      : null,
  ];
}

/* ------------------------------------------------------------------ */
/* HU-28 · Ventas                                                      */
/* ------------------------------------------------------------------ */

type SinAnalisis<R> = Omit<R, 'hallazgos'>;

/** Cómo fue el dinero frente al período anterior, y por qué. */
function tendencia(d: {
  que: string;
  actual: number;
  anterior: { valor: number; etiqueta: string } | null;
  porque?: string;
  siBaja: string;
}): HallazgoDTO | null {
  const c = d.anterior ? cambio(d.actual, d.anterior.valor) : null;
  if (c === null || !d.anterior) return null;
  const comparado = `Fueron ${bs(d.actual)}, y ${bs(d.anterior.valor)} en ${d.anterior.etiqueta}.`;
  const detalle = d.porque ? `${comparado} ${d.porque}` : comparado;
  if (Math.abs(c) < CRITERIOS.cambioNotable) {
    return { tono: 'dato', titulo: `${d.que} se mantienen casi igual`, detalle, accion: null };
  }
  return c > 0
    ? { tono: 'bien', titulo: `${d.que} subieron ${decimal(c)} %`, detalle, accion: 'Vea abajo qué días y qué productos empujaron la subida, para repetirlo.' }
    : { tono: -c >= CRITERIOS.caidaFuerte ? 'mal' : 'atencion', titulo: `${d.que} bajaron ${decimal(-c)} %`, detalle, accion: d.siBaja };
}

const NOMBRES_MES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/**
 * Para períodos largos, sin otro igual de largo con qué comparar: el primer mes
 * contra el último, **por día**, para que un mes a medias no parezca una caída.
 * Solo con tres meses o más, y si el primero y el último tienen 10 días o más.
 */
export function evolucionMensual(
  que: string,
  verbo: string,
  periodo: Periodo,
  dias: { dia: string; total: number }[],
  hoy?: string,
): HallazgoDTO | null {
  const real = hastaHoy(periodo, hoy);
  if (!real) return null;
  const meses = new Map<string, { dias: number; total: number }>();
  for (let dia = real.desde; dia <= real.hasta; dia = masDias(dia, 1)) {
    const mes = meses.get(dia.slice(0, 7)) ?? { dias: 0, total: 0 };
    mes.dias += 1;
    meses.set(dia.slice(0, 7), mes);
  }
  for (const d of dias) {
    const mes = meses.get(d.dia.slice(0, 7));
    if (mes) mes.total += d.total;
  }
  const lista = [...meses];
  const [primero, ultimo] = [lista[0], lista[lista.length - 1]];
  if (lista.length < 3 || primero[1].dias < 10 || ultimo[1].dias < 10) return null;

  const nombre = (clave: string) => NOMBRES_MES[Number(clave.slice(5)) - 1];
  const [antes, ahora] = [primero[1].total / primero[1].dias, ultimo[1].total / ultimo[1].dias];
  const c = cambio(ahora, antes);
  if (c === null) return null;
  const detalle = `En ${nombre(primero[0])} ${verbo} ${bs(antes)} por día; en ${nombre(ultimo[0])}, ${bs(ahora)}.`;
  if (Math.abs(c) < CRITERIOS.cambioNotable) {
    return { tono: 'dato', titulo: `${que} están casi igual que en ${nombre(primero[0])}`, detalle, accion: null };
  }
  return c > 0
    ? { tono: 'bien', titulo: `${que} crecieron ${decimal(c)} % desde ${nombre(primero[0])}`, detalle, accion: 'Asegúrese de que la cocina, el personal y las compras crezcan al mismo ritmo.' }
    : { tono: -c >= CRITERIOS.caidaFuerte ? 'mal' : 'atencion', titulo: `${que} bajaron ${decimal(-c)} % desde ${nombre(primero[0])}`, detalle, accion: 'Vea abajo desde qué mes bajaron y qué cambió en ese momento.' };
}

export function hallazgosDeVentas(r: SinAnalisis<ReporteVentasDTO>): HallazgoDTO[] {
  const antes = r.comparacion?.resumen ?? null;
  const cVentas = cambio(r.resumen.cantidadVentas, antes?.cantidadVentas ?? null);
  const cTicket = cambio(r.resumen.ticketPromedio, antes?.ticketPromedio ?? null);
  const masMenos = (c: number) => `${decimal(Math.abs(c))} % ${c > 0 ? 'más' : 'menos'}`;
  const casiIgual = (c: number) => Math.abs(c) < CRITERIOS.cambioNotable;
  const porque =
    cVentas === null || cTicket === null || (casiIgual(cVentas) && casiIgual(cTicket))
      ? undefined
      : `${casiIgual(cVentas) ? 'Hubo casi la misma cantidad de ventas' : `Hubo ${masMenos(cVentas)} ventas`} y en cada una se gastó ${
          casiIgual(cTicket) ? 'casi lo mismo' : masMenos(cTicket)
        }.`;

  const { margen, ganancia } = r.resumen;
  const registradas = r.resumen.cantidadVentas + r.anuladas.cantidad;
  const pctAnuladas = porcentaje(r.anuladas.cantidad, registradas);

  return elegir(
    tendencia({
      que: 'Las ventas',
      actual: r.resumen.total,
      anterior: r.comparacion ? { valor: r.comparacion.resumen.total, etiqueta: r.comparacion.etiqueta } : null,
      porque,
      siBaja:
        cTicket !== null && cVentas !== null && cTicket < cVentas
          ? 'Ofrezca combos o un acompañamiento: en cada venta se gasta menos que antes.'
          : 'Vea abajo qué días y productos bajaron, y si faltó alguno.',
    }) ?? evolucionMensual('Las ventas', 'se vendían', r, r.porDia),
    [
      ...hallazgosDeProductos(r.porProducto, r.grupos),
      margen !== null && ganancia !== null && ganancia >= 0
        ? {
            tono: 'dato',
            titulo: `De cada Bs 100 vendidos quedan Bs ${entero(margen)}`,
            detalle: `Después de pagar lo que costó lo vendido quedaron ${bs(ganancia)}. De ahí salen los sueldos, el alquiler y los servicios, que el sistema no registra.`,
            accion: null,
          }
        : null,
      cuandoHayMas(r.semana, r.porHora, {
        medida: 'total',
        formato: bs,
        verbo: 'vende',
        enDetalle: 'se venden',
        accion: 'Tenga más personal y productos listos en esos momentos. Para los flojos, pruebe una promoción.',
      }),
      pctAnuladas >= 5
        ? {
            tono: 'atencion',
            titulo: `Se anularon ${deCada100(pctAnuladas)} ventas`,
            detalle: `Fueron ${plural(r.anuladas.cantidad, 'venta', 'ventas')} por ${bs(r.anuladas.total)}.`,
            accion: 'Revise los motivos en el historial de ventas.',
          }
        : null,
    ],
  );
}

/* ------------------------------------------------------------------ */
/* HU-29 · Pedidos                                                     */
/* ------------------------------------------------------------------ */

/** Los motivos con que ms-pedidos cancela, en palabras, y qué hacer con cada uno. */
const MOTIVOS: Record<string, { etiqueta: string; frase: string; accion: string }> = {
  Cliente: {
    etiqueta: 'Lo canceló el cliente',
    frase: 'el cliente lo canceló',
    accion: 'Avise cuánto va a tardar el pedido y confírmelo apenas entra.',
  },
  'Sin pago': {
    etiqueta: 'No se pagó a tiempo',
    frase: 'no se pagó a tiempo',
    accion: 'Recuerde al cliente que puede pagar en efectivo al recibir si tiene problemas con el QR o la tarjeta.',
  },
  'No entregado': {
    etiqueta: 'No se pudo entregar',
    frase: 'no se pudo entregar',
    accion: 'Confirme la dirección y el teléfono antes de que salga el repartidor.',
  },
};
const SIN_MOTIVO = { etiqueta: 'Sin motivo registrado', frase: 'sin motivo registrado', accion: 'Pida que se anote siempre el motivo.' };

export function cancelaciones(pedidos: { estado: string; motivo: string | null; total: number }[]): CancelacionDTO[] {
  const mapa = new Map<string, CancelacionDTO>();
  for (const p of pedidos) {
    if (p.estado !== 'Cancelado') continue;
    const { etiqueta } = MOTIVOS[p.motivo ?? ''] ?? SIN_MOTIVO;
    const c = mapa.get(etiqueta) ?? { motivo: p.motivo, etiqueta, cantidad: 0, total: 0 };
    c.cantidad += 1;
    c.total = dosDecimales(c.total + p.total);
    mapa.set(etiqueta, c);
  }
  return [...mapa.values()].sort((a, b) => b.cantidad - a.cantidad);
}

/** Los tramos en que se leen los tiempos de entrega, en minutos. */
const TRAMOS: { hasta: number; etiqueta: string }[] = [
  { hasta: 30, etiqueta: 'Hasta 30 min' },
  { hasta: 45, etiqueta: '31 a 45 min' },
  { hasta: 60, etiqueta: '46 a 60 min' },
  { hasta: Infinity, etiqueta: 'Más de 1 hora' },
];

/**
 * Cuánto tardan las entregas y qué tiempo se puede prometer.
 *
 * `mitad`: la mitad de los pedidos llega en ese tiempo o menos (la mediana, que
 * una entrega de dos horas no distorsiona). `nueveDeDiez`: 9 de cada 10.
 * `recomendada`: el menor tiempo, de 10 en 10 minutos, que se cumple con 90 de
 * cada 100 pedidos. Nulo si hay muy pocas entregas para decirlo.
 */
export function tiemposDeEntrega(minutos: number[]): TiemposDeEntregaDTO | null {
  const n = minutos.length;
  if (n < CRITERIOS.entregasMinimas.tiempos) return null;
  const orden = [...minutos].sort((a, b) => a - b);
  const enPosicion = (p: number) => orden[Math.min(Math.ceil((p / 100) * n), n) - 1];
  const cumple = (limite: number) => Math.floor(porcentaje(orden.filter((m) => m <= limite).length, n));

  const candidatas = Array.from({ length: 11 }, (_, i) => 20 + i * 10);
  const recomendada = candidatas.find((m) => cumple(m) >= CRITERIOS.promesa) ?? null;
  // Cuatro promesas para comparar, con la recomendada en tercer lugar.
  const centro = Math.max(recomendada ?? candidatas.at(-1)!, 40);
  let previo = 0;
  return {
    entregas: n,
    mitad: enPosicion(50),
    nueveDeDiez: enPosicion(90),
    tramos: TRAMOS.map((t) => {
      const cantidad = orden.filter((m) => m <= t.hasta).length - previo;
      previo += cantidad;
      return { etiqueta: t.etiqueta, cantidad, porcentaje: Math.round(porcentaje(cantidad, n) * 10) / 10 };
    }),
    promesas: [centro - 20, centro - 10, centro, centro + 10].map((m) => ({ minutos: m, cumple: cumple(m) })),
    recomendada,
  };
}

export function hallazgosDePedidos(r: SinAnalisis<ReportePedidosDTO>): HallazgoDTO[] {
  const antes = r.comparacion?.resumen ?? null;
  const cPedidos = cambio(r.resumen.cantidadPedidos, antes?.cantidadPedidos ?? null);
  const primero = tendencia({
    que: 'Las ventas a domicilio',
    actual: r.resumen.total,
    anterior: r.comparacion ? { valor: r.comparacion.resumen.total, etiqueta: r.comparacion.etiqueta } : null,
    porque:
      cPedidos === null || !antes
        ? undefined
        : `Entraron ${plural(r.resumen.cantidadPedidos, 'pedido', 'pedidos')}, y antes ${entero(antes.cantidadPedidos)}.`,
    siBaja: 'Vea abajo qué días y productos bajaron, y si se cancelaron más pedidos.',
  }) ?? evolucionMensual(
    'Las ventas a domicilio',
    'se vendían',
    r,
    r.pedidos.filter((p) => p.estado !== 'Cancelado').map((p) => ({ dia: diaLocal(new Date(p.fecha)), total: p.total })),
  );
  // Con un estado elegido, «de cada 100 se cancelan» no tiene sentido.
  if (r.estado) return elegir(primero, hallazgosDeProductos(r.porProducto, r.grupos));

  const perdido = dosDecimales(r.cancelaciones.reduce((s, c) => s + c.total, 0));
  const pctCancelados = porcentaje(r.resumen.cancelados, r.resumen.cantidadPedidos);
  const principal = r.cancelaciones[0];
  const { poco, mucho } = CRITERIOS.cancelados;

  const t = r.tiempos;
  const masLento =
    antes && antes.minutosPromedio !== null && r.resumen.minutosPromedio !== null ? r.resumen.minutosPromedio - antes.minutosPromedio : 0;
  const seDemora = antes !== null && antes.minutosPromedio !== null && masLento / antes.minutosPromedio >= 0.1;

  const comparables = r.porRepartidor
    .filter((x) => x.entregas >= CRITERIOS.entregasMinimas.porRepartidor && x.minutosPromedio !== null)
    .sort((a, b) => a.minutosPromedio! - b.minutosPromedio!);
  const rapido = comparables[0];
  const lento = comparables[comparables.length - 1];

  return elegir(primero, [
    r.resumen.cancelados > 0 && r.resumen.cantidadPedidos >= 10 && principal
      ? {
          tono: pctCancelados >= mucho ? 'mal' : pctCancelados >= poco ? 'atencion' : 'bien',
          titulo:
            pctCancelados >= poco
              ? `Se cancelan ${deCada100(pctCancelados)} pedidos`
              : `Se cancelan pocos pedidos: ${deCada100(pctCancelados)}`,
          detalle: `${plural(r.resumen.cancelados, 'pedido cancelado', 'pedidos cancelados')}: ${bs(perdido)} que no se cobraron. Lo más común (${entero(
            principal.cantidad,
          )}): ${(MOTIVOS[principal.motivo ?? ''] ?? SIN_MOTIVO).frase}.`,
          accion: (MOTIVOS[principal.motivo ?? ''] ?? SIN_MOTIVO).accion,
        }
      : null,
    t
      ? {
          tono: seDemora ? 'atencion' : 'dato',
          titulo: seDemora
            ? `Las entregas tardan ${entero(masLento)} min más que en ${r.comparacion!.etiqueta}`
            : `La mitad de los pedidos llega en ${entero(t.mitad)} min o menos`,
          detalle: `${seDemora ? `La mitad llega en ${entero(t.mitad)} min o menos. ` : ''}9 de cada 10 llegan en ${entero(t.nueveDeDiez)} min o menos.`,
          accion:
            t.recomendada === null
              ? 'Todavía no conviene prometer un tiempo: las entregas tardan demasiado.'
              : `Puede prometer ${t.recomendada} minutos: hoy lo cumpliría con ${
                  t.promesas.find((p) => p.minutos === t.recomendada)!.cumple
                } de cada 100 pedidos.`,
        }
      : null,
    comparables.length > 1 && lento.minutosPromedio! >= rapido.minutosPromedio! * 1.2
      ? {
          tono: 'atencion',
          titulo: 'Hay diferencia entre los tiempos de los repartidores',
          detalle: `${rapido.repartidor} tarda ${rapido.minutosPromedio} min en promedio y ${lento.repartidor}, ${lento.minutosPromedio} min.`,
          accion: 'Vea primero si les tocan zonas más lejanas u horas de más tráfico.',
        }
      : null,
    ...hallazgosDeProductos(r.porProducto, r.grupos),
    cuandoHayMas(r.semana, r.porHora, {
      medida: 'cantidad',
      formato: (v) => `${decimal(v)} pedidos`,
      verbo: 'pide',
      enDetalle: 'entran',
      accion: 'Tenga más repartidores y cocina disponibles en esos momentos.',
    }),
  ]);
}

/* ------------------------------------------------------------------ */
/* HU-30 · Producción                                                  */
/* ------------------------------------------------------------------ */

/**
 * Lo que se perdió al preparar y cuánto costó. Los ingredientes se usaron para
 * todo lo planificado: lo que no salió costó lo mismo que lo que sí.
 */
export function perdidasDeProduccion(corridas: LineaCorridaDTO[]): PerdidasDeProduccionDTO {
  const mapa = new Map<string, { producto: string; perdidas: number; planificadas: number; costo: number }>();
  for (const c of corridas) {
    const p = mapa.get(c.producto) ?? { producto: c.producto, perdidas: 0, planificadas: 0, costo: 0 };
    const planificadas = c.cantidad + c.merma;
    p.perdidas += c.merma;
    p.planificadas += planificadas;
    if (planificadas > 0) p.costo = dosDecimales(p.costo + (c.costo / planificadas) * c.merma);
    mapa.set(c.producto, p);
  }
  const porProducto = [...mapa.values()]
    .filter((p) => p.perdidas > 0)
    .map((p) => ({ ...p, deCada100: Math.round(porcentaje(p.perdidas, p.planificadas) * 10) / 10 }))
    .sort((a, b) => b.costo - a.costo || b.perdidas - a.perdidas);
  return { costo: dosDecimales(porProducto.reduce((s, p) => s + p.costo, 0)), porProducto };
}

/** Lo que costó preparar una unidad antes y ahora. Solo con 5 unidades o más en los dos. */
export function costosPorUnidad(
  ahora: ReporteProduccionDTO['porProducto'],
  antes: ReporteProduccionDTO['porProducto'],
): CostoDeProductoDTO[] {
  const previos = new Map(antes.filter((p) => p.unidades >= 5 && p.costo > 0).map((p) => [p.producto, p.costo / p.unidades]));
  return ahora
    .filter((p) => p.unidades >= 5 && previos.has(p.producto))
    .map((p) => {
      const costoAntes = previos.get(p.producto)!;
      const costoAhora = p.costo / p.unidades;
      return {
        producto: p.producto,
        antes: dosDecimales(costoAntes),
        ahora: dosDecimales(costoAhora),
        cambio: cambio(costoAhora, costoAntes) ?? 0,
      };
    })
    .sort((a, b) => b.cambio - a.cambio);
}

export function hallazgosDeProduccion(r: SinAnalisis<ReporteProduccionDTO>): HallazgoDTO[] {
  const { unidades, merma, costoTotal } = r.resumen;
  const antes = r.comparacion?.resumen ?? null;
  const c = cambio(unidades, antes?.unidades ?? null);
  const pct = porcentaje(merma, unidades + merma);
  const { poco, mucho } = CRITERIOS.mermaProduccion;
  const peor = r.perdidas.porProducto[0];
  const subieron = r.costos.filter((x) => x.cambio >= CRITERIOS.cambioDeCosto);
  const bajaron = r.costos.filter((x) => x.cambio <= -CRITERIOS.cambioDeCosto);
  const insumo = r.insumosConsumidos[0];
  const gastado = r.insumosConsumidos.reduce((s, i) => s + i.costo, 0);
  const variacion = (x: CostoDeProductoDTO) => `${x.producto} (de ${bolivianos(x.antes)} a ${bolivianos(x.ahora)})`;
  const enCada = (x: CostoDeProductoDTO) => `Cada unidad pasó de ${bolivianos(x.antes)} a ${bolivianos(x.ahora)}.`;

  return elegir(
    {
      tono: 'dato',
      titulo: `Se prepararon ${plural(unidades, 'unidad', 'unidades')} con ${bs(costoTotal)} en ingredientes`,
      detalle:
        c === null || !r.comparacion
          ? `Cada unidad costó ${bolivianos(r.resumen.costoUnitarioPromedio)} en promedio.`
          : `En ${r.comparacion.etiqueta} fueron ${plural(r.comparacion.resumen.unidades, 'unidad', 'unidades')} con ${bs(
              r.comparacion.resumen.costoTotal,
            )}. Cada unidad costó ${bolivianos(r.resumen.costoUnitarioPromedio)} en promedio.`,
      accion: null,
    },
    [
      merma === 0 || !peor
        ? { tono: 'bien', titulo: 'No se perdió nada al preparar', detalle: 'Salió todo lo que se planificó.', accion: null }
        : {
            tono: pct > mucho ? 'mal' : pct > poco ? 'atencion' : 'bien',
            titulo: pct > poco ? `Al preparar se pierden ${deCada100(pct)} unidades` : `Al preparar se pierde poco: ${deCada100(pct)} unidades`,
            detalle: `Se perdieron ${plural(merma, 'unidad', 'unidades')}, que costaron ${bs(r.perdidas.costo)}. Lo que más costó: ${peor.producto}.`,
            accion: pct > poco ? `Revise cómo se prepara ${peor.producto} y si las cantidades de la receta son correctas.` : null,
          },
      subieron.length
        ? {
            tono: 'atencion',
            titulo:
              subieron.length === 1
                ? `Preparar ${subieron[0].producto} cuesta ${decimal(subieron[0].cambio)} % más que antes`
                : `${entero(subieron.length)} productos cuestan más de preparar que antes`,
            detalle: subieron.length === 1 ? enCada(subieron[0]) : `${lista(subieron.map(variacion), 2)}.`,
            accion: 'Revise su precio de venta, o compare el precio de sus ingredientes con otro proveedor.',
          }
        : bajaron.length
          ? {
              tono: 'bien',
            titulo:
              bajaron.length === 1
                ? `Preparar ${bajaron[0].producto} cuesta ${decimal(-bajaron[0].cambio)} % menos que antes`
                : `${entero(bajaron.length)} productos cuestan menos de preparar que antes`,
            detalle: bajaron.length === 1 ? enCada(bajaron[0]) : `${lista([...bajaron].reverse().map(variacion), 2)}.`,
              accion: null,
            }
          : null,
      insumo && r.insumosConsumidos.length >= 3 && gastado > 0
        ? {
            tono: 'dato',
            titulo: `El ingrediente en el que más se gasta es ${insumo.insumo}`,
            detalle: `${bs(insumo.costo)}: ${deCada100(porcentaje(insumo.costo, gastado))} bolivianos de lo que cuestan los ingredientes.`,
            accion: 'Si consigue un mejor precio en uno solo, que sea en este.',
          }
        : null,
    ],
  );
}

/* ------------------------------------------------------------------ */
/* HU-30 · Inventario                                                  */
/* ------------------------------------------------------------------ */

type Movimiento = LineaMovimientoReporteDTO & { idItem: number };
const claveDe = (m: { tipoItem: string; idItem: number }) => `${m.tipoItem}:${m.idItem}`;

/**
 * Lo que de verdad se **gastó**: solo las compras. Antes se sumaba también lo
 * producido, y el pollo se contaba dos veces: al comprarlo y dentro del plato.
 * Una reposición del proveedor no se paga de nuevo.
 */
export function compras(movimientos: Movimiento[]): ComprasDTO {
  const porDia = new Map<string, number>();
  const porItem = new Map<string, { item: string; tipo: Movimiento['tipoItem']; unidad: string; cantidad: number; total: number }>();
  let total = 0;
  for (const m of movimientos) {
    if (m.tipo !== 'Ingreso' || m.motivo !== 'Compra' || m.costo === null) continue;
    total = dosDecimales(total + m.costo);
    const dia = diaLocal(new Date(m.fecha));
    porDia.set(dia, dosDecimales((porDia.get(dia) ?? 0) + m.costo));
    const i = porItem.get(claveDe(m)) ?? { item: m.item, tipo: m.tipoItem, unidad: m.unidad, cantidad: 0, total: 0 };
    i.cantidad = Math.round((i.cantidad + m.cantidad) * 1000) / 1000;
    i.total = dosDecimales(i.total + m.costo);
    porItem.set(claveDe(m), i);
  }
  return {
    total,
    porDia: [...porDia].map(([dia, t]) => ({ dia, total: t })).sort((a, b) => a.dia.localeCompare(b.dia)),
    porItem: [...porItem.values()]
      .map((i) => ({ ...i, deCada100: Math.round(porcentaje(i.total, total) * 10) / 10 }))
      .sort((a, b) => b.total - a.total),
  };
}

/** Cuánto costó, en promedio, cada unidad que entró (comprada o producida). */
function costoPromedio(movimientos: Movimiento[]): Map<string, number> {
  const suma = new Map<string, { cantidad: number; costo: number }>();
  for (const m of movimientos) {
    if (m.tipo !== 'Ingreso' || m.costo === null || m.costo <= 0 || !['Compra', 'Produccion'].includes(m.motivo)) continue;
    const s = suma.get(claveDe(m)) ?? { cantidad: 0, costo: 0 };
    s.cantidad += m.cantidad;
    s.costo += m.costo;
    suma.set(claveDe(m), s);
  }
  return new Map([...suma].filter(([, s]) => s.cantidad > 0).map(([clave, s]) => [clave, s.costo / s.cantidad]));
}

/**
 * Lo que se tiró (salidas con motivo Merma: vencido, dañado, preparado que ya no
 * se puede vender), en bolivianos. Es un **estimado**: la salida no guarda su
 * costo, así que se usa el costo promedio de lo que entró en el período. Lo que
 * no entró en el período no tiene costo con qué estimar y se cuenta aparte.
 */
export function perdidasDeInventario(movimientos: Movimiento[]): PerdidasDeInventarioDTO {
  const costos = costoPromedio(movimientos);
  const porItem = new Map<string, { item: string; tipo: Movimiento['tipoItem']; unidad: string; cantidad: number; costo: number | null }>();
  for (const m of movimientos) {
    if (m.tipo !== 'Egreso' || m.motivo !== 'Merma') continue;
    const clave = claveDe(m);
    const unitario = costos.get(clave);
    const i = porItem.get(clave) ?? { item: m.item, tipo: m.tipoItem, unidad: m.unidad, cantidad: 0, costo: unitario === undefined ? null : 0 };
    i.cantidad = Math.round((i.cantidad + m.cantidad) * 1000) / 1000;
    if (unitario !== undefined) i.costo = dosDecimales(i.cantidad * unitario);
    porItem.set(clave, i);
  }
  const filas = [...porItem.values()].sort((a, b) => (b.costo ?? -1) - (a.costo ?? -1));
  return {
    total: dosDecimales(filas.reduce((s, i) => s + (i.costo ?? 0), 0)),
    sinCosto: filas.filter((i) => i.costo === null).length,
    porItem: filas,
  };
}

/** Las salidas que son uso normal: un ajuste o una devolución al proveedor no lo son. */
const USOS = ['Produccion', 'Venta', 'Pedido', 'Merma'];

/**
 * Para cuántos días alcanza lo que hay, al ritmo de los últimos 30 días del
 * período (o de todo, si es más corto). Entran los insumos y los productos que
 * se compran hechos; los que se preparan en la cocina no se compran.
 */
export function reposicion(
  periodo: Periodo,
  movimientos: Movimiento[],
  existencias: Map<string, number>,
  hoy?: string,
): ReposicionDTO | null {
  const real = hastaHoy(periodo, hoy);
  if (!real) return null;
  const dias = Math.min(diasDelRango(real.desde, real.hasta), 30);
  const desde = masDias(real.hasta, 1 - dias);

  const costos = costoPromedio(movimientos);
  const comprados = new Set(movimientos.filter((m) => m.tipo === 'Ingreso' && m.motivo === 'Compra').map(claveDe));
  const uso = new Map<string, { item: string; tipo: Movimiento['tipoItem']; unidad: string; usado: number }>();
  for (const m of movimientos) {
    const clave = claveDe(m);
    if (m.tipo !== 'Egreso' || !USOS.includes(m.motivo)) continue;
    if (m.tipoItem === 'Producto' && !comprados.has(clave)) continue;
    const dia = diaLocal(new Date(m.fecha));
    if (dia < desde || dia > real.hasta) continue;
    const u = uso.get(clave) ?? { item: m.item, tipo: m.tipoItem, unidad: m.unidad, usado: 0 };
    u.usado += m.cantidad;
    uso.set(clave, u);
  }

  const { urgente, pronto, sobra } = CRITERIOS.reposicion;
  const items = [...uso].map(([clave, u]) => {
    const existencia = existencias.get(clave) ?? 0;
    const porDia = u.usado / dias;
    const alcanza = existencia / porDia;
    const estado: EstadoReposicion =
      existencia <= 0 ? 'agotado' : alcanza < urgente ? 'urgente' : alcanza < pronto ? 'pronto' : alcanza > sobra ? 'sobra' : 'bien';
    const unitario = costos.get(clave);
    return {
      item: u.item,
      tipo: u.tipo,
      unidad: u.unidad,
      existencia,
      usoPorDia: Math.round(porDia * 1000) / 1000,
      dias: Math.floor(alcanza * 10) / 10,
      estado,
      valor: unitario === undefined ? null : dosDecimales(existencia * unitario),
    };
  });
  return { diasDeUso: dias, hasta: real.hasta, items: items.sort((a, b) => a.dias - b.dias || b.usoPorDia - a.usoPorDia) };
}

/** «7,82 kg», «10 unidades». */
function medida(valor: number, unidad: string): string {
  const cifra = valor.toLocaleString('es-BO', { maximumFractionDigits: valor > 0 && valor < 0.1 ? 3 : 2 });
  if (unidad !== 'u') return `${cifra} ${unidad}`;
  return `${cifra} ${cifra === '1' ? 'unidad' : 'unidades'}`;
}

/** Con un solo artículo: para cuánto alcanza y qué hacer con él. */
function reponerUno(i: ReposicionDTO['items'][number]): HallazgoDTO {
  const alcanza = `${i.item} alcanza para ${i.dias < 1 ? 'menos de 1 día' : plural(Math.floor(i.dias), 'día', 'días')}`;
  const detalle = `Hay ${medida(i.existencia, i.unidad)} y por día se usa ${medida(i.usoPorDia, i.unidad)}.`;
  switch (i.estado) {
    case 'agotado':
      return {
        tono: 'mal',
        titulo: `Se acabó: ${i.item}`,
        detalle: `Por día se usa ${medida(i.usoPorDia, i.unidad)}.`,
        accion: 'Cómprelo cuanto antes.',
      };
    case 'urgente':
      return { tono: 'atencion', titulo: alcanza, detalle, accion: 'Cómprelo primero.' };
    case 'pronto':
      return { tono: 'dato', titulo: alcanza, detalle, accion: 'Inclúyalo en la compra de esta semana.' };
    case 'bien':
      return { tono: 'bien', titulo: alcanza, detalle, accion: null };
    case 'sobra':
      return {
        tono: 'dato',
        titulo: `${alcanza}: hay de más`,
        detalle,
        accion: 'No compre más por ahora y fíjese que no venza.',
      };
  }
}

export function hallazgosDeInventario(r: SinAnalisis<ReporteInventarioDTO>): HallazgoDTO[] {
  const items = r.reposicion?.items ?? [];
  // Con un solo artículo, lo demás se lee en sus cifras.
  if (r.filtro) return elegir(null, items.slice(0, 1).map(reponerUno));

  const agotados = items.filter((i) => i.estado === 'agotado');
  const urgentes = items.filter((i) => i.estado === 'agotado' || i.estado === 'urgente');
  const estaSemana = items.filter((i) => i.estado === 'pronto');
  const sobran = items.filter((i) => i.estado === 'sobra');
  const parado = dosDecimales(sobran.reduce((s, i) => s + (i.valor ?? 0), 0));
  // De lo que no entró en el período no se sabe cuánto vale: el total no es de todos.
  const conValor = sobran.filter((i) => i.valor !== null);
  const { urgente, pronto, sobra } = CRITERIOS.reposicion;
  const reponer: HallazgoDTO | null =
    items.length === 0
      ? null
      : urgentes.length
        ? {
            tono: agotados.length ? 'mal' : 'atencion',
            titulo: agotados.length
              ? `${agotados.length === 1 ? 'Se acabó' : 'Se acabaron'}: ${lista(agotados.map((i) => i.item))}`
              : `${plural(urgentes.length, 'artículo alcanza', 'artículos alcanzan')} para menos de ${urgente} días`,
            detalle: agotados.length
              ? urgentes.length > agotados.length
                ? `Además, ${lista(urgentes.filter((i) => i.estado === 'urgente').map((i) => i.item), 4)} ${
                    urgentes.length - agotados.length === 1 ? 'alcanza' : 'alcanzan'
                  } para menos de ${urgente} días.`
                : 'Lo demás alcanza para más tiempo.'
              : `${lista(urgentes.map((i) => i.item), 5)}.`,
            accion: `${urgentes.length === 1 ? 'Cómprelo' : 'Cómprelos'} primero. La lista completa está abajo.`,
          }
        : estaSemana.length
          ? {
              tono: 'dato',
              titulo: `Nada es urgente, pero ${plural(estaSemana.length, 'artículo alcanza', 'artículos alcanzan')} para menos de ${pronto} días`,
              detalle: `Lo primero que se acaba: ${lista(estaSemana.slice(0, 5).map((i) => i.item), 5)}.`,
              accion: `${estaSemana.length === 1 ? 'Inclúyalo' : 'Inclúyalos'} en la compra de esta semana. La lista completa está abajo.`,
            }
          : { tono: 'bien', titulo: `Todo alcanza para ${pronto} días o más`, detalle: 'No hay nada que comprar con apuro.', accion: null };

  const gastado = r.resumen.gastado;
  const antes = r.comparacion?.resumen.gastado ?? null;
  const c = cambio(gastado, antes);
  const pct = porcentaje(r.perdidas.total, gastado);
  const { poco, mucho } = CRITERIOS.mermaInventario;
  const peores = r.perdidas.porItem.filter((i) => i.costo !== null).slice(0, 3).map((i) => i.item);
  const mayor = r.compras.porItem[0];

  return elegir(reponer, [
    gastado > 0 && r.perdidas.total > 0
      ? {
          tono: pct >= mucho ? 'mal' : pct >= poco ? 'atencion' : 'bien',
          titulo: `Se perdieron unos ${bs(r.perdidas.total)} en artículos vencidos, dañados o que no se vendieron`,
          detalle: `Es como perder ${deCada100(pct)} bolivianos de lo que se compra. Lo que más costó: ${lista(peores)}.`,
          accion: pct >= poco ? 'Compre o prepare un poco menos de eso, y use primero lo que vence antes.' : null,
        }
      : null,
    gastado > 0
      ? {
          tono: 'dato',
          titulo: `Se gastaron ${bs(gastado)} en compras`,
          detalle:
            c === null || antes === null || !r.comparacion
              ? conMayuscula(mayor ? `lo que más se llevó: ${mayor.item} (${bs(mayor.total)}).` : '')
              : `${Math.abs(c) < CRITERIOS.cambioNotable ? 'Casi lo mismo' : `${decimal(Math.abs(c))} % ${c > 0 ? 'más' : 'menos'}`} que en ${
                  r.comparacion.etiqueta
                } (${bs(antes)}).${mayor ? ` Lo que más se llevó: ${mayor.item} (${bs(mayor.total)}).` : ''}`,
          accion: c !== null && c >= CRITERIOS.caidaFuerte ? 'Compárelo con las ventas: si no subieron parecido, vea qué se compró de más.' : null,
        }
      : null,
    sobran.length
      ? {
          tono: 'dato',
          titulo: `${plural(sobran.length, 'artículo alcanza', 'artículos alcanzan')} para más de ${sobra} días`,
          detalle: `${lista(sobran.map((i) => i.item), 4)}${
            parado === 0
              ? ''
              : conValor.length === sobran.length
                ? `. Son unos ${bs(parado)} guardados`
                : `. Hay unos ${bs(parado)} guardados solo en ${lista(conValor.map((i) => i.item))}: de lo demás no se sabe cuánto vale`
          }.`,
          accion: 'No compre más por ahora y fíjese que no venzan.',
        }
      : null,
  ]);
}
