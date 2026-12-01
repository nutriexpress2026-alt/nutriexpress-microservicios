'use client';

import { useId, useState, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronDown, Equal, Search } from 'lucide-react';
import { Paginacion } from '@/components/ui/Paginacion';
import type { Comparacion } from '@/types';
import { formatearCantidad } from '@/lib/formato';
import { variacion } from '@/lib/series';

/**
 * Las dos formas en que un reporte muestra sus datos: la cifra del encabezado
 * y la tabla del detalle.
 *
 * Van juntas y en el mismo orden en los cuatro reportes: primero la respuesta,
 * después el detalle. Quien abre la pantalla quiere saber cómo fue el período,
 * no leer una tabla.
 */

/* ------------------------------------------------------------------ */
/* Cifras                                                              */
/* ------------------------------------------------------------------ */

/** Cuánto cambió una cifra frente al período anterior (`comparacion` del reporte). */
export interface CambioCifra {
  /** En porcentaje. Nulo si no hay con qué comparar: entonces no se muestra. */
  porcentaje: number | null;
  /** Completa «… que en»: «octubre», «los 7 días anteriores». */
  etiqueta?: string;
  /** Qué es buena noticia. Sin esto, el cambio se dice sin opinar (gastar más no es malo en sí). */
  mejorSi?: 'sube' | 'baja';
}

/**
 * Cuánto cambió una cifra del resumen. Sin comparación no hay cambio que
 * mostrar.
 */
export function cambioDe<R>(
  resumen: R,
  comparacion: Comparacion<R> | null,
  leer: (resumen: R) => number | null,
  mejorSi?: CambioCifra['mejorSi'],
): CambioCifra | undefined {
  if (!comparacion) return undefined;
  return {
    porcentaje: variacion(leer(resumen), leer(comparacion.resumen)),
    etiqueta: comparacion.etiqueta,
    mejorSi,
  };
}

export function Cifra({
  etiqueta,
  valor,
  destacada = false,
  negativa = false,
  ayuda,
  cambio,
}: {
  etiqueta: string;
  valor: string;
  /** Una por reporte: la que responde la pregunta principal. */
  destacada?: boolean;
  /** Una cifra que es una pérdida: una ganancia bajo cero. */
  negativa?: boolean;
  /** Qué significa la cifra, en una línea debajo. */
  ayuda?: string;
  cambio?: CambioCifra;
}) {
  return (
    <div className="superficie-tarjeta rounded-2xl p-4">
      <p className="text-xs font-medium text-tinta-suave">{etiqueta}</p>
      <p
        className={`mt-1 text-2xl font-semibold tabular-nums ${
          negativa ? 'text-peligro' : destacada ? 'text-marca-300' : 'text-tinta'
        }`}
      >
        {valor}
      </p>
      {cambio && <Cambio {...cambio} />}
      {ayuda && <p className="mt-1.5 text-xs leading-snug text-tinta-suave">{ayuda}</p>}
    </div>
  );
}

/**
 * Menos que esto (en %) es casi igual: no se pinta ni de bien ni de mal. Es el
 * mismo límite de las conclusiones (`cambioNotable` en ms-reportes). Un 1 % menos
 * en rojo alarma por algo que pasa cualquier mes.
 */
const CAMBIO_NOTABLE = 3;

/** «6,9 % más que en octubre»: con una flecha y con palabras, no solo con un color. */
function Cambio({ porcentaje, etiqueta, mejorSi }: CambioCifra) {
  if (porcentaje === null) return null;
  const que = etiqueta ? ` que en ${etiqueta}` : '';
  if (Math.abs(porcentaje) < 0.5) {
    return (
      <p className="mt-1 flex items-start gap-1 text-xs text-tinta-suave">
        <Equal className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Igual{que}
      </p>
    );
  }
  const sube = porcentaje > 0;
  const bueno = mejorSi && Math.abs(porcentaje) >= CAMBIO_NOTABLE ? (mejorSi === 'sube') === sube : null;
  const Flecha = sube ? ArrowUpRight : ArrowDownRight;
  return (
    <p
      className={`mt-1 flex items-start gap-1 text-xs font-medium ${
        bueno === null ? 'text-tinta-suave' : bueno ? 'text-marca-300' : 'text-peligro'
      }`}
    >
      <Flecha className="mt-px size-3.5 shrink-0" aria-hidden />
      {formatearCantidad(Math.abs(porcentaje))} % {sube ? 'más' : 'menos'}
      {que}
    </p>
  );
}

