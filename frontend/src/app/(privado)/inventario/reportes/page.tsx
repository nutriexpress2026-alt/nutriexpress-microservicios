'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { Selector } from '@/components/ui/Selector';
import { Insignia } from '@/components/ui/Insignia';
import { MarcoReporte } from '@/components/reportes/MarcoReporte';
import { Cifra, Cifras, TablaDatos, TablaReporte, cambioDe } from '@/components/reportes/PiezasReporte';
import { LoMasImportante } from '@/components/reportes/LoMasImportante';
import {
  COLOR_MARCA,
  COLOR_PERDIDA,
  COLOR_SERIE,
  ColumnasEnElTiempo,
  ListaBarras,
  Tablero,
  TarjetaGrafico,
} from '@/components/reportes/Graficos';
import { ESTADO_REPOSICION, ListaDeCompras, enDias } from '@/components/reportes/GraficosDecision';
import type { ExistenciaStock, ItemReposicion, ReporteInventario } from '@/types';
import { formatearBs, formatearBsCorto, formatearCantidad, formatearMedida } from '@/lib/formato';
import { agruparEnElTiempo, diaDe, esPorMes, plural, principales } from '@/lib/series';
import { ETIQUETA_MOTIVO } from '@/lib/inventario';

/** Valor del selector: todos los ítems, o un insumo o producto concreto. */
type Eleccion = 'todos' | `insumo:${number}` | `producto:${number}`;

/**
 * RF-INV-08 — reporte de inventario por fecha e ítem (HU-30).
 *
 * Con todos los artículos responde lo que se decide al comprar: qué falta, en
 * qué se va el dinero, qué se pierde y qué sobra. Con uno solo, cuánto entró y
 * cuánto salió, en su unidad.
 *
 * El filtro ofrece insumos **y** productos terminados: el reporte los mueve a
 * los dos, y antes solo se podía elegir un insumo. La lista sale de
 * `/api/stock` y no de `/api/productos`, porque el reporte vive bajo
 * `STOCK_CONSULTAR` y la gestión de productos exige otro permiso: quien puede
 * ver el reporte tiene que poder usar su filtro.
 *
 * El permiso lo verifica el layout del módulo, igual que las demás pestañas
 * de inventario.
 */
export default function PaginaReporteInventario() {
  const [eleccion, setEleccion] = useState<Eleccion>('todos');
  const [items, setItems] = useState<ExistenciaStock[]>([]);

  useEffect(() => {
    api
      .get<ExistenciaStock[]>('/stock')
      .then(setItems)
      .catch(() => {
        // Sin la lista el filtro queda vacío; el reporte general sigue vivo.
      });
  }, []);

  const filtros = useMemo(() => {
    const [tipo, id] = eleccion.split(':');
    if (tipo === 'insumo') return { idIngrediente: Number(id) };
    if (tipo === 'producto') return { idProducto: Number(id) };
    return {};
  }, [eleccion]);

  const opciones = useMemo(
    () => [
      { valor: 'todos' as Eleccion, etiqueta: 'Todos los artículos' },
      ...items
        .filter((i) => i.tipo === 'insumo')
        .map((i) => ({
          valor: `insumo:${i.id}` as Eleccion,
          etiqueta: i.nombre,
          descripcion: `Insumo · ${i.unidad}`,
        })),
      ...items
        .filter((i) => i.tipo === 'producto')
        .map((i) => ({
          valor: `producto:${i.id}` as Eleccion,
          etiqueta: i.nombre,
          descripcion: 'Producto terminado',
        })),
    ],
    [items],
  );

  return (
    <MarcoReporte<ReporteInventario>
      titulo="Reporte de inventario"
      descripcion="Qué hay que comprar, en qué se gasta, qué se pierde y qué sobra"
      recurso="inventario"
      filtros={filtros}
      controles={
        <Selector<Eleccion>
          etiqueta="Artículo"
          valor={eleccion}
          marcador="Todos los artículos"
          onCambiar={setEleccion}
          opciones={opciones}
        />
      }
      vacio={(r) => r.totalMovimientos === 0}
      tituloVacio="No entró ni salió nada en estas fechas"
    >
      {(reporte) =>
        eleccion !== 'todos' && reporte.porItem.length === 1 ? (
          <DeUnArticulo reporte={reporte} item={reporte.porItem[0]} />
        ) : (
          <DeTodos reporte={reporte} />
        )
      }
    </MarcoReporte>
  );
}

