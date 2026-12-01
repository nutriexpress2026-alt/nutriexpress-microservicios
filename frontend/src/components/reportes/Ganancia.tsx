import { Info } from 'lucide-react';
import { Cifra, type CambioCifra, type ColumnaTabla } from './PiezasReporte';
import type { GananciaReporte } from '@/types';
import { formatearBs, formatearBsCorto } from '@/lib/formato';

/**
 * La ganancia de lo vendido, igual en el reporte de ventas y en el de pedidos.
 *
 * - **Ganancia**: lo vendido menos lo que costó. El costo es el que tenía el
 *   producto al venderse, guardado en cada línea, así que una compra posterior
 *   más cara no reescribe lo que ya se ganó.
 * - **De cada Bs 100**: cuántos quedan después de pagar ese costo. Es el margen,
 *   dicho como se lo diría el dueño a un socio.
 *
 * Es ganancia bruta: no descuenta alquiler, sueldos ni servicios, que el
 * sistema no registra. Se dice siempre, para que nadie la tome por la final.
 */
export function CifraGanancia({ ganancia, cambio }: { ganancia: GananciaReporte; cambio?: CambioCifra }) {
  const { ganancia: bruta, margen } = ganancia;
  return (
    <Cifra
      etiqueta="Ganancia"
      valor={bruta === null ? 'Sin datos' : formatearBs(bruta)}
      negativa={bruta !== null && bruta < 0}
      cambio={cambio}
      ayuda={
        bruta === null || margen === null
          ? 'Todavía no se sabe cuánto costó lo vendido'
          : bruta < 0
            ? 'Se vendió por menos de lo que costó'
            : `De cada Bs 100 quedan ${formatearBsCorto(margen)}. Falta descontar sueldos, alquiler y servicios`
      }
    />
  );
}

/** Lo vendido que no entra en la ganancia porque no se sabe cuánto costó. */
export function AvisoSinCosto({ unidades }: { unidades: number }) {
  if (unidades === 0) return null;
  return (
    <p className="flex items-start gap-2 px-1 text-sm text-tinta-suave">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        {unidades === 1
          ? 'Una unidad vendida no entra en la ganancia porque no se sabe cuánto costó.'
          : `${unidades} unidades vendidas no entran en la ganancia porque no se sabe cuánto costaron.`}{' '}
        El costo se conoce desde la primera compra o la primera vez que se prepara el producto.
      </span>
    </p>
  );
}

/** Lo que costó, la ganancia y cuánto queda de cada Bs 100, como columnas de la tabla por producto. */
export function columnasGanancia<F extends GananciaReporte>(): ColumnaTabla<F>[] {
  return [
    {
      titulo: 'Costó',
      numerica: true,
      celda: (f) => (f.costo === null ? '—' : formatearBs(f.costo)),
    },
    {
      titulo: 'Ganancia',
      numerica: true,
      celda: (f) =>
        f.ganancia === null ? (
          '—'
        ) : (
          <span className={f.ganancia < 0 ? 'text-peligro' : 'text-marca-300'}>
            {formatearBs(f.ganancia)}
          </span>
        ),
    },
    {
      titulo: 'De cada Bs 100 quedan',
      numerica: true,
      celda: (f) => (f.margen === null ? '—' : formatearBs(f.margen)),
    },
  ];
}
