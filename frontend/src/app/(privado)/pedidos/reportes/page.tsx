'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { RequierePermiso } from '@/components/RequierePermiso';
import { Insignia } from '@/components/ui/Insignia';
import { Selector } from '@/components/ui/Selector';
import { MarcoReporte } from '@/components/reportes/MarcoReporte';
import { Cifra, Cifras, TablaDatos, TablaReporte, cambioDe } from '@/components/reportes/PiezasReporte';
import { LoMasImportante } from '@/components/reportes/LoMasImportante';
import { AvisoSinCosto, CifraGanancia } from '@/components/reportes/Ganancia';
import {
  COLOR_PEDIDO,
  ColumnasDestacadas,
  ColumnasEnElTiempo,
  ListaBarras,
  Tablero,
  TarjetaGrafico,
} from '@/components/reportes/Graficos';
import { CienCuadritos, PromesasDeEntrega } from '@/components/reportes/GraficosDecision';
import {
  TablaProductos,
  TarjetaGrupos,
  TarjetaHoras,
  TarjetaMasVendidos,
  TarjetaSemana,
} from '@/components/reportes/TarjetasVenta';
import type { EstadoPedido, ProductoCatalogo, Repartidor, ReportePedidos } from '@/types';
import { formatearBs, formatearBsCorto, formatearCantidad } from '@/lib/formato';
import { agruparEnElTiempo, deCada100, diaDe, esPorMes, plural, promedioPorDia } from '@/lib/series';
import { ETIQUETA_ESTADO, TONO_ESTADO } from '@/lib/pedidos';

/**
 * RF-PED-10 — reporte de pedidos por fecha, estado, repartidor y producto
 * (HU-29), con el tiempo de entrega.
 *
 * Responde lo que se decide en el reparto: cuántos pedidos entran y cuándo,
 * cuántos se pierden y por qué, cuánto se tarda y qué tiempo se le puede
 * prometer al cliente. El tiempo va de la confirmación a la entrega, así que
 * solo lo tienen los pedidos que llegaron.
 *
 * También dice cuánto se ganó, sobre los pedidos no cancelados. Filtrado por un
 * producto, el dinero es el de ese producto y no el del pedido entero.
 */
export default function PaginaReportePedidos() {
  return (
    <RequierePermiso permiso="PEDIDO_LEER">
      <ReportePedidosPantalla />
    </RequierePermiso>
  );
}

function ReportePedidosPantalla() {
  const [estado, setEstado] = useState<string | null>(null);
  const [idRepartidor, setIdRepartidor] = useState<number | null>(null);
  const [repartidores, setRepartidores] = useState<Repartidor[]>([]);
  const [idProducto, setIdProducto] = useState<number | null>(null);
  const [productos, setProductos] = useState<ProductoCatalogo[]>([]);

  useEffect(() => {
    // Sin una lista, su filtro queda vacío; el reporte general sigue vivo.
    api
      .get<Repartidor[]>('/gestion/repartidores')
      .then(setRepartidores)
      .catch(() => {});
    api
      .get<ProductoCatalogo[]>('/catalogo')
      .then(setProductos)
      .catch(() => {});
  }, []);

  return (
    <MarcoReporte<ReportePedidos>
      titulo="Reporte de pedidos"
      descripcion="Los pedidos a domicilio: cuántos llegan, cuánto tardan, cuánto dejan y qué conviene hacer"
      recurso="pedidos"
      filtros={{
        estado: estado ?? undefined,
        idRepartidor: idRepartidor ?? undefined,
        idProducto: idProducto ?? undefined,
      }}
      controles={
        // Tres filtros no caben en la columna de uno: van en su propia fila.
        <div className="grid gap-4 sm:col-span-2 sm:grid-cols-3 lg:col-span-3">
          <Selector<number>
            etiqueta="Producto"
            valor={idProducto}
            marcador="Todos"
            onCambiar={(v) => setIdProducto(v === -1 ? null : v)}
            opciones={[
              { valor: -1, etiqueta: 'Todos los productos' },
              ...productos.map((p) => ({ valor: p.id, etiqueta: p.nombre })),
            ]}
          />
          <Selector<string>
            etiqueta="Estado"
            valor={estado}
            marcador="Todos"
            onCambiar={(v) => setEstado(v === '' ? null : v)}
            opciones={[
              { valor: '', etiqueta: 'Todos los estados' },
              // Los mismos nombres y etiquetas que usa el resto del módulo.
              ...Object.entries(ETIQUETA_ESTADO).map(([valor, etiqueta]) => ({
                valor,
                etiqueta,
              })),
            ]}
          />
          <Selector<number>
            etiqueta="Repartidor"
            valor={idRepartidor}
            marcador="Todos"
            onCambiar={(v) => setIdRepartidor(v === -1 ? null : v)}
            opciones={[
              { valor: -1, etiqueta: 'Todos los repartidores' },
              ...repartidores.map((r) => ({ valor: r.id, etiqueta: r.nombreCompleto })),
            ]}
          />
        </div>
      }
      vacio={(r) => r.resumen.cantidadPedidos === 0}
      tituloVacio="No hubo pedidos en estas fechas"
    >
      {(reporte) => <CuerpoPedidos reporte={reporte} />}
    </MarcoReporte>
  );
}

