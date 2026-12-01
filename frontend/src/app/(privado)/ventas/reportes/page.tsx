'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { RequierePermiso } from '@/components/RequierePermiso';
import { Selector } from '@/components/ui/Selector';
import { MarcoReporte } from '@/components/reportes/MarcoReporte';
import { Cifra, Cifras, TablaDatos, cambioDe } from '@/components/reportes/PiezasReporte';
import { LoMasImportante } from '@/components/reportes/LoMasImportante';
import { AvisoSinCosto, CifraGanancia } from '@/components/reportes/Ganancia';
import {
  ColumnasDestacadas,
  ListaBarras,
  Tablero,
  TarjetaGrafico,
  colorMetodoPago,
} from '@/components/reportes/Graficos';
import { AreaEnElTiempo, Carrera, Torta } from '@/components/reportes/GraficosDecision';
import {
  TablaProductos,
  TarjetaGrupos,
  TarjetaHoras,
  TarjetaMasVendidos,
  TarjetaSemana,
} from '@/components/reportes/TarjetasVenta';
import type { ProductoCatalogo, ReporteVentas } from '@/types';
import { formatearBs, formatearBsCorto, formatearCantidad } from '@/lib/formato';
import { agruparEnElTiempo, carrera, deCada100, esPorMes, plural, promedioPorDia } from '@/lib/series';

/**
 * RF-VEN-07 — reporte parametrizado de ventas por rango de fechas, producto y
 * vendedor (HU-28), exportable a PDF y enviable por correo electrónico.
 *
 * Lo lee quien decide en el negocio. Por eso va de lo general al detalle:
 * cuánto se vendió y se ganó (y si es más o menos que antes), lo más importante
 * en palabras, los gráficos —cada uno responde una pregunta— y, al final, la
 * ganancia de cada producto. Filtrado por un producto, todo es de ese producto.
 */
export default function PaginaReportes() {
  return (
    <RequierePermiso permiso="VENTA_LEER">
      <Reportes />
    </RequierePermiso>
  );
}

function Reportes() {
  const [idProducto, setIdProducto] = useState<number | null>(null);
  const [productos, setProductos] = useState<ProductoCatalogo[]>([]);
  const [idVendedor, setIdVendedor] = useState<number | null>(null);
  const [vendedores, setVendedores] = useState<{ id: number; nombre: string }[]>([]);

  useEffect(() => {
    // HU-28 · Los vendedores que vendieron alguna vez (los conoce ms-reportes).
    api
      .get<{ id: number; nombre: string }[]>('/reportes/ventas/vendedores')
      .then(setVendedores)
      .catch(() => {});
    api
      .get<ProductoCatalogo[]>('/catalogo')
      .then(setProductos)
      .catch(() => {
        // Sin la lista, el filtro por producto queda vacío y el reporte
        // general sigue funcionando. No vale interrumpir por eso.
      });
  }, []);

  return (
    <MarcoReporte<ReporteVentas>
      titulo="Reporte de ventas"
      descripcion="Cuánto se vendió en el local, cuánto se ganó y qué conviene hacer"
      recurso="ventas"
      filtros={{ idProducto: idProducto ?? undefined, idVendedor: idVendedor ?? undefined }}
      controles={
        // HU-28 · «Por fechas, producto y vendedor»: los dos filtros en su propia fila.
        <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2 lg:col-span-3">
          <Selector<number>
            etiqueta="Producto"
            valor={idProducto}
            marcador="Todos los productos"
            onCambiar={(v) => setIdProducto(v === -1 ? null : v)}
            opciones={[
              { valor: -1, etiqueta: 'Todos los productos' },
              ...productos.map((p) => ({ valor: p.id, etiqueta: p.nombre })),
            ]}
          />
          <Selector<number>
            etiqueta="Vendedor"
            valor={idVendedor}
            marcador="Todos los vendedores"
            onCambiar={(v) => setIdVendedor(v === -1 ? null : v)}
            opciones={[
              { valor: -1, etiqueta: 'Todos los vendedores' },
              ...vendedores.map((v) => ({ valor: v.id, etiqueta: v.nombre })),
            ]}
          />
        </div>
      }
      vacio={(r) => r.resumen.cantidadVentas === 0}
      tituloVacio="No hubo ventas en estas fechas"
    >
      {(reporte) => <CuerpoVentas reporte={reporte} />}
    </MarcoReporte>
  );
}

