'use client';

import { columnasGanancia } from './Ganancia';
import { ColumnasDestacadas, ListaBarras, TarjetaGrafico } from './Graficos';
import { GRUPOS, GruposDeProductos } from './GraficosDecision';
import { TablaDatos, TablaReporte } from './PiezasReporte';
import type { DiaSemana, HoraReporte, LineaProductoReporte, ProductoEnGrupo } from '@/types';
import { formatearBs, formatearBsCorto, formatearCantidad } from '@/lib/formato';
import { deCada100, plural, principales } from '@/lib/series';

/**
 * Las preguntas que el reporte de ventas y el de pedidos tienen en común: qué
 * días, a qué hora, qué productos y qué hacer con cada uno. Cada tarjeta
 * aparece solo si hay datos suficientes para responderla.
 */

/** Lo que cuenta cada reporte. */
type Cosa = 'ventas' | 'pedidos';
const TITULO_COLUMNA: Record<Cosa, string> = { ventas: 'Ventas', pedidos: 'Pedidos' };

/* ------------------------------------------------------------------ */
/* Qué días                                                            */
/* ------------------------------------------------------------------ */

/** Si el mejor día no pasa al más flojo en más de esto, todos son parecidos. */
const DIFERENCIA_ENTRE_DIAS = 1.2;

/** En ventas se compara lo vendido; en pedidos, cuántos entran (la cocina y el reparto). */
export function TarjetaSemana({ semana, cosa }: { semana: DiaSemana[]; cosa: Cosa }) {
  const medida = cosa === 'ventas' ? 'total' : 'cantidad';
  const abiertos = semana.filter((d) => d[medida] > 0).sort((a, b) => b[medida] - a[medida]);
  if (abiertos.length < 3) return null;
  const mejor = abiertos[0];
  const peor = abiertos[abiertos.length - 1];
  const formatear = (v: number) => (medida === 'total' ? formatearBsCorto(v) : formatearCantidad(v));
  const decir = (v: number) => (medida === 'total' ? formatearBsCorto(v) : `${formatearCantidad(v)} pedidos`);

  return (
    <TarjetaGrafico
      titulo={medida === 'total' ? '¿Qué días se vende más?' : '¿Qué días entran más pedidos?'}
      respuesta={
        mejor[medida] >= peor[medida] * DIFERENCIA_ENTRE_DIAS ? (
          <>
            El <strong>{mejor.dia.toLowerCase()}</strong> es el día más fuerte, con{' '}
            <strong>{decir(mejor[medida])}</strong> en promedio. El {peor.dia.toLowerCase()} es el más flojo,
            con {decir(peor[medida])}.
          </>
        ) : (
          <>Todos los días son parecidos: ninguno se destaca.</>
        )
      }
      ayuda="Cada columna es un día de la semana y su altura es lo normal de ese día: el promedio de todos los lunes, de todos los martes, y así. La de color más fuerte es la más alta. Sirve para decidir cuánto preparar y cuánta gente poner cada día."
      tabla={
        <TablaDatos
          filas={semana}
          clave={(d) => d.dia}
          columnas={[
            { titulo: 'Día', celda: (d) => d.dia },
            {
              titulo: `${TITULO_COLUMNA[cosa]} por día`,
              numerica: true,
              celda: (d) => formatearCantidad(d.cantidad),
            },
            { titulo: 'Se vende por día', numerica: true, celda: (d) => formatearBs(d.total) },
          ]}
        />
      }
    >
      <ColumnasDestacadas
        columnas={semana.map((d) => ({
          etiqueta: d.dia.slice(0, 3),
          titulo: `Un ${d.dia.toLowerCase()} normal`,
          valor: d[medida],
          notas:
            cosa === 'ventas'
              ? [`${formatearCantidad(d.cantidad)} ventas`]
              : [`Se venden ${formatearBsCorto(d.total)}`],
        }))}
        formatear={formatear}
        nombre={cosa === 'ventas' ? 'vendidos' : 'pedidos'}
        etiqueta={`Promedio de cada día de la semana: ${cosa === 'ventas' ? 'lo vendido' : 'los pedidos'}`}
      />
    </TarjetaGrafico>
  );
}

/* ------------------------------------------------------------------ */
/* A qué hora                                                          */
/* ------------------------------------------------------------------ */

const franja = (hora: number) => `De ${hora}:00 a ${hora + 1}:00`;

export function TarjetaHoras({ horas, cosa }: { horas: HoraReporte[]; cosa: Cosa }) {
  const total = horas.reduce((s, h) => s + h.cantidad, 0);
  // Con pocas, la «hora pico» es casualidad.
  if (horas.length < 3 || total < 10) return null;
  const mejor = horas.reduce((a, b) => (b.cantidad > a.cantidad ? b : a));

  return (
    <TarjetaGrafico
      titulo={`¿A qué hora hay más ${cosa}?`}
      respuesta={
        <>
          <strong>{franja(mejor.hora)}</strong>: en esa hora {cosa === 'ventas' ? 'se hacen' : 'entran'}{' '}
          <strong>{deCada100(mejor.cantidad, total)} de cada 100</strong> {cosa}.
        </>
      }
      ayuda={`Cada columna es una hora del día y su altura es la cantidad de ${cosa} de esa hora, sumando todos los días del período. La de color más fuerte es la hora con más movimiento: ahí conviene tener todo listo y a todo el personal.`}
      tabla={
        <TablaDatos
          filas={horas}
          clave={(h) => h.hora}
          porPagina={24}
          columnas={[
            { titulo: 'Hora', celda: (h) => franja(h.hora) },
            { titulo: TITULO_COLUMNA[cosa], numerica: true, celda: (h) => h.cantidad },
            { titulo: 'De cada 100', numerica: true, celda: (h) => deCada100(h.cantidad, total) },
            { titulo: 'Se vendió', numerica: true, celda: (h) => formatearBs(h.total) },
          ]}
        />
      }
    >
      <ColumnasDestacadas
        columnas={horas.map((h) => ({
          etiqueta: `${h.hora}:00`,
          titulo: franja(h.hora),
          valor: h.cantidad,
          notas: [`Se vendieron ${formatearBsCorto(h.total)}`],
        }))}
        formatear={(n) => String(n)}
        nombre={cosa}
        cifras="mayor"
        etiqueta={`Cantidad de ${cosa} en cada hora del día`}
      />
    </TarjetaGrafico>
  );
}

