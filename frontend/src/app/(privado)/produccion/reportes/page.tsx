'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { RequierePermiso } from '@/components/RequierePermiso';
import { Selector } from '@/components/ui/Selector';
import { Insignia } from '@/components/ui/Insignia';
import { MarcoReporte } from '@/components/reportes/MarcoReporte';
import { Cifra, Cifras, TablaDatos, TablaReporte, cambioDe } from '@/components/reportes/PiezasReporte';
import { LoMasImportante } from '@/components/reportes/LoMasImportante';
import {
  COLOR_MARCA,
  COLOR_PERDIDA,
  ColumnasEnElTiempo,
  ListaBarras,
  Tablero,
  TarjetaGrafico,
} from '@/components/reportes/Graficos';
import { CAMBIO_IMPORTANTE, CambiosDeCosto } from '@/components/reportes/GraficosDecision';
import type { ProductoCatalogo, ReporteProduccion } from '@/types';
import { formatearBs, formatearBsCorto, formatearCantidad, formatearMedida } from '@/lib/formato';
import {
  agruparEnElTiempo,
  deCada100,
  diaDe,
  esPorMes,
  plural,
  principales,
  promedioPorDia,
} from '@/lib/series';

/**
 * RF-PRO-08 — reporte de producción por fecha y producto (HU-30): cuánto se
 * preparó, cuánto costó, cuánto se perdió y qué ingredientes pesan más.
 *
 * El costo lo trae **registrado la propia orden** (hallazgo H5): se congela al
 * finalizar, con los precios de ese día. Recalcularlo desde la receta haría que
 * corregir el precio de un insumo reescribiera el costo de todo lo ya
 * producido.
 *
 * Las unidades son las **obtenidas**, no las planificadas, y lo que se perdió
 * tiene su propia cifra (hallazgo H10). En pantalla una corrida es una «tanda»
 * y la merma es «lo que se pierde», que es como se dice en la cocina.
 */
export default function PaginaReporteProduccion() {
  return (
    <RequierePermiso permiso="ORDEN_PRODUCCION_GESTIONAR">
      <ReporteProduccionPantalla />
    </RequierePermiso>
  );
}

function ReporteProduccionPantalla() {
  const [idProducto, setIdProducto] = useState<number | null>(null);
  const [productos, setProductos] = useState<ProductoCatalogo[]>([]);

  useEffect(() => {
    api
      .get<ProductoCatalogo[]>('/catalogo')
      .then(setProductos)
      .catch(() => {
        // Sin la lista el filtro queda vacío; el reporte general sigue vivo.
      });
  }, []);

  return (
    <MarcoReporte<ReporteProduccion>
      titulo="Reporte de producción"
      descripcion="Lo que se preparó en la cocina: cuánto costó, cuánto se perdió y qué conviene hacer"
      recurso="produccion"
      filtros={{ idProducto: idProducto ?? undefined }}
      controles={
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
      }
      vacio={(r) => r.resumen.corridas === 0}
      tituloVacio="No se preparó nada en estas fechas"
    >
      {(reporte) => <CuerpoProduccion reporte={reporte} />}
    </MarcoReporte>
  );
}