type FilaItem = ReporteInventario['porItem'][number];

/** Para cuántos días alcanza cada artículo, por su nombre y tipo. */
const porArticulo = (reporte: ReporteInventario) =>
  new Map((reporte.reposicion?.items ?? []).map((i) => [`${i.tipo}:${i.item}`, i]));

/* ------------------------------------------------------------------ */
/* Todos los artículos                                                 */
/* ------------------------------------------------------------------ */

function DeTodos({ reporte }: { reporte: ReporteInventario }) {
  const { resumen, comparacion, perdidas } = reporte;
  const reposicion = reporte.reposicion?.items ?? [];
  const porComprar = reposicion.filter((i) => ['agotado', 'urgente', 'pronto'].includes(i.estado));
  const sobran = reposicion.filter((i) => i.estado === 'sobra');
  const deMas = sobran.reduce((s, i) => s + (i.valor ?? 0), 0);
  const sinValor = sobran.filter((i) => i.valor === null).length;
  const dias = porArticulo(reporte);

  return (
    <>
      <Cifras>
        <Cifra
          etiqueta="Se gastó en compras"
          valor={formatearBs(resumen.gastado)}
          destacada
          cambio={cambioDe(resumen, comparacion, (r) => r.gastado)}
          ayuda="Lo que se pagó a los proveedores"
        />
        <Cifra
          etiqueta="Se perdió"
          valor={formatearBs(resumen.perdido)}
          negativa={resumen.perdido > 0}
          cambio={cambioDe(resumen, comparacion, (r) => r.perdido, 'baja')}
          ayuda={
            resumen.perdido === 0 && perdidas.sinCosto === 0
              ? 'No se registró nada vencido ni dañado'
              : 'Vencido, dañado o que no se vendió. Es aproximado'
          }
        />
        <Cifra
          etiqueta="Hay que comprar"
          valor={plural(porComprar.length, 'artículo', 'artículos')}
          ayuda={porComprar.length === 0 ? 'Todo alcanza para más de una semana' : 'Se acabaron o alcanzan para pocos días'}
        />
        <Cifra
          etiqueta="Hay de más"
          valor={sobran.length > 0 && sinValor === sobran.length ? 'No se sabe' : formatearBs(deMas)}
          ayuda={
            sobran.length === 0
              ? 'Ningún artículo está de más'
              : `${plural(sobran.length, 'artículo alcanza', 'artículos alcanzan')} para mucho tiempo${
                  sinValor > 0 ? `. Falta sumar ${sinValor}: no se sabe cuánto vale${sinValor === 1 ? '' : 'n'}` : ''
                }`
          }
        />
      </Cifras>

      <LoMasImportante hallazgos={reporte.hallazgos} />

      <TarjetaQueComprar reporte={reporte} />
      <TarjetaGastoEnElTiempo reporte={reporte} />

      <Tablero>
        <TarjetaEnQueSeGasta reporte={reporte} />
        <TarjetaPerdidas reporte={reporte} />
        <TarjetaSobra items={sobran} total={deMas} />
      </Tablero>

      <TablaReporte
        titulo="Cada artículo"
        descripcion="Lo que entró y salió en estas fechas, y lo que hay hoy"
        filas={reporte.porItem}
        clave={(i) => `${i.tipo}:${i.item}`}
        nombre="artículos"
        buscarEn={(i) => `${i.item} ${i.tipo}`}
        columnas={[
          { titulo: 'Artículo', celda: (i) => i.item },
          {
            titulo: 'Qué es',
            celda: (i: FilaItem) => (
              <Insignia tono={i.tipo === 'Insumo' ? 'info' : 'marca'}>{i.tipo}</Insignia>
            ),
          },
          { titulo: 'Entró', numerica: true, celda: (i) => formatearMedida(i.entradas, i.unidad) },
          { titulo: 'Salió', numerica: true, celda: (i) => formatearMedida(i.salidas, i.unidad) },
          { titulo: 'Hay hoy', numerica: true, celda: (i) => formatearMedida(i.existencia, i.unidad) },
          {
            titulo: 'Alcanza para',
            numerica: true,
            // Lo que se prepara en la cocina no se compra: no tiene días.
            celda: (i) => {
              const r = dias.get(`${i.tipo}:${i.item}`);
              return !r ? '—' : r.estado === 'agotado' ? 'Se acabó' : enDias(r.dias);
            },
          },
        ]}
      />

      <TablaMovimientos reporte={reporte} />
    </>
  );
}

