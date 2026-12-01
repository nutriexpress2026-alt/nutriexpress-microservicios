'use client';

import { useId } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Megaphone, SearchCheck, Star, Tag, type LucideIcon } from 'lucide-react';
import {
  ANCHO_EJE,
  COLOR_AVISO,
  COLOR_MARCA,
  COLOR_MARCA_TENUE,
  COLOR_OTROS,
  COLOR_PERDIDA,
  COLOR_SERIE,
  Leyenda,
  LeyendaPromedio,
  Recuadro,
  TEXTO_CIFRA,
  TEXTO_EJE,
  formatearEje,
  lineaDePromedio,
  useEstable,
  useMovimientoReducido,
  type Promedio,
} from './Graficos';
import { Insignia, type Tono } from '@/components/ui/Insignia';
import type { EstadoReposicion, GrupoProducto, ItemReposicion, ProductoEnGrupo, TiemposDeEntrega } from '@/types';
import { repartirEnCien, type PuntoCarrera } from '@/lib/series';
import { formatearBs, formatearCantidad, formatearMedida, formatearPorcentaje } from '@/lib/formato';

/**
 * Los gráficos que ayudan a decidir. Se eligieron porque se entienden sin saber
 * de estadística; reemplazan a la ojiva, el radar, el Pareto, las burbujas, el
 * histograma con polígono, el embudo y el mapa de árbol.
 *
 * - **Área con promedio**: cómo fue cada día y cuáles quedaron por encima.
 * - **Carrera**: este período contra el anterior, día a día.
 * - **100 cuadritos**: de cada 100, cuántos terminan de cada forma.
 * - **Promesas de entrega**: con cuántos pedidos se cumple cada tiempo.
 * - **Cuatro grupos**: qué hacer con cada producto del menú.
 * - **Cambios de costo**: qué subió y qué bajó.
 * - **Lista de compras**: para cuántos días alcanza cada cosa.
 * - **Torta**: pocas partes de un total (cómo pagan).
 */

/** Para el recuadro: el dato de la fila sobre la que está el ratón. */
const datoDe = <T,>(payload: unknown): T | undefined =>
  (payload as { payload?: T }[] | undefined)?.[0]?.payload;

/** Un id que sirve dentro de `url(#…)` (el de React trae dos puntos). */
function useIdSvg() {
  return useId().replace(/[^a-zA-Z0-9_-]/g, '');
}

function Degradado({ id, opacidad = 0.3 }: { id: string; opacidad?: number }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={COLOR_MARCA} stopOpacity={opacidad} />
        <stop offset="100%" stopColor={COLOR_MARCA} stopOpacity={0.02} />
      </linearGradient>
    </defs>
  );
}

const PUNTO_ACTIVO = { r: 5, fill: COLOR_MARCA, stroke: 'var(--color-superficie)', strokeWidth: 2 };

/* ------------------------------------------------------------------ */
/* Área con promedio                                                   */
/* ------------------------------------------------------------------ */

export interface PuntoArea {
  etiqueta: string;
  etiquetaLarga: string;
  valor: number;
  notas?: string[];
}

