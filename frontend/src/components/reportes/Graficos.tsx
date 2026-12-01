'use client';

import { useMemo, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartColumn, CircleQuestionMark, Table2 } from 'lucide-react';
import type { BarraRanking, PuntoTiempo } from '@/lib/series';

/**
 * Los gráficos de los reportes: la tarjeta, las piezas comunes, las columnas y
 * las listas de barras. Los que responden una decisión (comparar con antes, de
 * cada 100, qué prometer, qué hacer con cada producto) están en
 * `GraficosDecision.tsx`.
 *
 * Los leen personas que deciden en el negocio, no técnicos. Por eso cada
 * `TarjetaGrafico`:
 *
 * 1. Pregunta lo que preguntaría el dueño («¿Qué días se vende más?»).
 * 2. **Responde arriba, en una frase**, antes del dibujo.
 * 3. Explica cómo se lee el dibujo, para quien lo necesite.
 * 4. Tiene la tabla con las mismas cifras, que se lee sin ver los colores y sin
 *    pasar el ratón por encima.
 *
 * Los colores salen del tema (`--color-marca-400` y `--grafico-1..8`, ver
 * `globals.css`): el gráfico cambia con el tema y el modo de la cuenta.
 */

/** El color de una serie sola: el de la marca del tema. */
export const COLOR_MARCA = 'var(--color-marca-400)';
/** La misma marca, más tenue: lo que acompaña a la columna destacada. */
export const COLOR_MARCA_TENUE = `color-mix(in srgb, ${COLOR_MARCA} 38%, transparent)`;
export const COLOR_PERDIDA = 'var(--color-peligro)';
export const COLOR_AVISO = 'var(--color-aviso)';
export const COLOR_OTROS = 'var(--color-tinta-tenue)';
export const TEXTO_EJE = { fill: 'var(--color-tinta-suave)', fontSize: 12 };
/** Cómo se ve una cifra escrita en un gráfico. */
export const TEXTO_CIFRA = { fontSize: 12, fontWeight: 600, fill: 'var(--color-tinta)' };

/**
 * Los colores de lo que tiene identidad propia, en su orden fijo (validado de a
 * pares vecinos).
 */
export const COLOR_SERIE = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `var(--grafico-${n})`);

/**
 * Cada método de pago con su color, siempre el mismo: si un filtro deja solo
 * el QR, el QR no cambia de color.
 */
const COLOR_METODO: Record<string, string> = {
  Efectivo: COLOR_SERIE[0],
  QR: COLOR_SERIE[1],
  Tarjeta: COLOR_SERIE[2],
};
export const colorMetodoPago = (metodo: string) => COLOR_METODO[metodo] ?? COLOR_SERIE[3];

/**
 * Cómo terminó un pedido. No son el color del tema ni el rojo de las alertas: en
 * el tema «niños» la marca es naranja y se confundían. Estos tres se distinguen
 * entre sí en los seis temas, también para quien no distingue los colores.
 */
export const COLOR_PEDIDO = {
  entregado: COLOR_SERIE[2],
  enCurso: COLOR_SERIE[0],
  cancelado: COLOR_SERIE[1],
};

const numeroDeEje = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 1, useGrouping: 'always' });
/** «24.000», para los ejes. Abreviado salía «24 k», «6 K» o «1,8 K», según el número. */
export const formatearEje = (valor: number) => numeroDeEje.format(valor);
/** Entra «100.000» sin cortarse. */
export const ANCHO_EJE = 60;

/* ------------------------------------------------------------------ */
/* Movimiento reducido y pantallas angostas                            */
/* ------------------------------------------------------------------ */

const consultaMovimiento = '(prefers-reduced-motion: reduce)';

function suscribirMovimiento(avisar: () => void) {
  const consulta = window.matchMedia?.(consultaMovimiento);
  consulta?.addEventListener('change', avisar);
  return () => consulta?.removeEventListener('change', avisar);
}