/** Cuántos artículos por comprar entran en el dibujo. Todos están en la tabla. */
const POR_COMPRAR_VISIBLES = 12;
/** Si nada urge, los que se acaban primero, para tenerlos presentes. */
const SIN_URGENCIA_VISIBLES = 6;

function TarjetaQueComprar({ reporte }: { reporte: ReporteInventario }) {
  const { reposicion } = reporte;
  if (!reposicion || reposicion.items.length === 0) return null;
  const items = [...reposicion.items].sort((a, b) => a.dias - b.dias);
  const porComprar = items.filter((i) => ['agotado', 'urgente', 'pronto'].includes(i.estado));
  const yaMismo = items.filter((i) => i.estado === 'agotado' || i.estado === 'urgente');
  const visibles = porComprar.length > 0 ? porComprar.slice(0, POR_COMPRAR_VISIBLES) : items.slice(0, SIN_URGENCIA_VISIBLES);
  const afuera = porComprar.length - visibles.length;

  return (
    <TarjetaGrafico
      titulo="¿Qué hay que comprar primero?"
      respuesta={
        porComprar.length === 0 ? (
          <>
            Por ahora, nada urgente. Lo primero que se va a acabar es <strong>{items[0].item}</strong>, en{' '}
            {enDias(items[0].dias)}.
          </>
        ) : yaMismo.length === 0 ? (
          <>
            Nada es para hoy, pero esta semana hay que comprar{' '}
            <strong>{plural(porComprar.length, 'artículo', 'artículos')}</strong>.
          </>
        ) : (
          <>
            <strong>{plural(yaMismo.length, 'artículo', 'artículos')}</strong> cuanto antes
            {porComprar.length > yaMismo.length && (
              <> y {porComprar.length - yaMismo.length} más durante la semana</>
            )}
            .
          </>
        )
      }
      ayuda={`La barra es como el tanque de un auto: casi vacía quiere decir que se está por acabar. Los días se calculan con lo que se usó por día en ${
        reposicion.diasDeUso === 1 ? 'el último día' : `los últimos ${reposicion.diasDeUso} días`
      } del período. Si va a vender más de lo normal, se acabará antes. Entran los ingredientes y los productos que se compran hechos, no los que se preparan en la cocina.`}
      tabla={
        <TablaDatos
          filas={items}
          clave={(i) => `${i.tipo}:${i.item}`}
          nombre="artículos"
          buscarEn={(i) => i.item}
          columnas={[
            { titulo: 'Artículo', celda: (i) => i.item },
            {
              titulo: 'Qué hacer',
              celda: (i: ItemReposicion) => (
                <Insignia tono={ESTADO_REPOSICION[i.estado].tono}>{ESTADO_REPOSICION[i.estado].texto}</Insignia>
              ),
            },
            {
              titulo: 'Alcanza para',
              numerica: true,
              celda: (i) => (i.estado === 'agotado' ? '—' : enDias(i.dias)),
            },
            { titulo: 'Hay hoy', numerica: true, celda: (i) => formatearMedida(i.existencia, i.unidad) },
            { titulo: 'Se usa por día', numerica: true, celda: (i) => formatearMedida(i.usoPorDia, i.unidad) },
          ]}
        />
      }
    >
      <ListaDeCompras items={visibles} />
      {afuera > 0 && (
        <p className="mt-4 px-1 text-sm text-tinta-suave">
          {afuera === 1 ? 'Falta 1 más' : `Faltan ${afuera} más`}: la lista completa está en «Tabla».
        </p>
      )}
    </TarjetaGrafico>
  );
}