/* ------------------------------------------------------------------ */
/* Qué productos                                                       */
/* ------------------------------------------------------------------ */

export function TarjetaMasVendidos({ productos }: { productos: LineaProductoReporte[] }) {
  if (productos.length < 2) return null;
  const { barras, resto } = principales(
    productos.map((p) => ({
      nombre: p.nombre,
      valor: p.importe,
      detalle: plural(p.unidades, 'unidad vendida', 'unidades vendidas'),
    })),
  );
  const total = productos.reduce((s, p) => s + p.importe, 0);
  const tres = barras.slice(0, 3).reduce((s, b) => s + b.valor, 0);

  return (
    <TarjetaGrafico
      titulo="¿Qué productos venden más?"
      respuesta={
        <>
          <strong>{barras[0].nombre}</strong> es el que más dinero trae: <strong>{formatearBsCorto(barras[0].valor)}</strong>.
          {productos.length > 4 && (
            <>
              {' '}
              Los tres primeros suman {deCada100(tres, total)} de cada Bs 100 vendidos.
            </>
          )}
        </>
      }
      ayuda="Cada fila es un producto, del que más dinero trae al que menos. Mientras más larga la barra, más se vendió. Vender mucho no siempre es ganar mucho: eso se ve en «¿Qué hacer con cada producto?»."
      tabla={
        <TablaDatos
          filas={productos}
          clave={(p) => p.idProducto}
          nombre="productos"
          columnas={[
            { titulo: 'Producto', celda: (p) => p.nombre },
            { titulo: 'Unidades', numerica: true, celda: (p) => p.unidades },
            { titulo: 'Se vendió', numerica: true, celda: (p) => formatearBs(p.importe) },
          ]}
        />
      }
    >
      <ListaBarras
        filas={barras.map((b) => ({ ...b, cifra: formatearBsCorto(b.valor) }))}
        dosColumnas
        etiqueta="Los productos que más venden, en bolivianos"
        pie={resto ? `Los otros ${resto.cuantos} productos suman ${formatearBsCorto(resto.suma)}.` : undefined}
      />
    </TarjetaGrafico>
  );
}

/** El menú ordenado en cuatro grupos, cada uno con lo que conviene hacer. */
export function TarjetaGrupos({ grupos }: { grupos: ProductoEnGrupo[] }) {
  if (grupos.length === 0) return null;
  const nombreDe = new Map(GRUPOS.map((g) => [g.grupo, g.titulo]));
  return (
    <TarjetaGrafico
      titulo="¿Qué hacer con cada producto?"
      respuesta="Cada producto está en un grupo según cuánto se vende y cuánta ganancia deja cada unidad."
      ayuda="«Se vende mucho» quiere decir que llega al menos al 70 % de lo que vende un producto promedio. «Deja buena ganancia» quiere decir que cada unidad deja lo mismo o más que el promedio de todo lo vendido. Son ideas para decidir, no órdenes: un producto que deja poco puede servir para atraer clientes."
      tabla={
        <TablaDatos
          filas={grupos}
          clave={(p) => p.idProducto}
          nombre="productos"
          columnas={[
            { titulo: 'Producto', celda: (p) => p.nombre },
            { titulo: 'Qué hacer', celda: (p) => nombreDe.get(p.grupo) ?? p.grupo },
            { titulo: 'Se vendieron', numerica: true, celda: (p) => p.unidades },
            { titulo: 'Cada uno deja', numerica: true, celda: (p) => formatearBs(p.gananciaPorUnidad) },
            { titulo: 'Ganancia total', numerica: true, celda: (p) => formatearBs(p.ganancia) },
          ]}
        />
      }
    >
      <GruposDeProductos productos={grupos} />
    </TarjetaGrafico>
  );
}

/** El detalle de cada producto, con lo que costó y lo que dejó. */
export function TablaProductos({ productos }: { productos: LineaProductoReporte[] }) {
  return (
    <TablaReporte
      titulo="Cada producto, con su ganancia"
      descripcion="Lo que se vendió, lo que costó y lo que quedó"
      filas={productos}
      clave={(p) => p.idProducto}
      nombre="productos"
      buscarEn={(p) => p.nombre}
      columnas={[
        { titulo: 'Producto', celda: (p) => p.nombre },
        { titulo: 'Unidades', numerica: true, celda: (p) => p.unidades },
        { titulo: 'Se vendió', numerica: true, celda: (p) => formatearBs(p.importe) },
        ...columnasGanancia<LineaProductoReporte>(),
      ]}
    />
  );
}