function CuerpoVentas({ reporte }: { reporte: ReporteVentas }) {
  const { resumen, comparacion, anuladas } = reporte;

  return (
    <>
      <Cifras>
        <Cifra
          etiqueta="Se vendió"
          valor={formatearBs(resumen.total)}
          destacada
          cambio={cambioDe(resumen, comparacion, (r) => r.total, 'sube')}
          ayuda="Todo lo cobrado en estas fechas"
        />
        <CifraGanancia ganancia={resumen} cambio={cambioDe(resumen, comparacion, (r) => r.ganancia, 'sube')} />
        <Cifra
          etiqueta="Cantidad de ventas"
          valor={formatearCantidad(resumen.cantidadVentas)}
          cambio={cambioDe(resumen, comparacion, (r) => r.cantidadVentas, 'sube')}
          ayuda={`Con ${plural(resumen.unidades, 'producto vendido', 'productos vendidos')}`}
        />
        <Cifra
          etiqueta="En cada venta se gasta"
          valor={formatearBs(resumen.ticketPromedio)}
          cambio={cambioDe(resumen, comparacion, (r) => r.ticketPromedio, 'sube')}
          ayuda="En promedio. Sube si ofrece combos o algo para acompañar"
        />
      </Cifras>

      <AvisoSinCosto unidades={resumen.unidadesSinCosto} />
      {anuladas && anuladas.cantidad > 0 && (
        <p className="px-1 text-sm text-tinta-suave">
          {anuladas.cantidad === 1
            ? `No se cuenta 1 venta anulada, de ${formatearBs(anuladas.total)}.`
            : `No se cuentan ${anuladas.cantidad} ventas anuladas, que sumaban ${formatearBs(anuladas.total)}.`}
        </p>
      )}

      <LoMasImportante hallazgos={reporte.hallazgos} />

      <TarjetaPorDia reporte={reporte} />
      <TarjetaContraAntes reporte={reporte} />

      <Tablero>
        <TarjetaSemana semana={reporte.semana} cosa="ventas" />
        <TarjetaHoras horas={reporte.porHora} cosa="ventas" />
      </Tablero>

      <TarjetaGrupos grupos={reporte.grupos} />

      <TarjetaMasVendidos productos={reporte.porProducto} />

      <Tablero>
        <TarjetaPagos reporte={reporte} />
        <TarjetaVendedores reporte={reporte} />
      </Tablero>

      <TablaProductos productos={reporte.porProducto} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Las tarjetas propias de este reporte                                */
/* ------------------------------------------------------------------ */

function TarjetaPorDia({ reporte }: { reporte: ReporteVentas }) {
  const dias = agruparEnElTiempo(
    reporte.desde,
    reporte.hasta,
    reporte.porDia.map((d) => ({ dia: d.dia, valores: { total: d.total, cantidadVentas: d.cantidadVentas } })),
    { total: 0, cantidadVentas: 0 },
  );
  // Un solo día no es un gráfico: ya está en la cifra de arriba.
  if (dias.length < 2) return null;
  const porMes = esPorMes(dias);
  const mejor = dias.reduce((a, b) => (b.total > a.total ? b : a));
  // El primer mes y el último pueden estar a medias: su promedio no diría nada.
  const promedio = porMes ? null : promedioPorDia(dias, (d) => d.total);

  return (
    <TarjetaGrafico
      titulo={porMes ? '¿Cuánto se vendió cada mes?' : '¿Cuánto se vendió cada día?'}
      respuesta={
        <>
          {promedio !== null && (
            <>
              En un día normal se venden <strong>{formatearBsCorto(promedio)}</strong>.{' '}
            </>
          )}
          El mejor {porMes ? 'mes' : 'día'} fue {porMes ? '' : 'el '}
          <strong>{mejor.etiquetaLarga}</strong>, con <strong>{formatearBsCorto(mejor.total)}</strong>.
        </>
      }
      ayuda={
        porMes
          ? 'Cada columna es un mes: mientras más alta, más se vendió. La de color más fuerte es el mejor mes. Si cada columna es más alta que la anterior, el negocio crece. El primer mes y el último pueden verse más bajos si no están completos.'
          : 'Cada punto es un día: mientras más alto, más se vendió. La línea punteada es un día normal (el promedio de los días con ventas): lo que está por encima fue un buen día. Los días sin ventas quedan abajo, en cero.'
      }
      tabla={
        <TablaDatos
          filas={dias.filter((d) => d.cantidadVentas > 0)}
          clave={(d) => d.clave}
          nombre={porMes ? 'meses' : 'días'}
          columnas={[
            { titulo: porMes ? 'Mes' : 'Día', celda: (d) => d.etiquetaLarga },
            { titulo: 'Ventas', numerica: true, celda: (d) => d.cantidadVentas },
            { titulo: 'Se vendió', numerica: true, celda: (d) => formatearBs(d.total) },
          ]}
        />
      }
    >
      {porMes ? (
        <ColumnasDestacadas
          columnas={dias.map((d) => ({
            etiqueta: d.etiqueta,
            titulo: d.etiquetaLarga,
            valor: d.total,
            notas: [plural(d.cantidadVentas, 'venta', 'ventas')],
          }))}
          formatear={formatearBsCorto}
          nombre="vendidos"
          etiqueta="Lo vendido cada mes"
        />
      ) : (
        <AreaEnElTiempo
          puntos={dias.map((d) => ({
            etiqueta: d.etiqueta,
            etiquetaLarga: d.etiquetaLarga,
            valor: d.total,
            notas: [plural(d.cantidadVentas, 'venta', 'ventas')],
          }))}
          formatear={formatearBsCorto}
          nombre="vendidos"
          promedio={
            promedio === null ? undefined : { valor: promedio, texto: `Un día normal: ${formatearBsCorto(promedio)}` }
          }
          etiqueta="Lo vendido cada día"
        />
      )}
    </TarjetaGrafico>
  );
}

function TarjetaContraAntes({ reporte }: { reporte: ReporteVentas }) {
  const { comparacion, resumen } = reporte;
  if (!comparacion) return null;
  const puntos = carrera(
    { desde: reporte.desde, hasta: reporte.hasta, dias: reporte.porDia },
    { desde: comparacion.desde, hasta: comparacion.hasta, dias: comparacion.porDia },
  );
  if (puntos.length < 3) return null;
  const diferencia = resumen.total - comparacion.resumen.total;

  return (
    <TarjetaGrafico
      titulo="¿Se vende más o menos que antes?"
      respuesta={
        <>
          Se vendieron <strong>{formatearBsCorto(resumen.total)}</strong>; en {comparacion.etiqueta},{' '}
          {formatearBsCorto(comparacion.resumen.total)}. Son{' '}
          <strong>
            {formatearBsCorto(Math.abs(diferencia))} {diferencia >= 0 ? 'más' : 'menos'}
          </strong>
          .
        </>
      }
      ayuda="Es como una carrera entre los dos períodos. Cada día se suma lo vendido a lo de los días anteriores, y por eso las líneas siempre suben. Si la línea continua va por encima de la punteada, se está vendiendo más que antes."
      tabla={
        <TablaDatos
          filas={puntos}
          clave={(p) => p.titulo}
          nombre="días"
          columnas={[
            { titulo: 'Sumando hasta el', celda: (p) => p.titulo.toLowerCase() },
            {
              titulo: 'Este período',
              numerica: true,
              celda: (p) => (p.ahora === undefined ? '—' : formatearBs(p.ahora)),
            },
            {
              titulo: 'El anterior',
              numerica: true,
              celda: (p) => (p.antes === undefined ? '—' : formatearBs(p.antes)),
            },
          ]}
        />
      }
    >
      <Carrera
        puntos={puntos}
        formatear={formatearBsCorto}
        nombreAntes={comparacion.etiqueta[0].toUpperCase() + comparacion.etiqueta.slice(1)}
        etiqueta={`Lo vendido sumando día a día, comparado con ${comparacion.etiqueta}`}
      />
    </TarjetaGrafico>
  );
}

function TarjetaPagos({ reporte }: { reporte: ReporteVentas }) {
  const metodos = reporte.porMetodoPago;
  if (metodos.length < 2) return null;
  const total = metodos.reduce((s, m) => s + m.total, 0);
  const principal = metodos.reduce((a, b) => (b.total > a.total ? b : a));

  return (
    <TarjetaGrafico
      titulo="¿Cómo pagan los clientes?"
      respuesta={
        <>
          De cada Bs 100 vendidos, <strong>Bs {deCada100(principal.total, total)}</strong> se pagan con{' '}
          <strong>{principal.metodo === 'QR' ? 'QR' : principal.metodo.toLowerCase()}</strong>.
        </>
      }
      ayuda="El círculo entero es todo lo que se cobró y cada parte es una forma de pago: mientras más grande, más se usa. Si se paga mucho en efectivo, tenga cambio a mano; si se paga mucho con QR, deje el código siempre a la vista."
      tabla={
        <TablaDatos
          filas={metodos}
          clave={(m) => m.metodo}
          columnas={[
            { titulo: 'Forma de pago', celda: (m) => m.metodo },
            { titulo: 'Ventas', numerica: true, celda: (m) => m.cantidadVentas },
            { titulo: 'Se cobró', numerica: true, celda: (m) => formatearBs(m.total) },
          ]}
        />
      }
    >
      <Torta
        partes={metodos.map((m) => ({
          nombre: m.metodo,
          valor: m.total,
          color: colorMetodoPago(m.metodo),
          detalle: plural(m.cantidadVentas, 'venta', 'ventas'),
        }))}
        formatear={formatearBsCorto}
        centro={{ valor: formatearBsCorto(total), texto: 'en total' }}
        etiqueta="Lo cobrado con cada forma de pago"
      />
    </TarjetaGrafico>
  );
}

function TarjetaVendedores({ reporte }: { reporte: ReporteVentas }) {
  const vendedores = [...(reporte.porVendedor ?? [])].sort((a, b) => b.total - a.total);
  if (vendedores.length < 2) return null;
  const porVenta = (v: (typeof vendedores)[number]) => v.total / Math.max(v.cantidadVentas, 1);

  return (
    <TarjetaGrafico
      titulo="¿Cuánto vendió cada vendedor?"
      respuesta={
        <>
          <strong>{vendedores[0].vendedor}</strong> vendió más:{' '}
          <strong>{formatearBsCorto(vendedores[0].total)}</strong>. Antes de comparar, vea los turnos: quien atiende
          más días también vende más.
        </>
      }
      ayuda="Cada fila es una persona y la barra es lo que vendió. El total depende mucho de cuántos días y en qué horario trabajó. Para comparar mejor, mire cuánto vende en cada venta."
      tabla={
        <TablaDatos
          filas={vendedores}
          clave={(v) => v.idVendedor}
          nombre="vendedores"
          columnas={[
            { titulo: 'Vendedor', celda: (v) => v.vendedor },
            { titulo: 'Ventas', numerica: true, celda: (v) => v.cantidadVentas },
            { titulo: 'En cada venta', numerica: true, celda: (v) => formatearBs(porVenta(v)) },
            { titulo: 'Se vendió', numerica: true, celda: (v) => formatearBs(v.total) },
          ]}
        />
      }
    >
      <ListaBarras
        filas={vendedores.map((v) => ({
          nombre: v.vendedor,
          valor: v.total,
          cifra: formatearBsCorto(v.total),
          detalle: `${plural(v.cantidadVentas, 'venta', 'ventas')} · ${formatearBs(porVenta(v))} en cada una`,
        }))}
        etiqueta="Lo vendido por cada vendedor"
      />
    </TarjetaGrafico>
  );
}