function TarjetaGastoEnElTiempo({ reporte }: { reporte: ReporteInventario }) {
  const { compras } = reporte;
  const dias = agruparEnElTiempo(
    reporte.desde,
    reporte.hasta,
    compras.porDia.map((d) => ({ dia: d.dia, valores: { total: d.total, veces: 1 } })),
    { total: 0, veces: 0 },
  );
  if (dias.length < 2 || compras.porDia.length === 0) return null;
  const porMes = esPorMes(dias);
  const mayor = dias.reduce((a, b) => (b.total > a.total ? b : a));

  return (
    <TarjetaGrafico
      titulo={porMes ? '¿Cuánto se gastó en compras cada mes?' : '¿Qué días se gastó en compras?'}
      respuesta={
        <>
          Se compró en <strong>{plural(compras.porDia.length, 'día distinto', 'días distintos')}</strong>.{' '}
          {porMes ? 'El mes en que más se gastó fue ' : 'El día en que más se gastó fue el '}
          <strong>{mayor.etiquetaLarga}</strong>, con <strong>{formatearBsCorto(mayor.total)}</strong>.
        </>
      }
      ayuda={`Cada columna es ${
        porMes ? 'un mes' : 'un día'
      } y su altura es lo que se pagó a los proveedores. Sirve para saber cuándo necesita tener dinero listo. Solo cuenta lo comprado: lo que se prepara en la cocina no se suma otra vez, porque sus ingredientes ya se pagaron.`}
      tabla={
        <TablaDatos
          filas={dias.filter((d) => d.total > 0)}
          clave={(d) => d.clave}
          nombre={porMes ? 'meses' : 'días'}
          columnas={[
            { titulo: porMes ? 'Mes' : 'Día', celda: (d) => d.etiquetaLarga },
            { titulo: 'Se gastó', numerica: true, celda: (d) => formatearBs(d.total) },
          ]}
        />
      }
    >
      <ColumnasEnElTiempo
        datos={dias}
        series={[{ clave: 'total', nombre: 'en compras', color: COLOR_MARCA }]}
        formatear={formatearBsCorto}
        etiqueta={`Gasto en compras cada ${porMes ? 'mes' : 'día'}`}
      />
    </TarjetaGrafico>
  );
}

function TarjetaEnQueSeGasta({ reporte }: { reporte: ReporteInventario }) {
  const { porItem } = reporte.compras;
  if (porItem.length < 2) return null;
  const { barras, resto } = principales(
    porItem.map((i) => ({
      nombre: i.item,
      valor: i.total,
      detalle: `Se compró: ${formatearMedida(i.cantidad, i.unidad)}`,
    })),
  );

  return (
    <TarjetaGrafico
      titulo="¿En qué se va el dinero de las compras?"
      respuesta={
        <>
          Lo que más cuesta es <strong>{barras[0].nombre}</strong>: de cada Bs 100 gastados,{' '}
          <strong>Bs {formatearCantidad(Math.round(porItem[0].deCada100))}</strong> son de este artículo.
        </>
      }
      ayuda="Cada fila es un artículo y la barra es lo que se pagó por él. Los primeros son los más importantes para pedir mejor precio: una pequeña rebaja ahí ahorra más que en cualquier otro."
      tabla={
        <TablaDatos
          filas={porItem}
          clave={(i) => `${i.tipo}:${i.item}`}
          nombre="artículos"
          buscarEn={(i) => i.item}
          columnas={[
            { titulo: 'Artículo', celda: (i) => i.item },
            { titulo: 'Se compró', numerica: true, celda: (i) => formatearMedida(i.cantidad, i.unidad) },
            { titulo: 'Se gastó', numerica: true, celda: (i) => formatearBs(i.total) },
            { titulo: 'De cada Bs 100', numerica: true, celda: (i) => formatearBs(i.deCada100) },
          ]}
        />
      }
    >
      <ListaBarras
        filas={barras.map((b) => ({ ...b, cifra: formatearBsCorto(b.valor) }))}
        etiqueta="En qué artículos se gastó más"
        pie={resto ? `Los otros ${resto.cuantos} artículos suman ${formatearBsCorto(resto.suma)}.` : undefined}
      />
    </TarjetaGrafico>
  );
}