/** Quien pidió menos movimiento al sistema ve los gráficos sin animación. */
export function useMovimientoReducido(): boolean {
  return useSyncExternalStore(
    suscribirMovimiento,
    () => window.matchMedia?.(consultaMovimiento).matches ?? false,
    () => false,
  );
}

/**
 * El mismo objeto mientras su contenido no cambie.
 *
 * Las pantallas arman los datos de cada gráfico en cada dibujo (por ejemplo, con
 * cada tecla en el diálogo del correo). Para Recharts un arreglo nuevo es un
 * dato nuevo: vuelve a animar las barras y esconde las cifras mientras tanto.
 */
export function useEstable<T>(valor: T): T {
  const clave = JSON.stringify(valor);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- se compara por contenido
  return useMemo(() => valor, [clave]);
}

const consultaAngosta = '(max-width: 480px)';

function suscribirAncho(avisar: () => void) {
  const consulta = window.matchMedia?.(consultaAngosta);
  consulta?.addEventListener('change', avisar);
  return () => consulta?.removeEventListener('change', avisar);
}

/** En un teléfono no entran todas las cifras escritas sobre las columnas. */
export function useAngosto(): boolean {
  return useSyncExternalStore(
    suscribirAncho,
    () => window.matchMedia?.(consultaAngosta).matches ?? false,
    () => false,
  );
}

/* ------------------------------------------------------------------ */
/* Tarjeta: la pregunta, la respuesta, el gráfico y su tabla           */
/* ------------------------------------------------------------------ */