/** Fila de cifras del encabezado. */
export function Cifras({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>;
}

/* ------------------------------------------------------------------ */
/* Tablas                                                              */
/* ------------------------------------------------------------------ */

export interface ColumnaTabla<F> {
  titulo: string;
  /** Las numéricas van a la derecha, que es donde se comparan de un vistazo. */
  numerica?: boolean;
  celda: (fila: F) => ReactNode;
}

interface PropsTabla<F> {
  columnas: ColumnaTabla<F>[];
  filas: F[];
  clave: (fila: F, indice: number) => string | number;
  /** Cómo se llaman las filas, en plural, para el pie: «pedidos», «productos». */
  nombre?: string;
  porPagina?: number;
  /** El texto de una fila en el que se busca. Con esto aparece el buscador. */
  buscarEn?: (fila: F) => string;
}

/**
 * Tabla del detalle.
 *
 * Envuelta en su propio desplazamiento horizontal: una tabla ancha no debe
 * arrastrar la página entera en un teléfono. `plegada`: un detalle largo que se
 * abre solo si hace falta (un mes de inventario son miles de líneas).
 */
export function TablaReporte<F>({
  titulo,
  descripcion,
  plegada = false,
  ...tabla
}: PropsTabla<F> & { titulo: string; descripcion?: string; plegada?: boolean }) {
  const [abierta, setAbierta] = useState(!plegada);
  const id = useId();
  const encabezado = (
    <>
      <span className="block text-base font-semibold text-tinta">{titulo}</span>
      {descripcion && <span className="mt-0.5 block text-sm font-normal text-tinta-suave">{descripcion}</span>}
    </>
  );

  return (
    <section className="superficie-tarjeta overflow-hidden rounded-2xl">
      {plegada ? (
        <h2>
          <button
            type="button"
            aria-expanded={abierta}
            aria-controls={id}
            onClick={() => setAbierta(!abierta)}
            className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-superficie-suave"
          >
            <span className="min-w-0">{encabezado}</span>
            <span className="flex shrink-0 items-center gap-1.5 text-sm font-normal text-tinta-suave">
              {abierta ? 'Ocultar' : 'Ver'}
              <ChevronDown className={`size-4 transition-transform ${abierta ? 'rotate-180' : ''}`} aria-hidden />
            </span>
          </button>
        </h2>
      ) : (
        <h2 className="px-5 py-4">{encabezado}</h2>
      )}
      {abierta && (
        <div id={id} className="border-t border-borde">
          <TablaDatos {...tabla} />
        </div>
      )}
    </section>
  );
}

/** Sin tildes ni mayúsculas: «limon» encuentra «Limón». */
const normalizado = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * La tabla sola, sin su tarjeta: la usan `TablaReporte` y la vista «Tabla» de
 * cada gráfico, que muestra las mismas cifras sin depender de los colores ni
 * de pasar el ratón por encima.
 *
 * De a diez filas por página: nadie decide nada leyendo cinco mil seguidas.
 */
export function TablaDatos<F>({
  columnas,
  filas,
  clave,
  nombre = 'filas',
  porPagina = 10,
  buscarEn,
}: PropsTabla<F>) {
  const [pagina, setPagina] = useState(1);
  const [busqueda, setBusqueda] = useState('');

  const buscado = normalizado(busqueda.trim());
  const encontradas = buscado && buscarEn ? filas.filter((f) => normalizado(buscarEn(f)).includes(buscado)) : filas;
  const paginas = Math.max(1, Math.ceil(encontradas.length / porPagina));
  // Si al filtrar quedan menos páginas, no se queda en una que ya no existe.
  const actual = Math.min(pagina, paginas);
  const desde = (actual - 1) * porPagina;
  const visibles = encontradas.slice(desde, desde + porPagina);

  if (filas.length === 0) {
    return <p className="px-5 py-4 text-sm text-tinta-suave">Sin datos en el período seleccionado.</p>;
  }

  return (
    <>
      {buscarEn && filas.length > porPagina && (
        <label className="relative block border-b border-borde px-5 py-3">
          <span className="sr-only">Buscar entre {nombre}</span>
          <Search className="pointer-events-none absolute left-8 top-1/2 size-4 -translate-y-1/2 text-tinta-tenue" aria-hidden />
          <input
            type="search"
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              setPagina(1);
            }}
            placeholder={`Buscar entre ${filas.length.toLocaleString('es-BO')} ${nombre}…`}
            className="w-full rounded-lg border border-borde bg-superficie-alta py-2 pl-9 pr-3 text-sm text-tinta outline-none placeholder:text-tinta-tenue focus:border-marca-500/60"
          />
        </label>
      )}

      {encontradas.length === 0 ? (
        <p className="px-5 py-4 text-sm text-tinta-suave">No hay {nombre} con «{busqueda.trim()}».</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-borde text-xs text-tinta-suave">
                {columnas.map((c) => (
                  <th
                    key={c.titulo}
                    scope="col"
                    className={`px-3 py-2.5 font-medium first:pl-5 last:pr-5 ${
                      c.numerica ? 'text-right' : 'text-left'
                    }`}
                  >
                    {c.titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {visibles.map((fila, i) => (
                <tr key={clave(fila, desde + i)}>
                  {columnas.map((c) => (
                    <td
                      key={c.titulo}
                      className={`px-3 py-2.5 first:pl-5 last:pr-5 ${
                        c.numerica
                          ? 'whitespace-nowrap text-right tabular-nums text-tinta'
                          : 'text-left text-tinta-suave'
                      }`}
                    >
                      {c.celda(fila)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {paginas > 1 && (
        <div className="px-5 pb-4">
          <Paginacion
            pagina={actual}
            paginas={paginas}
            total={encontradas.length}
            nombre={nombre}
            onCambiar={setPagina}
          />
        </div>
      )}
    </>
  );
}