function TarjetaPerdidas({ reporte }: { reporte: ReporteInventario }) {
  const { porItem, total, sinCosto } = reporte.perdidas;
  const conCosto = porItem.filter((i): i is typeof i & { costo: number } => i.costo !== null && i.costo > 0);
  if (conCosto.length === 0) return null;
  const { barras, resto } = principales(
    conCosto.map((i) => ({
      nombre: i.item,
      valor: i.costo,
      detalle: `Se perdió: ${formatearMedida(i.cantidad, i.unidad)}`,
    })),
  );
  const pies = [
    resto ? `Los otros ${resto.cuantos} artículos suman ${formatearBs(resto.suma)}.` : '',
    sinCosto > 0
      ? `${sinCosto === 1 ? 'Falta 1 artículo perdido' : `Faltan ${sinCosto} artículos perdidos`}: no se sabe cuánto costó.`
      : '',
  ].filter(Boolean);

  return (
    <TarjetaGrafico
      titulo="¿Qué se pierde más?"
      respuesta={
        <>
          <strong>{barras[0].nombre}</strong>: <strong>{formatearBs(barras[0].valor)}</strong>
          {conCosto.length > 1 && <> de los {formatearBs(total)} perdidos en total</>}.
        </>
      }
      ayuda="Es lo que se venció, se dañó o no se vendió, y hubo que tirar. El dinero es aproximado: se calcula con lo que costó, en promedio, lo que entró en estas fechas. Empiece por la primera fila: compre o prepare menos cada vez, y use primero lo que vence antes."
      tabla={
        <TablaDatos
          filas={porItem}
          clave={(i) => `${i.tipo}:${i.item}`}
          nombre="artículos"
          columnas={[
            { titulo: 'Artículo', celda: (i) => i.item },
            { titulo: 'Se perdió', numerica: true, celda: (i) => formatearMedida(i.cantidad, i.unidad) },
            {
              titulo: 'Dinero perdido',
              numerica: true,
              celda: (i) => (i.costo === null ? 'No se sabe' : formatearBs(i.costo)),
            },
          ]}
        />
      }
    >
      <ListaBarras
        filas={barras.map((b) => ({ ...b, cifra: formatearBs(b.valor), color: COLOR_PERDIDA }))}
        etiqueta="Dinero perdido en cada artículo"
        pie={pies.length > 0 ? pies.join(' ') : undefined}
      />
    </TarjetaGrafico>
  );
}