function CuerpoProduccion({ reporte }: { reporte: ReporteProduccion }) {
  const { resumen, comparacion, perdidas } = reporte;

  return (
    <>
      <Cifras>
        <Cifra
          etiqueta="Unidades preparadas"
          valor={formatearCantidad(resumen.unidades)}
          destacada
          cambio={cambioDe(resumen, comparacion, (r) => r.unidades)}
          ayuda={`En ${plural(resumen.corridas, 'tanda', 'tandas')} de cocina`}
        />
        <Cifra
          etiqueta="Costaron los ingredientes"
          valor={formatearBs(resumen.costoTotal)}
          cambio={cambioDe(resumen, comparacion, (r) => r.costoTotal)}
          ayuda="Con los precios del día en que se preparó"
        />
        <Cifra
          etiqueta="Cada unidad costó"
          valor={formatearBs(resumen.costoUnitarioPromedio)}
          cambio={cambioDe(resumen, comparacion, (r) => r.costoUnitarioPromedio, 'baja')}
          ayuda="En promedio, solo en ingredientes"
        />
        {/* La merma es la pregunta que responde H10: cuánto se perdió. */}
        <Cifra
          etiqueta="Unidades que se perdieron"
          valor={formatearCantidad(resumen.merma)}
          cambio={cambioDe(resumen, comparacion, (r) => r.merma, 'baja')}
          ayuda={
            resumen.merma === 0 ? 'Salió todo lo planificado' : `Sus ingredientes costaron ${formatearBs(perdidas.costo)}`
          }
        />
      </Cifras>

      <LoMasImportante hallazgos={reporte.hallazgos} />

      <TarjetaPorDia reporte={reporte} />

      <Tablero>
        <TarjetaMasPreparados reporte={reporte} />
        <TarjetaCostos reporte={reporte} />
        <TarjetaPerdidas reporte={reporte} />
        <TarjetaIngredientes reporte={reporte} />
      </Tablero>

      <TablaReporte
        titulo="Cada tanda"
        descripcion="Para revisar una en particular. Primero, las más recientes"
        filas={[...reporte.corridas].reverse()}
        clave={(c) => c.idOrden}
        nombre="tandas"
        buscarEn={(c) => [c.idOrden, c.producto, new Date(c.fecha).toLocaleDateString('es-BO')].join(' ')}
        columnas={[
          { titulo: 'Orden', celda: (c) => `#${String(c.idOrden).padStart(5, '0')}` },
          { titulo: 'Fecha', celda: (c) => new Date(c.fecha).toLocaleDateString('es-BO') },
          {
            titulo: 'Producto',
            celda: (c) => (
              <span className="flex items-center gap-2">
                {c.producto}
                {/* Distinguirlas importa: una instantánea nació de una venta de
                    mostrador, no de una planificación. */}
                {c.instantanea && <Insignia tono="info">Al momento</Insignia>}
              </span>
            ),
          },
          { titulo: 'Salieron', numerica: true, celda: (c) => c.cantidad },
          {
            titulo: 'Se perdieron',
            numerica: true,
            // Un guion en vez de un cero: lo normal es que no se pierda nada, y
            // una columna de ceros esconde las tandas en que sí.
            celda: (c) => (c.merma > 0 ? <span className="text-peligro">{c.merma}</span> : '—'),
          },
          { titulo: 'Costó', numerica: true, celda: (c) => formatearBs(c.costo) },
          { titulo: 'Cada unidad', numerica: true, celda: (c) => formatearBs(c.costoUnitario) },
        ]}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Las tarjetas                                                        */
/* ------------------------------------------------------------------ */

function TarjetaPorDia({ reporte }: { reporte: ReporteProduccion }) {
  const dias = agruparEnElTiempo(
    reporte.desde,
    reporte.hasta,
    reporte.corridas.map((c) => ({
      dia: diaDe(c.fecha),
      valores: { unidades: c.cantidad, perdidas: c.merma, tandas: 1, costo: c.costo },
    })),
    { unidades: 0, perdidas: 0, tandas: 0, costo: 0 },
  );
  if (dias.length < 2) return null;
  const porMes = esPorMes(dias);
  const mejor = dias.reduce((a, b) => (b.unidades > a.unidades ? b : a));
  const promedio = porMes ? null : promedioPorDia(dias, (d) => d.unidades);

  return (
    <TarjetaGrafico
      titulo={porMes ? '¿Cuánto se preparó cada mes?' : '¿Cuánto se preparó cada día?'}
      respuesta={
        <>
          {promedio !== null && (
            <>
              En un día normal se preparan <strong>{formatearCantidad(Math.round(promedio))} unidades</strong>.{' '}
            </>
          )}
          {porMes ? 'El mes en que más se preparó fue ' : 'El día en que más se preparó fue el '}
          <strong>{mejor.etiquetaLarga}</strong>, con <strong>{formatearCantidad(mejor.unidades)}</strong>.
        </>
      }
      ayuda={
        porMes
          ? 'Cada columna es un mes y su altura es cuántas unidades salieron de la cocina. El primer mes y el último pueden verse más bajos si no están completos.'
          : 'Cada columna es un día y su altura es cuántas unidades salieron de la cocina. La línea punteada es un día normal (el promedio de los días en que se cocinó). Compárelo con los días en que más se vende: conviene que coincidan.'
      }
      tabla={
        <TablaDatos
          filas={dias.filter((d) => d.tandas > 0)}
          clave={(d) => d.clave}
          nombre={porMes ? 'meses' : 'días'}
          columnas={[
            { titulo: porMes ? 'Mes' : 'Día', celda: (d) => d.etiquetaLarga },
            { titulo: 'Tandas', numerica: true, celda: (d) => d.tandas },
            { titulo: 'Salieron', numerica: true, celda: (d) => d.unidades },
            { titulo: 'Se perdieron', numerica: true, celda: (d) => (d.perdidas > 0 ? d.perdidas : '—') },
            { titulo: 'Costó', numerica: true, celda: (d) => formatearBs(d.costo) },
          ]}
        />
      }
    >
      <ColumnasEnElTiempo
        datos={dias}
        series={[{ clave: 'unidades', nombre: 'unidades', color: COLOR_MARCA }]}
        formatear={(n) => formatearCantidad(n)}
        enteros
        promedio={
          promedio === null
            ? undefined
            : { valor: promedio, texto: `Un día normal: ${formatearCantidad(Math.round(promedio))}` }
        }
        notas={(d) => [
          ...(d.perdidas > 0 ? [plural(d.perdidas, 'unidad perdida', 'unidades perdidas')] : []),
          `Costó ${formatearBsCorto(d.costo)}`,
        ]}
        etiqueta={`Unidades preparadas cada ${porMes ? 'mes' : 'día'}`}
      />
    </TarjetaGrafico>
  );
}

function TarjetaMasPreparados({ reporte }: { reporte: ReporteProduccion }) {
  const productos = reporte.porProducto;
  if (productos.length < 2) return null;
  const { barras, resto } = principales(
    productos.map((p) => ({
      nombre: p.producto,
      valor: p.unidades,
      detalle: `En ${plural(p.corridas, 'tanda', 'tandas')} · ${formatearBs(p.costo / Math.max(p.unidades, 1))} cada una`,
    })),
  );

  return (
    <TarjetaGrafico
      titulo="¿Qué se prepara más?"
      respuesta={
        <>
          <strong>{barras[0].nombre}</strong>: <strong>{formatearCantidad(barras[0].valor)}</strong> de las{' '}
          {formatearCantidad(reporte.resumen.unidades)} unidades preparadas.
        </>
      }
      ayuda="Cada fila es un producto y la barra es cuántas unidades se prepararon. Debajo dice en cuántas tandas y cuánto costó cada unidad en ingredientes. Si algo se prepara en muchas tandas pequeñas, quizá convenga hacer menos tandas y más grandes."
      tabla={
        <TablaDatos
          filas={productos}
          clave={(p) => p.producto}
          nombre="productos"
          columnas={[
            { titulo: 'Producto', celda: (p) => p.producto },
            { titulo: 'Tandas', numerica: true, celda: (p) => p.corridas },
            { titulo: 'Unidades', numerica: true, celda: (p) => p.unidades },
            { titulo: 'Costó', numerica: true, celda: (p) => formatearBs(p.costo) },
          ]}
        />
      }
    >
      <ListaBarras
        filas={barras.map((b) => ({ ...b, cifra: formatearCantidad(b.valor) }))}
        etiqueta="Los productos que más se preparan, en unidades"
        pie={
          resto
            ? `De los otros ${resto.cuantos} productos se prepararon ${formatearCantidad(resto.suma)} unidades.`
            : undefined
        }
      />
    </TarjetaGrafico>
  );
}

/** Cuántos cambios de costo entran en el dibujo. Todos están en la tabla. */
const CAMBIOS_VISIBLES = 7;

function TarjetaCostos({ reporte }: { reporte: ReporteProduccion }) {
  const { costos, comparacion } = reporte;
  if (!comparacion || costos.length < 2) return null;
  // Vienen del que más subió al que más bajó: se muestran los que más cambiaron.
  const visibles = [...costos]
    .sort((a, b) => Math.abs(b.cambio) - Math.abs(a.cambio))
    .slice(0, CAMBIOS_VISIBLES)
    .sort((a, b) => b.cambio - a.cambio);
  const subio = costos[0];
  const bajo = costos[costos.length - 1];

  return (
    <TarjetaGrafico
      titulo="¿Qué cuesta más preparar que antes?"
      respuesta={
        subio.cambio >= CAMBIO_IMPORTANTE ? (
          <>
            Lo que más subió es <strong>{subio.producto}</strong>: cada unidad pasó de {formatearBs(subio.antes)} a{' '}
            <strong>{formatearBs(subio.ahora)}</strong>.
          </>
        ) : bajo.cambio <= -CAMBIO_IMPORTANTE ? (
          <>
            Nada subió mucho. Lo que más bajó es <strong>{bajo.producto}</strong>: de {formatearBs(bajo.antes)} a{' '}
            <strong>{formatearBs(bajo.ahora)}</strong>.
          </>
        ) : (
          <>Casi nada cambió: los costos son parecidos a los de {comparacion.etiqueta}.</>
        )
      }
      ayuda={`Compara lo que cuestan los ingredientes de cada unidad con lo que costaban en ${comparacion.etiqueta}. Barra hacia la derecha: ahora cuesta más. Hacia la izquierda: cuesta menos. Solo tienen color los cambios de ${CAMBIO_IMPORTANTE} % o más. Si uno sube mucho, busque otro proveedor, ajuste la receta o revise el precio de venta.`}
      tabla={
        <TablaDatos
          filas={costos}
          clave={(c) => c.producto}
          nombre="productos"
          columnas={[
            { titulo: 'Producto', celda: (c) => c.producto },
            { titulo: 'Antes costaba', numerica: true, celda: (c) => formatearBs(c.antes) },
            { titulo: 'Ahora cuesta', numerica: true, celda: (c) => formatearBs(c.ahora) },
            {
              titulo: 'Cambió',
              numerica: true,
              celda: (c) => `${c.cambio > 0 ? '+' : ''}${formatearCantidad(c.cambio)} %`,
            },
          ]}
        />
      }
    >
      <CambiosDeCosto
        cambios={visibles.map((c) => ({ ...c, nombre: c.producto }))}
        etiqueta="Cuánto cambió el costo de preparar cada producto"
      />
    </TarjetaGrafico>
  );
}

function TarjetaPerdidas({ reporte }: { reporte: ReporteProduccion }) {
  const { porProducto, costo } = reporte.perdidas;
  if (porProducto.length === 0) return null;
  const { barras, resto } = principales(
    porProducto.map((p) => ({
      nombre: p.producto,
      valor: p.costo,
      detalle: `${plural(p.perdidas, 'unidad perdida', 'unidades perdidas')}: ${formatearCantidad(p.deCada100)} de cada 100`,
    })),
  );

  return (
    <TarjetaGrafico
      titulo="¿Dónde se pierde más al preparar?"
      respuesta={
        <>
          En <strong>{barras[0].nombre}</strong>: <strong>{formatearBs(barras[0].valor)}</strong>
          {porProducto.length > 1 && <> de los {formatearBs(costo)} perdidos en total</>}.
        </>
      }
      ayuda="Es lo que se planificó preparar y no salió (se quemó, se cayó o rindió menos). La barra es el dinero perdido en ingredientes. Empiece por la primera fila: revise su receta y cómo se prepara."
      tabla={
        <TablaDatos
          filas={porProducto}
          clave={(p) => p.producto}
          nombre="productos"
          columnas={[
            { titulo: 'Producto', celda: (p) => p.producto },
            { titulo: 'Se planificaron', numerica: true, celda: (p) => p.planificadas },
            { titulo: 'Se perdieron', numerica: true, celda: (p) => p.perdidas },
            { titulo: 'De cada 100', numerica: true, celda: (p) => formatearCantidad(p.deCada100) },
            { titulo: 'Dinero perdido', numerica: true, celda: (p) => formatearBs(p.costo) },
          ]}
        />
      }
    >
      <ListaBarras
        filas={barras.map((b) => ({ ...b, cifra: formatearBs(b.valor), color: COLOR_PERDIDA }))}
        etiqueta="Dinero perdido al preparar cada producto"
        pie={resto ? `En los otros ${resto.cuantos} productos se perdieron ${formatearBs(resto.suma)}.` : undefined}
      />
    </TarjetaGrafico>
  );
}

function TarjetaIngredientes({ reporte }: { reporte: ReporteProduccion }) {
  const insumos = reporte.insumosConsumidos;
  if (insumos.length < 2) return null;
  const total = insumos.reduce((s, i) => s + i.costo, 0);
  // En bolivianos y no en cantidad: kilos y litros no se comparan entre sí.
  const { barras, resto } = principales(
    insumos.map((i) => ({
      nombre: i.insumo,
      valor: i.costo,
      detalle: `Se usó: ${formatearMedida(i.cantidad, i.unidad)}`,
    })),
  );

  return (
    <TarjetaGrafico
      titulo="¿En qué ingredientes se gasta más?"
      respuesta={
        <>
          En <strong>{barras[0].nombre}</strong>: de cada Bs 100 en ingredientes,{' '}
          <strong>Bs {deCada100(barras[0].valor, total)}</strong> son de este.
        </>
      }
      ayuda="Cada fila es un ingrediente y la barra es lo que costó todo lo que se usó. Los primeros son los más importantes para negociar con el proveedor: una pequeña rebaja ahí se nota más que en cualquier otro."
      tabla={
        <TablaDatos
          filas={insumos}
          clave={(i) => i.insumo}
          nombre="ingredientes"
          buscarEn={(i) => i.insumo}
          columnas={[
            { titulo: 'Ingrediente', celda: (i) => i.insumo },
            { titulo: 'Se usó', numerica: true, celda: (i) => formatearMedida(i.cantidad, i.unidad) },
            { titulo: 'Costó', numerica: true, celda: (i) => formatearBs(i.costo) },
          ]}
        />
      }
    >
      <ListaBarras
        filas={barras.map((b) => ({ ...b, cifra: formatearBsCorto(b.valor) }))}
        etiqueta="Los ingredientes en que más se gasta, en bolivianos"
        pie={resto ? `Los otros ${resto.cuantos} ingredientes suman ${formatearBsCorto(resto.suma)}.` : undefined}
      />
    </TarjetaGrafico>
  );
}