const etiquetaEstado = (estado: string) => ETIQUETA_ESTADO[estado as EstadoPedido] ?? estado;

function CuerpoPedidos({ reporte }: { reporte: ReportePedidos }) {
  const { resumen, comparacion } = reporte;

  return (
    <>
      <Cifras>
        <Cifra
          etiqueta="Se vendió"
          valor={formatearBs(resumen.total)}
          destacada
          cambio={cambioDe(resumen, comparacion, (r) => r.total, 'sube')}
          // Un pedido cancelado no dejó dinero.
          ayuda="Sin contar los pedidos cancelados"
        />
        {/* Como el total: sin los cancelados, cuyo stock volvió al almacén. */}
        <CifraGanancia ganancia={resumen} cambio={cambioDe(resumen, comparacion, (r) => r.ganancia, 'sube')} />
        <Cifra
          etiqueta="Pedidos que entraron"
          valor={formatearCantidad(resumen.cantidadPedidos)}
          cambio={cambioDe(resumen, comparacion, (r) => r.cantidadPedidos, 'sube')}
          ayuda={`${plural(resumen.entregados, 'llegó', 'llegaron')} al cliente y ${plural(
            resumen.cancelados,
            'se canceló',
            'se cancelaron',
          )}`}
        />
        <Cifra
          etiqueta="Un pedido tarda"
          valor={resumen.minutosPromedio === null ? 'Sin datos' : `${formatearCantidad(resumen.minutosPromedio)} min`}
          cambio={cambioDe(resumen, comparacion, (r) => r.minutosPromedio, 'baja')}
          ayuda={
            resumen.minutosPromedio === null
              ? 'Todavía no llegó ninguno'
              : 'En promedio, desde que se confirma hasta que llega'
          }
        />
      </Cifras>

      <AvisoSinCosto unidades={resumen.unidadesSinCosto} />

      <LoMasImportante hallazgos={reporte.hallazgos} />

      <TarjetaPorDia reporte={reporte} />

      <Tablero>
        <TarjetaDeCada100 reporte={reporte} />
        <TarjetaPromesa reporte={reporte} />
        <TarjetaTiempos reporte={reporte} />
        <TarjetaRepartidores reporte={reporte} />
      </Tablero>

      <Tablero>
        <TarjetaSemana semana={reporte.semana} cosa="pedidos" />
        <TarjetaHoras horas={reporte.porHora} cosa="pedidos" />
      </Tablero>

      <TarjetaGrupos grupos={reporte.grupos} />
      <TarjetaMasVendidos productos={reporte.porProducto} />

      {reporte.porProducto.length > 0 && <TablaProductos productos={reporte.porProducto} />}

      <TablaReporte
        titulo="Cada pedido"
        descripcion="Para revisar uno en particular. Primero, los más recientes"
        filas={[...reporte.pedidos].reverse()}
        clave={(p) => p.id}
        nombre="pedidos"
        buscarEn={(p) =>
          [p.id, etiquetaEstado(p.estado), p.motivo, p.repartidor, new Date(p.fecha).toLocaleDateString('es-BO')].join(
            ' ',
          )
        }
        columnas={[
          { titulo: 'Pedido', celda: (p) => `#${String(p.id).padStart(5, '0')}` },
          { titulo: 'Fecha', celda: (p) => new Date(p.fecha).toLocaleDateString('es-BO') },
          {
            titulo: 'Cómo está',
            celda: (p) => (
              <Insignia tono={TONO_ESTADO[p.estado as EstadoPedido] ?? 'neutro'}>{etiquetaEstado(p.estado)}</Insignia>
            ),
          },
          { titulo: 'Lo llevó', celda: (p) => p.repartidor ?? '—' },
          {
            // Filtrado por producto, es lo de ese producto en el pedido.
            titulo: reporte.producto ? 'De este producto' : 'Total',
            numerica: true,
            celda: (p) => formatearBs(p.total),
          },
          {
            titulo: 'Tardó',
            numerica: true,
            celda: (p) => (p.minutosDeEntrega === null ? '—' : `${p.minutosDeEntrega} min`),
          },
        ]}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Las tarjetas propias de este reporte                                */
/* ------------------------------------------------------------------ */

function TarjetaPorDia({ reporte }: { reporte: ReportePedidos }) {
  const dias = agruparEnElTiempo(
    reporte.desde,
    reporte.hasta,
    reporte.pedidos.map((p) => {
      const cancelado = p.estado === 'Cancelado';
      const entregado = p.estado === 'Entregado';
      return {
        dia: diaDe(p.fecha),
        valores: {
          entregados: entregado ? 1 : 0,
          enCurso: !entregado && !cancelado ? 1 : 0,
          cancelados: cancelado ? 1 : 0,
          total: cancelado ? 0 : p.total,
        },
      };
    }),
    { entregados: 0, enCurso: 0, cancelados: 0, total: 0 },
  );
  if (dias.length < 2) return null;
  const porMes = esPorMes(dias);
  const cuantos = (d: (typeof dias)[number]) => d.entregados + d.enCurso + d.cancelados;
  const mejor = dias.reduce((a, b) => (cuantos(b) > cuantos(a) ? b : a));
  const promedio = porMes ? null : promedioPorDia(dias, cuantos);

  return (
    <TarjetaGrafico
      titulo={porMes ? '¿Cuántos pedidos entraron cada mes?' : '¿Cuántos pedidos entraron cada día?'}
      respuesta={
        <>
          {promedio !== null && (
            <>
              En un día normal entran <strong>{formatearCantidad(Math.round(promedio))} pedidos</strong>.{' '}
            </>
          )}
          {porMes ? 'El mes con más pedidos fue ' : 'El día con más pedidos fue el '}
          <strong>{mejor.etiquetaLarga}</strong>, con <strong>{cuantos(mejor)}</strong>.
        </>
      }
      ayuda={`Cada columna es un ${porMes ? 'mes' : 'día'} y su altura es cuántos pedidos entraron. Los colores dicen cómo terminaron: mientras más grande la parte de los cancelados, más dinero se dejó de cobrar.`}
      tabla={
        <TablaDatos
          filas={dias.filter((d) => cuantos(d) > 0)}
          clave={(d) => d.clave}
          nombre={porMes ? 'meses' : 'días'}
          columnas={[
            { titulo: porMes ? 'Mes' : 'Día', celda: (d) => d.etiquetaLarga },
            { titulo: 'Entregados', numerica: true, celda: (d) => d.entregados },
            { titulo: 'Todavía en curso', numerica: true, celda: (d) => d.enCurso },
            { titulo: 'Cancelados', numerica: true, celda: (d) => d.cancelados },
            { titulo: 'Se vendió', numerica: true, celda: (d) => formatearBs(d.total) },
          ]}
        />
      }
    >
      <ColumnasEnElTiempo
        datos={dias}
        series={[
          { clave: 'entregados', nombre: 'Entregados', color: COLOR_PEDIDO.entregado },
          { clave: 'enCurso', nombre: 'Todavía en curso', color: COLOR_PEDIDO.enCurso },
          { clave: 'cancelados', nombre: 'Cancelados', color: COLOR_PEDIDO.cancelado },
        ]}
        formatear={(n) => String(n)}
        enteros
        notas={(d) => [`Se vendieron ${formatearBsCorto(d.total)}`]}
        etiqueta={`Pedidos de cada ${porMes ? 'mes' : 'día'}, según cómo terminaron`}
      />
    </TarjetaGrafico>
  );
}

function TarjetaDeCada100({ reporte }: { reporte: ReportePedidos }) {
  const { cantidadPedidos: total, entregados, cancelados } = reporte.resumen;
  // Con un estado elegido todos son iguales, y con muy pocos no dice nada.
  if (reporte.estado || total < 5) return null;
  const enCurso = total - entregados - cancelados;
  const sinCobrar = reporte.cancelaciones.reduce((s, c) => s + c.total, 0);

  return (
    <TarjetaGrafico
      titulo="De cada 100 pedidos, ¿cuántos llegan?"
      respuesta={
        cancelados === 0 ? (
          <>No se canceló ningún pedido.</>
        ) : (
          <>
            Se cancelan <strong>{deCada100(cancelados, total) || 'menos de 1'} de cada 100</strong>. Son{' '}
            <strong>{formatearBsCorto(sinCobrar)}</strong> que no se cobraron.
          </>
        )
      }
      ayuda="Imagine 100 pedidos: cada cuadrito es uno y su color dice cómo terminó. Mientras menos cuadritos de cancelados, mejor. Debajo de los cancelados están los motivos, del más repetido al menos."
      tabla={
        <TablaDatos
          filas={[
            { que: 'Entregados', cantidad: entregados, dinero: null },
            { que: 'Todavía en curso', cantidad: enCurso, dinero: null },
            ...reporte.cancelaciones.map((c) => ({
              que: `Cancelados: ${c.etiqueta.toLowerCase()}`,
              cantidad: c.cantidad,
              dinero: c.total as number | null,
            })),
          ]}
          clave={(f) => f.que}
          columnas={[
            { titulo: 'Cómo terminaron', celda: (f) => f.que },
            { titulo: 'Pedidos', numerica: true, celda: (f) => f.cantidad },
            {
              titulo: 'No se cobró',
              numerica: true,
              celda: (f) => (f.dinero === null ? '—' : formatearBs(f.dinero)),
            },
          ]}
        />
      }
    >
      <CienCuadritos
        partes={[
          { nombre: 'llegan al cliente', valor: entregados, color: COLOR_PEDIDO.entregado },
          { nombre: 'están en curso', valor: enCurso, color: COLOR_PEDIDO.enCurso },
          {
            nombre: 'se cancelan',
            valor: cancelados,
            color: COLOR_PEDIDO.cancelado,
            detalles: reporte.cancelaciones.map((c) => `${c.etiqueta}: ${c.cantidad}`),
          },
        ]}
        formatear={(n) => plural(n, 'pedido', 'pedidos')}
        etiqueta={`De cada 100 pedidos llegan ${deCada100(entregados, total)} y se cancelan ${deCada100(cancelados, total)}`}
      />
    </TarjetaGrafico>
  );
}

function TarjetaPromesa({ reporte }: { reporte: ReportePedidos }) {
  const { tiempos } = reporte;
  if (!tiempos) return null;
  const recomendada = tiempos.promesas.find((p) => p.minutos === tiempos.recomendada);

  return (
    <TarjetaGrafico
      titulo="¿Qué tiempo de entrega puede prometer?"
      respuesta={
        recomendada ? (
          <>
            Prometa <strong>{recomendada.minutos} minutos</strong>: lo cumpliría con{' '}
            <strong>{recomendada.cumple} de cada 100</strong> pedidos.
          </>
        ) : (
          <>Por ahora no conviene prometer un tiempo: ninguno de estos se cumple con 90 de cada 100 pedidos.</>
        )
      }
      ayuda={`Se calcula con lo que tardaron de verdad ${plural(tiempos.entregas, 'pedido', 'pedidos')}. Cada barra dice con cuántos de cada 100 se habría cumplido ese tiempo. El recomendado es el más corto que se cumple con al menos 90 de cada 100: prometer menos deja a más clientes esperando de más.`}
      tabla={
        <TablaDatos
          filas={tiempos.promesas}
          clave={(p) => p.minutos}
          columnas={[
            { titulo: 'Si promete', celda: (p) => `${p.minutos} minutos` },
            { titulo: 'Cumple con (de cada 100)', numerica: true, celda: (p) => p.cumple },
          ]}
        />
      }
    >
      <PromesasDeEntrega tiempos={tiempos} />
    </TarjetaGrafico>
  );
}

function TarjetaTiempos({ reporte }: { reporte: ReportePedidos }) {
  const { tiempos } = reporte;
  if (!tiempos) return null;

  return (
    <TarjetaGrafico
      titulo="¿Cuánto tardan en llegar?"
      respuesta={
        <>
          La mitad llega en <strong>{tiempos.mitad} minutos o menos</strong>, y 9 de cada 10 en{' '}
          <strong>{tiempos.nueveDeDiez} o menos</strong>.
        </>
      }
      ayuda="Cada columna junta los pedidos que tardaron parecido, y el número es cuántos fueron. Lo mejor es que las columnas altas estén a la izquierda, que son las entregas más rápidas. Los de la derecha son los que conviene revisar."
      tabla={
        <TablaDatos
          filas={tiempos.tramos}
          clave={(t) => t.etiqueta}
          columnas={[
            { titulo: 'Tardaron', celda: (t) => t.etiqueta },
            { titulo: 'Pedidos', numerica: true, celda: (t) => t.cantidad },
            { titulo: 'De cada 100', numerica: true, celda: (t) => formatearCantidad(t.porcentaje) },
          ]}
        />
      }
    >
      <ColumnasDestacadas
        columnas={tiempos.tramos.map((t) => ({
          etiqueta: t.etiqueta,
          titulo: t.etiqueta,
          valor: t.cantidad,
          notas: [`${formatearCantidad(t.porcentaje)} de cada 100`],
        }))}
        formatear={(n) => String(n)}
        nombre="pedidos"
        etiqueta="Cuántos pedidos tardaron cada tiempo"
      />
    </TarjetaGrafico>
  );
}

/** Con menos minutos que esto de diferencia, dos repartidores tardan lo mismo. */
const MINUTOS_DE_DIFERENCIA = 5;

function TarjetaRepartidores({ reporte }: { reporte: ReportePedidos }) {
  const conTiempo = reporte.porRepartidor
    .filter((r): r is typeof r & { minutosPromedio: number } => r.minutosPromedio !== null)
    .sort((a, b) => a.minutosPromedio - b.minutosPromedio);
  if (conTiempo.length < 2) return null;
  const rapido = conTiempo[0];
  const lento = conTiempo[conTiempo.length - 1];

  return (
    <TarjetaGrafico
      titulo="¿Cuánto tarda cada repartidor?"
      respuesta={
        lento.minutosPromedio - rapido.minutosPromedio < MINUTOS_DE_DIFERENCIA ? (
          <>
            Todos tardan casi lo mismo: entre <strong>{formatearCantidad(rapido.minutosPromedio)}</strong> y{' '}
            <strong>{formatearCantidad(lento.minutosPromedio)} minutos</strong>.
          </>
        ) : (
          <>
            <strong>{rapido.repartidor}</strong> tarda menos ({formatearCantidad(rapido.minutosPromedio)} min) y{' '}
            <strong>{lento.repartidor}</strong>, más ({formatearCantidad(lento.minutosPromedio)} min). Puede ser por la
            distancia.
          </>
        )
      }
      ayuda="Cada fila es un repartidor, del que tarda menos al que tarda más, en promedio: aquí una barra corta es mejor. El tiempo incluye la preparación, y quien lleva los pedidos más lejos tarda más. Antes de sacar conclusiones, vea a qué zonas fue cada uno."
      tabla={
        <TablaDatos
          filas={reporte.porRepartidor}
          clave={(r) => r.repartidor}
          nombre="repartidores"
          columnas={[
            { titulo: 'Repartidor', celda: (r) => r.repartidor },
            { titulo: 'Le tocaron', numerica: true, celda: (r) => r.asignados },
            { titulo: 'Entregó', numerica: true, celda: (r) => r.entregas },
            {
              titulo: 'Tarda en promedio',
              numerica: true,
              celda: (r) => (r.minutosPromedio === null ? '—' : `${formatearCantidad(r.minutosPromedio)} min`),
            },
          ]}
        />
      }
    >
      <ListaBarras
        filas={conTiempo.map((r) => ({
          nombre: r.repartidor,
          valor: r.minutosPromedio,
          cifra: `${formatearCantidad(r.minutosPromedio)} min`,
          detalle: `Entregó ${r.entregas} de los ${r.asignados} que le tocaron`,
        }))}
        etiqueta="Minutos que tarda cada repartidor, en promedio"
      />
    </TarjetaGrafico>
  );
}