function TarjetaSobra({ items, total }: { items: ItemReposicion[]; total: number }) {
  const conValor = items.filter((i): i is ItemReposicion & { valor: number } => i.valor !== null && i.valor > 0);
  if (conValor.length === 0) return null;
  const { barras, resto } = principales(
    conValor.map((i) => ({ nombre: i.item, valor: i.valor, detalle: `Alcanza para ${enDias(i.dias)}` })),
  );
  const sinValor = items.filter((i) => i.valor === null).map((i) => i.item);
  const pies = [
    resto ? `Los otros ${resto.cuantos} artículos suman ${formatearBs(resto.suma)}.` : '',
    sinValor.length > 0
      ? `También ${sinValor.length === 1 ? 'sobra' : 'sobran'}, pero no se sabe cuánto ${
          sinValor.length === 1 ? 'vale' : 'valen'
        }: ${sinValor.join(', ')}.`
      : '',
  ].filter(Boolean);

  return (
    <TarjetaGrafico
      titulo="¿De qué hay demasiado?"
      respuesta={
        <>
          Hay <strong>{formatearBs(total)}</strong> guardados en cosas que alcanzan para mucho tiempo. No compre más de
          esto por ahora.
        </>
      }
      ayuda="Son los artículos que, al ritmo que se usan, alcanzan para más de 45 días. La barra es cuánto dinero, aproximadamente, hay guardado en cada uno. Ese dinero está parado, y lo que se guarda mucho tiempo puede vencerse."
      tabla={
        <TablaDatos
          filas={items}
          clave={(i) => `${i.tipo}:${i.item}`}
          nombre="artículos"
          columnas={[
            { titulo: 'Artículo', celda: (i) => i.item },
            { titulo: 'Hay hoy', numerica: true, celda: (i) => formatearMedida(i.existencia, i.unidad) },
            { titulo: 'Alcanza para', numerica: true, celda: (i) => enDias(i.dias) },
            {
              titulo: 'Vale',
              numerica: true,
              celda: (i) => (i.valor === null ? 'No se sabe' : formatearBs(i.valor)),
            },
          ]}
        />
      }
    >
      <ListaBarras
        filas={barras.map((b) => ({ ...b, cifra: formatearBs(b.valor), color: ESTADO_REPOSICION.sobra.color }))}
        etiqueta="Dinero guardado en los artículos que sobran"
        pie={pies.length > 0 ? pies.join(' ') : undefined}
      />
    </TarjetaGrafico>
  );
}

/* ------------------------------------------------------------------ */
/* Un artículo                                                         */
/* ------------------------------------------------------------------ */

/**
 * Con un artículo elegido se puede decir **cuánto** entró y salió, en su
 * unidad. Con todos no: no se suman kilos con litros.
 */
function DeUnArticulo({ reporte, item }: { reporte: ReporteInventario; item: FilaItem }) {
  const reposicion = porArticulo(reporte).get(`${item.tipo}:${item.item}`);
  const cantidad = (n: number) => formatearMedida(n, item.unidad);

  return (
    <>
      <Cifras>
        <Cifra
          etiqueta="Hay hoy"
          valor={cantidad(item.existencia)}
          destacada
          ayuda={
            !reposicion
              ? 'Sumando todos los almacenes'
              : reposicion.estado === 'agotado'
                ? 'Se acabó'
                : `Alcanza para ${enDias(reposicion.dias)}`
          }
        />
        <Cifra etiqueta="Entró" valor={cantidad(item.entradas)} ayuda="En estas fechas" />
        <Cifra etiqueta="Salió" valor={cantidad(item.salidas)} ayuda="En estas fechas" />
        <Cifra
          etiqueta="Se gastó en comprarlo"
          valor={formatearBs(reporte.resumen.gastado)}
          cambio={cambioDe(reporte.resumen, reporte.comparacion, (r) => r.gastado)}
          ayuda={reporte.resumen.gastado === 0 ? 'No se compró en estas fechas' : 'Lo que se pagó a los proveedores'}
        />
      </Cifras>

      <LoMasImportante hallazgos={reporte.hallazgos} />

      <TarjetaEntroSalio reporte={reporte} item={item} />
      <TablaMovimientos reporte={reporte} abierta />
    </>
  );
}