/** La tendencia del período: solo el punto más alto lleva su cifra; la línea punteada es el promedio. */
export function AreaEnElTiempo({
  puntos,
  formatear,
  nombre,
  promedio,
  etiqueta,
}: {
  puntos: PuntoArea[];
  formatear: (valor: number) => string;
  /** Qué es el valor, para el recuadro («vendido»). */
  nombre: string;
  promedio?: Promedio;
  etiqueta: string;
}) {
  const reducido = useMovimientoReducido();
  const datos = useEstable(puntos);
  const degradado = useIdSvg();
  const maximo = Math.max(...datos.map((p) => p.valor), 0);
  const indiceMaximo = maximo > 0 ? datos.findIndex((p) => p.valor === maximo) : -1;

  return (
    <div role="figure" aria-label={etiqueta}>
      {promedio && <LeyendaPromedio promedio={promedio} />}
      <ResponsiveContainer width="100%" height={270} initialDimension={{ width: 600, height: 270 }}>
        <AreaChart data={datos} margin={{ top: 24, right: 14, bottom: 0, left: 0 }}>
          <Degradado id={degradado} />
          <CartesianGrid vertical={false} stroke="var(--color-borde)" />
          <XAxis
            dataKey="etiqueta"
            tick={TEXTO_EJE}
            tickLine={false}
            axisLine={{ stroke: 'var(--color-borde-fuerte)' }}
            interval="preserveStartEnd"
            minTickGap={14}
          />
          <YAxis
            tick={TEXTO_EJE}
            tickLine={false}
            axisLine={false}
            width={ANCHO_EJE}
            tickCount={5}
            tickFormatter={formatearEje}
          />
          <Tooltip
            cursor={{ stroke: 'var(--color-borde-fuerte)', strokeWidth: 1 }}
            content={({ active, payload }) => {
              const p = datoDe<PuntoArea>(payload);
              if (!active || !p) return null;
              return <Recuadro titulo={p.etiquetaLarga} filas={[{ valor: formatear(p.valor), nombre }]} notas={p.notas} />;
            }}
          />
          <Area
            type="monotone"
            dataKey="valor"
            stroke={COLOR_MARCA}
            strokeWidth={2}
            fill={`url(#${degradado})`}
            dot={false}
            activeDot={PUNTO_ACTIVO}
            isAnimationActive={!reducido}
          >
            {indiceMaximo >= 0 && (
              <LabelList
                content={(props) => {
                  const { index, x, y } = props as { index?: number; x?: number; y?: number };
                  if (index !== indiceMaximo || x === undefined || y === undefined) return <g />;
                  // En las puntas, la cifra se corre hacia adentro para que no se corte.
                  const ancla = index === 0 ? 'start' : index === datos.length - 1 ? 'end' : 'middle';
                  return (
                    <text x={x} y={y - 10} textAnchor={ancla} {...TEXTO_CIFRA}>
                      {formatear(maximo)}
                    </text>
                  );
                }}
              />
            )}
          </Area>
          {promedio && lineaDePromedio(promedio)}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Carrera contra el período anterior                                  */
/* ------------------------------------------------------------------ */

/**
 * Lo acumulado día por día de los dos períodos. La línea continua es este
 * período y la punteada, el anterior: la que va arriba va ganando. Se
 * distinguen por el trazo, además del color.
 */
export function Carrera({
  puntos,
  formatear,
  nombreAntes,
  etiqueta,
}: {
  puntos: PuntoCarrera[];
  formatear: (valor: number) => string;
  /** «Los mismos días de octubre». */
  nombreAntes: string;
  etiqueta: string;
}) {
  const reducido = useMovimientoReducido();
  const datos = useEstable(puntos);
  const degradado = useIdSvg();

  return (
    <div role="figure" aria-label={etiqueta}>
      <Leyenda
        series={[
          { nombre: 'Este período', color: COLOR_MARCA, forma: 'linea' },
          { nombre: nombreAntes, color: COLOR_OTROS, forma: 'punteada' },
        ]}
      />
      <ResponsiveContainer width="100%" height={260} initialDimension={{ width: 600, height: 260 }}>
        <ComposedChart data={datos} margin={{ top: 12, right: 14, bottom: 0, left: 0 }}>
          <Degradado id={degradado} opacidad={0.18} />
          <CartesianGrid vertical={false} stroke="var(--color-borde)" />
          <XAxis
            dataKey="etiqueta"
            tick={TEXTO_EJE}
            tickLine={false}
            axisLine={{ stroke: 'var(--color-borde-fuerte)' }}
            interval="preserveStartEnd"
            minTickGap={18}
          />
          <YAxis
            tick={TEXTO_EJE}
            tickLine={false}
            axisLine={false}
            width={ANCHO_EJE}
            tickCount={5}
            tickFormatter={formatearEje}
          />
          <Tooltip
            cursor={{ stroke: 'var(--color-borde-fuerte)', strokeWidth: 1 }}
            content={({ active, payload }) => {
              const p = datoDe<PuntoCarrera>(payload);
              if (!active || !p) return null;
              const diferencia = p.ahora !== undefined && p.antes !== undefined ? p.ahora - p.antes : null;
              return (
                <Recuadro
                  titulo={`${p.titulo}: hasta ahí se vendió`}
                  filas={[
                    ...(p.ahora === undefined ? [] : [{ valor: formatear(p.ahora), nombre: 'este período', color: COLOR_MARCA }]),
                    ...(p.antes === undefined ? [] : [{ valor: formatear(p.antes), nombre: 'el anterior', color: COLOR_OTROS }]),
                  ]}
                  notas={
                    diferencia === null
                      ? undefined
                      : [`${formatear(Math.abs(diferencia))} ${diferencia >= 0 ? 'por delante' : 'por detrás'}`]
                  }
                />
              );
            }}
          />
          <Area
            type="linear"
            dataKey="ahora"
            stroke={COLOR_MARCA}
            strokeWidth={2.5}
            fill={`url(#${degradado})`}
            dot={false}
            activeDot={PUNTO_ACTIVO}
            isAnimationActive={!reducido}
          />
          <Line
            type="linear"
            dataKey="antes"
            stroke={COLOR_OTROS}
            strokeWidth={2}
            strokeDasharray="6 5"
            dot={false}
            activeDot={{ r: 4, fill: COLOR_OTROS, stroke: 'var(--color-superficie)', strokeWidth: 2 }}
            isAnimationActive={!reducido}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* De cada 100                                                         */
/* ------------------------------------------------------------------ */

export interface ParteDeCien {
  /** Completa la frase «8 de cada 100 …»: «se cancelan». */
  nombre: string;
  valor: number;
  color: string;
  /** En qué se divide («No se pagó a tiempo: 12»). */
  detalles?: string[];
}

/**
 * Cien cuadritos: cada uno es uno de cada 100. «8 de cada 100» se entiende
 * mejor viéndolos que leyendo «7,5 %», y con el embudo los cancelados ni
 * aparecían. La lista de al lado dice qué es cada color, con su cantidad.
 */
export function CienCuadritos({
  partes,
  formatear,
  etiqueta,
}: {
  partes: ParteDeCien[];
  /** «271 pedidos». */
  formatear: (valor: number) => string;
  etiqueta: string;
}) {
  const visibles = partes.filter((p) => p.valor > 0);
  const total = visibles.reduce((s, p) => s + p.valor, 0);
  const cuadros = repartirEnCien(visibles.map((p) => p.valor));
  const colores = visibles.flatMap((p, i) => Array.from({ length: cuadros[i] }, () => p.color));

  return (
    <div className="flex flex-col gap-5 px-1 sm:flex-row sm:items-center">
      <div role="img" aria-label={etiqueta} className="grid w-full max-w-60 shrink-0 grid-cols-10 gap-1 self-center">
        {colores.map((color, i) => (
          <span key={i} className="aspect-square rounded-[4px]" style={{ background: color }} />
        ))}
      </div>
      <ul className="min-w-0 flex-1 space-y-3">
        {visibles.map((p) => {
          const parte = (p.valor / total) * 100;
          return (
            <li key={p.nombre} className="flex gap-2.5 text-sm">
              <span aria-hidden className="mt-1 size-3 shrink-0 rounded-[3px]" style={{ background: p.color }} />
              <div className="min-w-0">
                <p className="text-tinta">
                  <span className="font-semibold">
                    {parte < 1 ? 'Menos de 1' : Math.round(parte)} de cada 100
                  </span>{' '}
                  {p.nombre}
                </p>
                <p className="text-xs text-tinta-suave">{formatear(p.valor)}</p>
                {p.detalles && p.detalles.length > 0 && (
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-tinta-suave">
                    {p.detalles.map((d) => (
                      <li key={d}>{d}</li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Qué tiempo de entrega se puede prometer                             */
/* ------------------------------------------------------------------ */

/** Cada tiempo con cuántos de cada 100 pedidos se cumpliría; el recomendado, marcado con palabras. */
export function PromesasDeEntrega({ tiempos }: { tiempos: TiemposDeEntrega }) {
  return (
    <ul aria-label="Con cuántos pedidos se cumple cada tiempo" className="space-y-4 px-1">
      {tiempos.promesas.map((p) => {
        const recomendada = p.minutos === tiempos.recomendada;
        return (
          <li key={p.minutos}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
              <span className="flex items-center gap-2 text-tinta">
                Si promete <strong className="font-semibold">{p.minutos} minutos</strong>
                {recomendada && <Insignia tono="marca">Recomendado</Insignia>}
              </span>
              <span className="tabular-nums text-tinta-suave">
                cumple con <strong className="font-semibold text-tinta">{p.cumple} de cada 100</strong>
              </span>
            </div>
            <div
              aria-hidden
              className="mt-1.5 h-3 overflow-hidden rounded-full"
              style={{ background: 'color-mix(in srgb, var(--color-tinta-tenue) 18%, transparent)' }}
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${p.cumple}%`,
                  background: recomendada ? COLOR_MARCA : COLOR_MARCA_TENUE,
                }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Qué hacer con cada producto                                         */
/* ------------------------------------------------------------------ */

export const GRUPOS: {
  grupo: GrupoProducto;
  titulo: string;
  significa: string;
  accion: string;
  icono: LucideIcon;
  color: string;
  fondo: string;
}[] = [
  {
    grupo: 'cuidar',
    titulo: 'Cuidarlos',
    significa: 'Se venden mucho y dejan buena ganancia',
    accion: 'Que nunca falten. No les baje la calidad.',
    icono: Star,
    color: 'text-marca-300',
    fondo: 'bg-marca-500/12',
  },
  {
    grupo: 'promocionar',
    titulo: 'Promocionarlos',
    significa: 'Dejan buena ganancia, pero se venden poco',
    accion: 'Recomiéndelos y póngalos a la vista.',
    icono: Megaphone,
    color: 'text-info',
    fondo: 'bg-info/12',
  },
  {
    grupo: 'precio',
    titulo: 'Revisar su precio',
    significa: 'Se venden mucho, pero cada uno deja poco',
    accion: 'Vea si puede subirles un poco el precio, o úselos en combos.',
    icono: Tag,
    color: 'text-aviso',
    fondo: 'bg-aviso/12',
  },
  {
    grupo: 'replantear',
    titulo: 'Replantearlos',
    significa: 'Se venden poco y dejan poco',
    accion: 'Mejórelos, ofrézcalos en combo o sáquelos del menú.',
    icono: SearchCheck,
    color: 'text-peligro',
    fondo: 'bg-peligro/12',
  },
];

/** Cuántos productos de cada grupo se ven sin desplegar. */
const POR_GRUPO = 5;

/**
 * El menú en cuatro grupos, cada uno con qué significa, qué hacer y sus
 * productos, del que más gana al que menos. El gráfico de burbujas decía lo
 * mismo, pero había que saber leerlo y los nombres no entraban.
 */
export function GruposDeProductos({ productos }: { productos: ProductoEnGrupo[] }) {
  return (
    <div className="grid gap-4 px-1 sm:grid-cols-2">
      {GRUPOS.map(({ grupo, titulo, significa, accion, icono: Icono, color, fondo }) => {
        const suyos = productos.filter((p) => p.grupo === grupo);
        const [primeros, resto] = [suyos.slice(0, POR_GRUPO), suyos.slice(POR_GRUPO)];
        return (
          <section key={grupo} className="rounded-xl border border-borde p-4">
            <div className="flex items-center gap-3">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${fondo}`}>
                <Icono className={`size-[18px] ${color}`} aria-hidden />
              </span>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-tinta">{titulo}</h3>
                <p className="text-xs text-tinta-suave">{significa}</p>
              </div>
            </div>
            <p className="mt-3 text-sm text-tinta">{accion}</p>
            {suyos.length === 0 ? (
              <p className="mt-3 text-sm text-tinta-suave">Ningún producto está en este grupo.</p>
            ) : (
              <>
                <ListaDeGrupo productos={primeros} />
                {resto.length > 0 && (
                  <details className="text-sm">
                    <summary className="mt-2 cursor-pointer text-tinta-suave transition-colors hover:text-tinta">
                      {resto.length === 1 ? 'Ver 1 más' : `Ver ${resto.length} más`}
                    </summary>
                    <ListaDeGrupo productos={resto} />
                  </details>
                )}
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ListaDeGrupo({ productos }: { productos: ProductoEnGrupo[] }) {
  return (
    <ul className="mt-3 space-y-2">
      {productos.map((p) => (
        <li key={p.idProducto} className="border-t border-borde pt-2 text-sm">
          <p className="text-tinta">{p.nombre}</p>
          <p className="text-xs tabular-nums text-tinta-suave">
            Se vendieron {formatearCantidad(p.unidades)} · cada uno deja {formatearBs(p.gananciaPorUnidad)}
          </p>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Cambios de costo                                                    */
/* ------------------------------------------------------------------ */

export interface CambioDeCosto {
  nombre: string;
  antes: number;
  ahora: number;
  /** En porcentaje. */
  cambio: number;
}

/** Desde cuánto se pinta un cambio (el mismo límite con que avisa ms-reportes). */
export const CAMBIO_IMPORTANTE = 5;

/**
 * Lo que cuesta cada uno, antes y ahora. La barra sale del medio: a la derecha,
 * subió; a la izquierda, bajó. Es un costo: subir es la mala noticia.
 */
export function CambiosDeCosto({ cambios, etiqueta }: { cambios: CambioDeCosto[]; etiqueta: string }) {
  const maximo = Math.max(...cambios.map((c) => Math.abs(c.cambio)), CAMBIO_IMPORTANTE);
  return (
    <div className="px-1">
      <div aria-hidden className="mb-2 flex justify-between text-xs text-tinta-suave">
        <span>← Bajó</span>
        <span>Subió →</span>
      </div>
      <ul aria-label={etiqueta} className="space-y-3.5">
        {cambios.map((c) => {
          const importante = Math.abs(c.cambio) >= CAMBIO_IMPORTANTE;
          const ancho = `${(Math.abs(c.cambio) / maximo) * 50}%`;
          return (
            <li key={c.nombre}>
              <div className="flex items-baseline justify-between gap-4 text-sm">
                <span className="min-w-0 text-tinta">{c.nombre}</span>
                <span
                  className={`shrink-0 font-semibold tabular-nums ${
                    importante ? (c.cambio > 0 ? 'text-peligro' : 'text-marca-300') : 'text-tinta'
                  }`}
                >
                  {c.cambio > 0 ? '+' : c.cambio < 0 ? '−' : ''}
                  {formatearCantidad(Math.abs(c.cambio))} %
                </span>
              </div>
              <div
                aria-hidden
                className="relative mt-1.5 h-2.5 rounded-full"
                style={{ background: 'color-mix(in srgb, var(--color-tinta-tenue) 18%, transparent)' }}
              >
                <div
                  className="absolute inset-y-0 rounded-full"
                  style={{
                    width: ancho,
                    ...(c.cambio >= 0 ? { left: '50%' } : { right: '50%' }),
                    background: importante ? (c.cambio > 0 ? COLOR_PERDIDA : COLOR_MARCA) : COLOR_OTROS,
                  }}
                />
                <div className="absolute -inset-y-0.5 left-1/2 w-px bg-borde-fuerte" />
              </div>
              <p className="mt-1 text-xs tabular-nums text-tinta-suave">
                Antes {formatearBs(c.antes)} · ahora {formatearBs(c.ahora)}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lista de compras                                                    */
/* ------------------------------------------------------------------ */

export const ESTADO_REPOSICION: Record<EstadoReposicion, { texto: string; tono: Tono; color: string }> = {
  agotado: { texto: 'Se acabó', tono: 'peligro', color: COLOR_PERDIDA },
  urgente: { texto: 'Comprar ya', tono: 'peligro', color: COLOR_PERDIDA },
  pronto: { texto: 'Esta semana', tono: 'aviso', color: COLOR_AVISO },
  bien: { texto: 'Alcanza', tono: 'marca', color: COLOR_MARCA },
  sobra: { texto: 'Sobra', tono: 'info', color: 'var(--color-info)' },
};

/** «3 días», «1 día», «menos de 1 día». */
export function enDias(dias: number): string {
  if (dias < 1) return 'menos de 1 día';
  const enteros = Math.floor(dias);
  return `${enteros.toLocaleString('es-BO')} ${enteros === 1 ? 'día' : 'días'}`;
}

/** Con estos días la barra está llena: dos semanas de stock ya es tranquilo. */
const DIAS_BARRA_LLENA = 14;

/**
 * Cada cosa con los días que alcanza, de la más urgente a la menos. La barra es
 * como un tanque: casi vacía, hay que comprar. La urgencia también va escrita.
 */
export function ListaDeCompras({ items }: { items: ItemReposicion[] }) {
  return (
    <ul aria-label="Para cuántos días alcanza cada artículo" className="grid gap-x-8 gap-y-4 px-1 lg:grid-cols-2">
      {items.map((i) => {
        const { texto, tono, color } = ESTADO_REPOSICION[i.estado];
        return (
          <li key={`${i.tipo}:${i.item}`}>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 text-tinta">{i.item}</span>
              <Insignia tono={tono}>{texto}</Insignia>
            </div>
            <div
              aria-hidden
              className="mt-1.5 h-2.5 overflow-hidden rounded-full"
              style={{ background: 'color-mix(in srgb, var(--color-tinta-tenue) 18%, transparent)' }}
            >
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.min((i.dias / DIAS_BARRA_LLENA) * 100, 100)}%`, background: color }}
              />
            </div>
            <p className="mt-1 text-xs tabular-nums text-tinta-suave">
              {i.estado === 'agotado' ? (
                'No queda nada'
              ) : (
                <>
                  Alcanza para <span className="font-semibold text-tinta">{enDias(i.dias)}</span> · hay{' '}
                  {formatearMedida(i.existencia, i.unidad)}
                </>
              )}{' '}
              · por día se usa {formatearMedida(i.usoPorDia, i.unidad)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Torta                                                               */
/* ------------------------------------------------------------------ */

export interface Parte {
  nombre: string;
  valor: number;
  /** El color de esa parte, siempre el mismo para el mismo nombre. */
  color: string;
  /** Lo que se dice al lado del monto en la lista («5 ventas»). */
  detalle?: string;
}

/** Texto oscuro sobre el amarillo (el cuarto color); blanco sobre los demás. */
const textoSobre = (color: string) => (color === COLOR_SERIE[3] ? '#0b0b0b' : '#ffffff');

const RADIANES = Math.PI / 180;

/**
 * Una torta con hueco, para **pocas** partes (dos, tres o cuatro): el total al
 * centro, cada parte con su porcentaje y, al lado, la lista con sus montos. Con
 * más partes no se comparan: para eso está `ListaBarras`.
 */
export function Torta({
  partes,
  formatear,
  centro,
  etiqueta,
}: {
  partes: Parte[];
  formatear: (valor: number) => string;
  /** Lo que va escrito en el hueco: el total y qué es. */
  centro: { valor: string; texto: string };
  etiqueta: string;
}) {
  const reducido = useMovimientoReducido();
  const datos = useEstable(partes.filter((p) => p.valor > 0));
  const total = datos.reduce((s, p) => s + p.valor, 0);
  const pct = (v: number) => (total > 0 ? (v / total) * 100 : 0);

  return (
    <div role="figure" aria-label={etiqueta} className="flex flex-col items-center gap-5 px-2 sm:flex-row sm:items-center">
      <div className="relative h-56 w-56 shrink-0">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 224, height: 224 }}>
          <PieChart>
            <Tooltip
              content={({ active, payload }) => {
                const p = datoDe<Parte>(payload);
                if (!active || !p) return null;
                return (
                  <Recuadro
                    titulo={p.nombre}
                    filas={[
                      { valor: formatear(p.valor), nombre: '' },
                      { valor: formatearPorcentaje(pct(p.valor)), nombre: 'del total' },
                    ]}
                    notas={p.detalle ? [p.detalle] : undefined}
                  />
                );
              }}
            />
            <Pie
              data={datos}
              dataKey="valor"
              nameKey="nombre"
              innerRadius="58%"
              outerRadius="96%"
              startAngle={90}
              endAngle={-270}
              stroke="var(--color-superficie)"
              strokeWidth={2}
              isAnimationActive={!reducido}
              labelLine={false}
              label={(props: unknown) => {
                const { cx, cy, midAngle, innerRadius, outerRadius, percent, index } = props as {
                  cx: number;
                  cy: number;
                  midAngle: number;
                  innerRadius: number;
                  outerRadius: number;
                  percent: number;
                  index: number;
                };
                // Solo donde cabe: en una tajada angosta, cortado no se lee.
                if (percent < 0.07) return <g />;
                const r = innerRadius + (outerRadius - innerRadius) / 2;
                return (
                  <text
                    x={cx + r * Math.cos(-midAngle * RADIANES)}
                    y={cy + r * Math.sin(-midAngle * RADIANES)}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={12}
                    fontWeight={600}
                    fill={textoSobre(datos[index]?.color ?? '')}
                  >
                    {Math.round(percent * 100)} %
                  </text>
                );
              }}
            >
              {datos.map((p) => (
                <Cell key={p.nombre} fill={p.color} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-base font-semibold text-tinta">{centro.valor}</span>
          <span className="text-xs text-tinta-suave">{centro.texto}</span>
        </div>
      </div>

      {/* Dos renglones por parte: el nombre con su monto, y debajo el porcentaje.
          En uno solo, al lado de la torta, los nombres quedaban cortados. */}
      <ul className="w-full min-w-0 flex-1 space-y-3">
        {datos.map((p) => (
          <li key={p.nombre} className="text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2 text-tinta">
                <span aria-hidden className="size-3 shrink-0 rounded-[3px]" style={{ background: p.color }} />
                <span className="truncate" title={p.nombre}>
                  {p.nombre}
                </span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-tinta">{formatear(p.valor)}</span>
            </div>
            <p className="pl-5 text-xs text-tinta-suave">
              {formatearPorcentaje(pct(p.valor))}
              {p.detalle ? ` · ${p.detalle}` : ''}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