export function TarjetaGrafico({
  titulo,
  respuesta,
  ayuda,
  tabla,
  children,
}: {
  /** La pregunta que responde, en palabras de quien la hace. */
  titulo: string;
  /** La respuesta, en una frase. Las cifras clave van en `<strong>`. */
  respuesta?: ReactNode;
  /** Cómo se lee el dibujo, para quien lo necesite. */
  ayuda: string;
  /** Las mismas cifras en una tabla (`TablaDatos`). */
  tabla: ReactNode;
  children: ReactNode;
}) {
  const [vista, setVista] = useState<'grafico' | 'tabla'>('grafico');

  return (
    <section className="superficie-tarjeta flex min-w-0 flex-col overflow-hidden rounded-2xl">
      {/* En pantallas anchas el botón Gráfico/Tabla va arriba a la derecha. En el
          teléfono baja: al lado dejaba la respuesta, que es lo primero que se
          lee, en una tira angosta. */}
      <header className="flex flex-col items-start gap-3 px-5 pt-4 sm:flex-row sm:justify-between">
        <div className="min-w-0 sm:flex-1">
          <h2 className="text-base font-semibold text-tinta">{titulo}</h2>
          {respuesta && (
            <p className="mt-1 text-[15px] leading-snug text-tinta-suave [&_strong]:font-semibold [&_strong]:text-tinta">
              {respuesta}
            </p>
          )}
        </div>
        <div
          role="group"
          aria-label={`Ver «${titulo}» como`}
          className="flex shrink-0 rounded-lg border border-borde p-0.5 text-xs"
        >
          {(['grafico', 'tabla'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={vista === v}
              onClick={() => setVista(v)}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors ${
                vista === v
                  ? 'bg-superficie-suave text-tinta'
                  : 'text-tinta-suave hover:text-tinta'
              }`}
            >
              {v === 'grafico' ? (
                <ChartColumn className="size-3.5" aria-hidden />
              ) : (
                <Table2 className="size-3.5" aria-hidden />
              )}
              {v === 'grafico' ? 'Gráfico' : 'Tabla'}
            </button>
          ))}
        </div>
      </header>

      {vista === 'grafico' ? (
        <>
          <div className="flex-1 px-3 pb-4 pt-5 sm:px-5">{children}</div>
          <details className="group border-t border-borde px-5 py-3 text-sm text-tinta-suave">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 transition-colors hover:text-tinta [&::-webkit-details-marker]:hidden">
              <CircleQuestionMark className="size-4" aria-hidden />
              ¿Cómo se lee?
            </summary>
            <p className="mt-2 leading-relaxed">{ayuda}</p>
          </details>
        </>
      ) : (
        <div className="mt-4 border-t border-borde">{tabla}</div>
      )}
    </section>
  );
}

/**
 * Las tarjetas de a dos en pantallas anchas y de a una en el teléfono. Cada una
 * aparece solo si tiene algo que decir: si queda una suelta al final, ocupa las
 * dos columnas en vez de dejar un hueco.
 */
export function Tablero({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-5 empty:hidden lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Piezas comunes                                                      */
/* ------------------------------------------------------------------ */

/** Una fila del recuadro: primero la cifra, que es lo que se busca. */
export interface FilaRecuadro {
  valor: string;
  nombre: string;
  /** Color de la serie: se marca con una rayita, no con el texto. */
  color?: string;
}

export function Recuadro({ titulo, filas, notas }: { titulo: string; filas: FilaRecuadro[]; notas?: string[] }) {
  return (
    <div className="min-w-40 rounded-xl border border-borde-fuerte bg-superficie-alta px-3 py-2 text-xs shadow-xl">
      <p className="mb-1.5 font-medium text-tinta-suave first-letter:uppercase">{titulo}</p>
      <ul className="space-y-1">
        {filas.map((f) => (
          <li key={f.nombre} className="flex items-center gap-2">
            {f.color && (
              <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: f.color }} />
            )}
            <span className="font-semibold tabular-nums text-tinta">{f.valor}</span>
            <span className="text-tinta-suave">{f.nombre}</span>
          </li>
        ))}
      </ul>
      {notas?.map((n) => (
        <p key={n} className="mt-1 text-tinta-suave">
          {n}
        </p>
      ))}
    </div>
  );
}

/** Leyenda: la marca del color y el nombre en el color del texto. */
export function Leyenda({
  series,
}: {
  /** `linea` y `punteada`: la serie se dibuja así; la marca de la leyenda también. */
  series: { nombre: string; color: string; forma?: 'cuadro' | 'linea' | 'punteada' }[];
}) {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 px-2 text-sm text-tinta-suave">
      {series.map((s) => (
        <li key={s.nombre} className="flex items-center gap-2">
          {s.forma === 'linea' || s.forma === 'punteada' ? (
            <span
              aria-hidden
              className="w-5"
              style={{ borderTop: `2.5px ${s.forma === 'punteada' ? 'dashed' : 'solid'} ${s.color}` }}
            />
          ) : (
            <span aria-hidden className="size-3 rounded-[3px]" style={{ background: s.color }} />
          )}
          {s.nombre}
        </li>
      ))}
    </ul>
  );
}

/** Lo que Recharts entrega a una forma o a una etiqueta: interesa el rectángulo. */
export interface Rectangulo {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

/** El rectángulo con ancho y alto positivos (para los negativos, Recharts los da al revés). */
export function normalizar({ x = 0, y = 0, width = 0, height = 0 }: Rectangulo) {
  return {
    x: width < 0 ? x + width : x,
    y: height < 0 ? y + height : y,
    w: Math.abs(width),
    h: Math.abs(height),
  };
}

/**
 * Columna con la punta redondeada (4 px) del lado del dato y recta del lado del
 * cero, de donde crece. En las negativas la punta queda del otro lado.
 *
 * `separada`: en una columna apilada, cada parte lleva un borde del color de la
 * tarjeta, que deja 2 px de aire entre una parte y la siguiente.
 */
function formaColumna(haciaAbajo = false, separada = false) {
  return function FormaColumna(props: unknown): ReactElement {
    const p = props as Rectangulo & { fill?: string };
    const { x, y, w, h } = normalizar(p);
    if (w <= 0 || h <= 0) return <g />;
    const r = Math.min(4, w / 2, h / 2);
    const [x1, y1] = [x + w, y + h];
    const d = haciaAbajo
      ? `M${x},${y} H${x1} V${y1 - r} Q${x1},${y1} ${x1 - r},${y1} H${x + r} Q${x},${y1} ${x},${y1 - r} Z`
      : `M${x},${y1} V${y + r} Q${x},${y} ${x + r},${y} H${x1 - r} Q${x1},${y} ${x1},${y + r} V${y1} Z`;
    return separada ? (
      <path d={d} fill={p.fill} stroke="var(--color-superficie)" strokeWidth={2} />
    ) : (
      <path d={d} fill={p.fill} />
    );
  };
}

/** El promedio: una línea punteada para ver qué quedó por encima y por debajo. */
export interface Promedio {
  valor: number;
  /** «Un día normal: Bs 835». Va en la leyenda: escrito sobre la línea lo tapaban las columnas. */
  texto: string;
}

const COLOR_PROMEDIO = 'var(--color-tinta-suave)';

export const lineaDePromedio = ({ valor }: Promedio) => (
  <ReferenceLine y={valor} stroke={COLOR_PROMEDIO} strokeWidth={1.5} strokeDasharray="5 4" />
);

export const LeyendaPromedio = ({ promedio }: { promedio: Promedio }) => (
  <Leyenda series={[{ nombre: promedio.texto, color: COLOR_PROMEDIO, forma: 'punteada' }]} />
);

/* ------------------------------------------------------------------ */
/* Columnas en el tiempo                                               */
/* ------------------------------------------------------------------ */

export interface SerieTiempo<V extends Record<string, number>> {
  clave: keyof V & string;
  nombre: string;
  color: string;
  /** Se dibuja hacia abajo del cero: las salidas frente a las entradas. */
  haciaAbajo?: boolean;
}

/**
 * Una columna por día (o por mes) del período.
 *
 * Solo la columna más alta lleva su cifra escrita: una cifra en cada columna
 * no la lee nadie. Las demás están en el recuadro al pasar el ratón y en la
 * tabla. Con dos series, una crece hacia arriba y la otra hacia abajo del cero.
 */
export function ColumnasEnElTiempo<V extends Record<string, number>>({
  datos,
  series,
  formatear,
  notas,
  promedio,
  etiqueta,
  enteros = false,
}: {
  datos: PuntoTiempo<V>[];
  series: SerieTiempo<V>[];
  formatear: (valor: number) => string;
  /** Líneas extra del recuadro de cada período. */
  notas?: (punto: PuntoTiempo<V>) => string[];
  promedio?: Promedio;
  /** Qué muestra el gráfico, para los lectores de pantalla. */
  etiqueta: string;
  /** El eje cuenta cosas enteras (ventas, pedidos): sin decimales. */
  enteros?: boolean;
}) {
  const reducido = useMovimientoReducido();
  const datosEstables = useEstable(datos);
  const seriesEstables = useEstable(series);
  const conNegativos = series.some((s) => s.haciaAbajo);

  // Las series hacia abajo se dibujan con su valor negativo; el recuadro y la
  // tabla las muestran en positivo.
  const filas = useMemo(
    () =>
      datosEstables.map((d) => {
        const fila: Record<string, number | string> = { ...d };
        for (const s of seriesEstables) if (s.haciaAbajo) fila[s.clave] = -d[s.clave];
        return fila;
      }),
    [datosEstables, seriesEstables],
  );
  const formas = useMemo(
    () => seriesEstables.map((s) => formaColumna(Boolean(s.haciaAbajo), seriesEstables.length > 1)),
    [seriesEstables],
  );

  const principal = series[0];
  const maximo = series.length === 1 ? Math.max(...datos.map((d) => d[principal.clave])) : 0;
  const indiceMaximo = maximo > 0 ? datos.findIndex((d) => d[principal.clave] === maximo) : -1;

  return (
    <div role="figure" aria-label={etiqueta}>
      {series.length > 1 && <Leyenda series={series} />}
      {promedio && <LeyendaPromedio promedio={promedio} />}
      <ResponsiveContainer width="100%" height={270} initialDimension={{ width: 600, height: 270 }}>
        <BarChart
          data={filas}
          margin={{ top: 22, right: 8, bottom: 0, left: 0 }}
          stackOffset={conNegativos ? 'sign' : undefined}
          barCategoryGap="18%"
        >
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
            allowDecimals={!enteros}
            tickFormatter={(v: number) => formatearEje(Math.abs(v))}
          />
          {conNegativos && <ReferenceLine y={0} stroke="var(--color-borde-fuerte)" />}
          <Tooltip
            cursor={{ fill: 'var(--color-superficie-suave)', opacity: 0.6 }}
            content={({ active, payload }) => {
              const punto = payload?.[0]?.payload as PuntoTiempo<V> | undefined;
              if (!active || !punto) return null;
              return (
                <Recuadro
                  titulo={punto.etiquetaLarga}
                  filas={series.map((s) => ({
                    valor: formatear(Math.abs(punto[s.clave])),
                    nombre: s.nombre,
                    color: series.length > 1 ? s.color : undefined,
                  }))}
                  notas={notas?.(punto)}
                />
              );
            }}
          />
          {series.map((s, i) => (
            <Bar
              key={s.clave}
              dataKey={String(s.clave)}
              name={s.nombre}
              fill={s.color}
              stackId={series.length > 1 ? 'periodo' : undefined}
              maxBarSize={28}
              isAnimationActive={!reducido}
              shape={formas[i]}
            >
              {s === principal && indiceMaximo >= 0 && (
                <LabelList
                  content={(props) => {
                    const { index, viewBox } = props as { index?: number; viewBox?: Rectangulo };
                    if (index !== indiceMaximo || !viewBox) return <g />;
                    const { x, y, w } = normalizar(viewBox);
                    return (
                      <text x={x + w / 2} y={y - 7} textAnchor="middle" {...TEXTO_CIFRA}>
                        {formatear(maximo)}
                      </text>
                    );
                  }}
                />
              )}
            </Bar>
          ))}
          {promedio && lineaDePromedio(promedio)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Columnas con una destacada                                          */
/* ------------------------------------------------------------------ */

export interface Columna {
  /** Corta, para el eje: «Lun», «11:00». */
  etiqueta: string;
  /** Completa, para el recuadro: «Lunes». */
  titulo: string;
  valor: number;
  /** Si las columnas significan cosas distintas (a tiempo, tarde). Sin él, se destaca la más alta. */
  color?: string;
  notas?: string[];
}

/**
 * Pocas columnas (los días, las horas, los tramos), con la más alta en el color
 * fuerte y las demás más tenues: se ve cuál es sin buscar. Con `cifras="todas"`
 * cada una lleva su cifra y el eje no hace falta.
 */
export function ColumnasDestacadas({
  columnas,
  formatear,
  nombre,
  cifras = 'todas',
  etiqueta,
}: {
  columnas: Columna[];
  formatear: (valor: number) => string;
  /** Qué es el valor, para el recuadro («en promedio»). */
  nombre: string;
  cifras?: 'todas' | 'mayor';
  etiqueta: string;
}) {
  const reducido = useMovimientoReducido();
  const angosto = useAngosto();
  const datos = useEstable(columnas);
  const forma = useMemo(() => formaColumna(), []);
  const maximo = Math.max(...datos.map((c) => c.valor), 0);
  const indiceMaximo = datos.findIndex((c) => c.valor === maximo);
  const todas = cifras === 'todas' && !(angosto && datos.length > 4);

  return (
    <div role="figure" aria-label={etiqueta}>
      <ResponsiveContainer width="100%" height={250} initialDimension={{ width: 500, height: 250 }}>
        <BarChart data={datos} margin={{ top: 24, right: 8, bottom: 0, left: todas ? 8 : 0 }} barCategoryGap="16%">
          {!todas && <CartesianGrid vertical={false} stroke="var(--color-borde)" />}
          <XAxis
            dataKey="etiqueta"
            tick={TEXTO_EJE}
            tickLine={false}
            axisLine={{ stroke: 'var(--color-borde-fuerte)' }}
            interval={datos.length <= 7 ? 0 : 'preserveStartEnd'}
            minTickGap={8}
          />
          <YAxis
            hide={todas}
            tick={TEXTO_EJE}
            tickLine={false}
            axisLine={false}
            width={ANCHO_EJE}
            tickCount={4}
            tickFormatter={formatearEje}
          />
          <Tooltip
            cursor={{ fill: 'var(--color-superficie-suave)', opacity: 0.6 }}
            content={({ active, payload }) => {
              const c = payload?.[0]?.payload as Columna | undefined;
              if (!active || !c) return null;
              return <Recuadro titulo={c.titulo} filas={[{ valor: formatear(c.valor), nombre }]} notas={c.notas} />;
            }}
          />
          <Bar dataKey="valor" maxBarSize={64} shape={forma} isAnimationActive={!reducido}>
            {datos.map((c, i) => (
              <Cell key={c.titulo} fill={c.color ?? (i === indiceMaximo ? COLOR_MARCA : COLOR_MARCA_TENUE)} />
            ))}
            <LabelList
              content={(props) => {
                const { index, viewBox } = props as { index?: number; viewBox?: Rectangulo };
                const c = index === undefined ? undefined : datos[index];
                if (!c || !viewBox || (!todas && index !== indiceMaximo)) return <g />;
                const { x, y, w } = normalizar(viewBox);
                return (
                  <text x={x + w / 2} y={y - 8} textAnchor="middle" {...TEXTO_CIFRA}>
                    {formatear(c.valor)}
                  </text>
                );
              }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lista de barras                                                     */
/* ------------------------------------------------------------------ */

export interface FilaBarra extends BarraRanking {
  /** La cifra escrita al lado del nombre. */
  cifra: string;
  color?: string;
}

/**
 * Una fila por nombre, en orden: el nombre **completo**, su cifra y la barra
 * debajo. No es un gráfico con ejes: en uno los nombres largos se cortan, y en
 * un teléfono casi no queda lugar para las barras.
 */
export function ListaBarras({
  filas,
  etiqueta,
  pie,
  dosColumnas = false,
}: {
  filas: FilaBarra[];
  /** En una tarjeta a lo ancho, en dos columnas: la segunda sigue a la primera. */
  dosColumnas?: boolean;
  /** Qué muestra la lista, para los lectores de pantalla. */
  etiqueta: string;
  /** Lo que no entró, en una frase: «Los otros 12 suman Bs 7.715». */
  pie?: string;
}) {
  const maximo = Math.max(...filas.map((f) => Math.abs(f.valor)), 0);
  return (
    <div className="px-1">
      <ol aria-label={etiqueta} className={dosColumnas ? 'gap-x-10 lg:columns-2' : undefined}>
        {filas.map((f, i) => (
          <li key={f.nombre} className="mb-3.5 break-inside-avoid">
            <div className="flex items-baseline justify-between gap-4 text-sm">
              <span className="min-w-0 text-tinta">
                <span className="mr-1.5 tabular-nums text-tinta-tenue">{i + 1}.</span>
                {f.nombre}
              </span>
              <span className={`shrink-0 font-semibold tabular-nums ${f.valor < 0 ? 'text-peligro' : 'text-tinta'}`}>
                {f.cifra}
              </span>
            </div>
            <div
              aria-hidden
              className="mt-1.5 h-2.5 overflow-hidden rounded-full"
              style={{ background: 'color-mix(in srgb, var(--color-tinta-tenue) 18%, transparent)' }}
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${maximo > 0 ? Math.max((Math.abs(f.valor) / maximo) * 100, 1) : 0}%`,
                  background: f.color ?? (f.valor < 0 ? COLOR_PERDIDA : COLOR_MARCA),
                }}
              />
            </div>
            {f.detalle && <p className="mt-1 text-xs text-tinta-suave">{f.detalle}</p>}
          </li>
        ))}
      </ol>
      {pie && <p className="mt-1 text-sm text-tinta-suave">{pie}</p>}
    </div>
  );
}