function TarjetaEntroSalio({ reporte, item }: { reporte: ReporteInventario; item: FilaItem }) {
  const cantidad = (n: number) => formatearMedida(n, item.unidad);
  const dias = agruparEnElTiempo(
    reporte.desde,
    reporte.hasta,
    reporte.movimientos.map((m) => ({
      dia: diaDe(m.fecha),
      valores: { entro: m.tipo === 'Ingreso' ? m.cantidad : 0, salio: m.tipo === 'Egreso' ? m.cantidad : 0 },
    })),
    { entro: 0, salio: 0 },
  );
  if (dias.length < 2) return null;
  const porMes = esPorMes(dias);

  return (
    <TarjetaGrafico
      titulo={`¿Cuánto entró y salió cada ${porMes ? 'mes' : 'día'}?`}
      respuesta={
        item.entradas >= item.salidas ? (
          <>
            Entró <strong>más de lo que salió</strong>: quedaron {cantidad(item.entradas - item.salidas)} más que al
            empezar.
          </>
        ) : (
          <>
            Salió <strong>más de lo que entró</strong>: quedaron {cantidad(item.salidas - item.entradas)} menos que al
            empezar.
          </>
        )
      }
      ayuda={`Las columnas hacia arriba son lo que entró y las de abajo, lo que salió, en ${item.unidad === 'u' ? 'unidades' : item.unidad}. Si las de abajo son casi siempre más grandes, se está usando más de lo que se repone.`}
      tabla={
        <TablaDatos
          filas={dias.filter((d) => d.entro > 0 || d.salio > 0)}
          clave={(d) => d.clave}
          nombre={porMes ? 'meses' : 'días'}
          columnas={[
            { titulo: porMes ? 'Mes' : 'Día', celda: (d) => d.etiquetaLarga },
            { titulo: 'Entró', numerica: true, celda: (d) => cantidad(d.entro) },
            { titulo: 'Salió', numerica: true, celda: (d) => cantidad(d.salio) },
          ]}
        />
      }
    >
      <ColumnasEnElTiempo
        datos={dias}
        series={[
          { clave: 'entro', nombre: 'Entró', color: COLOR_SERIE[0] },
          { clave: 'salio', nombre: 'Salió', color: COLOR_SERIE[1], haciaAbajo: true },
        ]}
        formatear={cantidad}
        etiqueta={`Lo que entró y salió de ${item.item} cada ${porMes ? 'mes' : 'día'}`}
      />
    </TarjetaGrafico>
  );
}

/* ------------------------------------------------------------------ */
/* El detalle                                                          */
/* ------------------------------------------------------------------ */

/** Cada entrada y salida. Con todos los artículos son miles: va cerrada. */
function TablaMovimientos({ reporte, abierta = false }: { reporte: ReporteInventario; abierta?: boolean }) {
  const { movimientos, totalMovimientos } = reporte;
  return (
    <TablaReporte
      titulo="Cada entrada y salida"
      descripcion={
        totalMovimientos > movimientos.length
          ? `Las ${movimientos.length.toLocaleString('es-BO')} más recientes de ${totalMovimientos.toLocaleString(
              'es-BO',
            )}. Para ver las demás, elija fechas más cortas o un artículo`
          : 'Para revisar una en particular. Primero, las más recientes'
      }
      plegada={!abierta}
      filas={[...movimientos].reverse()}
      clave={(m, indice) => `${m.fecha}-${m.tipoItem}-${m.item}-${indice}`}
      nombre="entradas y salidas"
      buscarEn={(m) =>
        [
          m.item,
          ETIQUETA_MOTIVO[m.motivo] ?? m.motivo,
          m.referencia,
          new Date(m.fecha).toLocaleDateString('es-BO'),
        ].join(' ')
      }
      columnas={[
        { titulo: 'Fecha', celda: (m) => new Date(m.fecha).toLocaleDateString('es-BO') },
        {
          titulo: 'Qué pasó',
          celda: (m) => (
            <Insignia tono={m.tipo === 'Ingreso' ? 'marca' : 'aviso'}>{m.tipo === 'Ingreso' ? 'Entró' : 'Salió'}</Insignia>
          ),
        },
        { titulo: 'Por qué', celda: (m) => ETIQUETA_MOTIVO[m.motivo] ?? m.motivo },
        { titulo: 'Artículo', celda: (m) => m.item },
        { titulo: 'Cantidad', numerica: true, celda: (m) => `${formatearCantidad(m.cantidad)} ${m.unidad}` },
        {
          titulo: 'Costó',
          numerica: true,
          // Una salida no tiene costo propio: se muestra vacío en vez de un
          // cero que se leería como "salió gratis".
          celda: (m) => (m.costo === null ? '—' : formatearBs(m.costo)),
        },
        {
          // De dónde vino o para qué salió: el proveedor, o la orden de
          // producción y lo que se elaboró con ese insumo.
          titulo: 'Detalle',
          celda: (m) => m.referencia ?? '—',
        },
      ]}
    />
  );
}
