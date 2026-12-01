import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MarcoReporte } from '@/components/reportes/MarcoReporte';
import { TablaReporte } from '@/components/reportes/PiezasReporte';
import { fechaIsoLocal } from '@/lib/formato';
import { periodosRapidos } from '@/lib/periodos';

/**
 * El armazón común a los cuatro reportes (RF-VEN-07, RF-PED-10, RF-PRO-08 y
 * RF-INV-08).
 *
 * Lo que se comprueba aquí vale para los cuatro: que consulte con el rango y
 * los filtros, que un reporte vacío lo diga en vez de mostrar tablas en cero,
 * y que un fallo del correo no se anuncie como éxito.
 */

const notificar = vi.fn();

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), descargar: vi.fn() },
  ErrorApi: class ErrorApi extends Error {
    constructor(
      public estado: number,
      mensaje: string,
    ) {
      super(mensaje);
    }
  },
}));

vi.mock('@/components/ui/Notificaciones', () => ({
  useNotificaciones: () => ({ notificar }),
}));

const { api } = await import('@/lib/api');
const consultar = vi.mocked(api.get);
const enviar = vi.mocked(api.post);

interface ReportePrueba {
  resumen: { total: number };
  lineas: { nombre: string; importe: number }[];
}

const VACIO: ReportePrueba = { resumen: { total: 0 }, lineas: [] };
const CON_DATOS: ReportePrueba = {
  resumen: { total: 120 },
  lineas: [{ nombre: 'Jugo de guayaba', importe: 120 }],
};

function dibujar(filtros?: Record<string, string | number | undefined>) {
  return render(
    <MarcoReporte<ReportePrueba>
      titulo="Reporte de prueba"
      descripcion="Para verificar el armazón"
      recurso="prueba"
      filtros={filtros}
      vacio={(r) => r.lineas.length === 0}
      tituloVacio="Sin datos en el período"
    >
      {(reporte) => (
        <TablaReporte
          titulo="Detalle"
          filas={reporte.lineas}
          clave={(l) => l.nombre}
          columnas={[
            { titulo: 'Concepto', celda: (l) => l.nombre },
            { titulo: 'Importe', numerica: true, celda: (l) => l.importe },
          ]}
        />
      )}
    </MarcoReporte>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  consultar.mockResolvedValue(CON_DATOS);
});

describe('MarcoReporte', () => {
  it('se abre con los últimos 30 días, y lo muestra en su botón', async () => {
    dibujar();

    await waitFor(() => expect(consultar).toHaveBeenCalled());

    const parametros = new URLSearchParams((consultar.mock.calls[0][0] as string).split('?')[1]);
    const dias = (Date.parse(parametros.get('hasta')!) - Date.parse(parametros.get('desde')!)) / 86_400_000;
    expect(consultar.mock.calls[0][0]).toContain('/reportes/prueba?');
    expect(dias).toBe(29);
    expect(screen.getByRole('button', { name: '30 días' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('un botón cambia las fechas, y una fecha a mano suelta el botón', async () => {
    const usuario = userEvent.setup();
    dibujar();
    await waitFor(() => expect(consultar).toHaveBeenCalledTimes(1));

    await usuario.click(screen.getByRole('button', { name: 'Hoy' }));
    await waitFor(() => expect(consultar).toHaveBeenCalledTimes(2));
    const hoy = fechaIsoLocal();
    expect(consultar.mock.calls[1][0]).toContain(`desde=${hoy}&hasta=${hoy}`);
    expect(screen.getByRole('button', { name: 'Hoy' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '30 días' })).toHaveAttribute('aria-pressed', 'false');

    await usuario.clear(screen.getByLabelText('Desde'));
    await usuario.type(screen.getByLabelText('Desde'), '2026-01-15');
    expect(screen.getByRole('button', { name: 'Hoy' })).toHaveAttribute('aria-pressed', 'false');
  });

  /** El filtro tiene que viajar; si se queda en la pantalla, el PDF miente. */
  it('agrega los filtros propios del reporte a la consulta', async () => {
    dibujar({ idProducto: 7 });

    await waitFor(() => expect(consultar).toHaveBeenCalled());
    expect(consultar.mock.calls[0][0]).toContain('idProducto=7');
  });

  it('omite los filtros sin valor en vez de mandarlos vacíos', async () => {
    dibujar({ idProducto: undefined, estado: '' });

    await waitFor(() => expect(consultar).toHaveBeenCalled());
    const ruta = consultar.mock.calls[0][0] as string;
    expect(ruta).not.toContain('idProducto');
    expect(ruta).not.toContain('estado');
  });

  it('vuelve a consultar cuando cambia el rango', async () => {
    const usuario = userEvent.setup();
    dibujar();
    await waitFor(() => expect(consultar).toHaveBeenCalledTimes(1));

    await usuario.clear(screen.getByLabelText('Desde'));
    await usuario.type(screen.getByLabelText('Desde'), '2026-01-15');

    await waitFor(() => {
      expect(consultar.mock.calls.at(-1)?.[0]).toContain('desde=2026-01-15');
    });
  });

  /**
   * Una consulta vieja y lenta que contesta al final no puede dejar en pantalla
   * las cifras de un período con las fechas de otro.
   */
  it('descarta la respuesta atrasada de una consulta anterior', async () => {
    const usuario = userEvent.setup();
    const conNombre = (nombre: string): ReportePrueba => ({ resumen: { total: 1 }, lineas: [{ nombre, importe: 1 }] });
    let contestarVieja: (r: ReportePrueba) => void = () => {};
    consultar.mockReturnValueOnce(new Promise((listo) => (contestarVieja = listo)));
    consultar.mockResolvedValueOnce(conNombre('Lo de hoy'));
    dibujar();

    await usuario.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(await screen.findByText('Lo de hoy')).toBeInTheDocument();

    await act(async () => contestarVieja(conNombre('Lo de los 30 días')));
    expect(screen.getByText('Lo de hoy')).toBeInTheDocument();
    expect(screen.queryByText('Lo de los 30 días')).not.toBeInTheDocument();
  });

  it('un error atrasado tampoco borra el reporte que ya se ve', async () => {
    const usuario = userEvent.setup();
    let fallarVieja: (e: Error) => void = () => {};
    consultar.mockReturnValueOnce(new Promise((_, fallar) => (fallarVieja = fallar)));
    consultar.mockResolvedValueOnce(CON_DATOS);
    dibujar();

    await usuario.click(screen.getByRole('button', { name: 'Hoy' }));
    expect(await screen.findByText('Jugo de guayaba')).toBeInTheDocument();

    await act(async () => fallarVieja(new Error('tarde')));
    expect(screen.getByText('Jugo de guayaba')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('mientras carga lo dice con palabras, y al llegar los datos se quita', async () => {
    dibujar();
    expect(screen.getByRole('status')).toHaveTextContent('Preparando el reporte');

    expect(await screen.findByText('Jugo de guayaba')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  /** Una tabla en cero se lee como un error; el vacío hay que nombrarlo. */
  it('avisa cuando el período no tiene nada, en vez de dibujar tablas vacías', async () => {
    consultar.mockResolvedValue(VACIO);
    dibujar();

    expect(await screen.findByText('Sin datos en el período')).toBeInTheDocument();
    expect(screen.queryByText('Detalle')).not.toBeInTheDocument();
  });

  it('muestra el error del servidor sin romper la pantalla', async () => {
    const { ErrorApi } = await import('@/lib/api');
    consultar.mockRejectedValue(new ErrorApi(400, 'El rango no puede superar 366 días'));
    dibujar();

    expect(await screen.findByRole('alert')).toHaveTextContent('366 días');
  });

  describe('Envío por correo', () => {
    it('manda el rango, los filtros y el destinatario', async () => {
      const usuario = userEvent.setup();
      enviar.mockResolvedValue({ enviado: true });
      dibujar({ idProducto: 7 });

      await screen.findByText('Jugo de guayaba');
      await usuario.click(screen.getByRole('button', { name: /Enviar por correo/ }));
      await usuario.type(screen.getByLabelText(/destinatario/), 'duenio@nutriexpress.bo');
      await usuario.click(screen.getByRole('button', { name: /^Enviar$/ }));

      await waitFor(() => expect(enviar).toHaveBeenCalled());
      expect(enviar.mock.calls[0][1]).toMatchObject({
        idProducto: 7,
        para: 'duenio@nutriexpress.bo',
      });
    });

    /**
     * Que el servidor de correo esté caído no invalida el reporte, pero
     * tampoco puede anunciarse como enviado: quien lo pidió estaría esperando
     * un mensaje que nunca sale.
     */
    it('no anuncia como enviado lo que el servidor rechazó', async () => {
      const usuario = userEvent.setup();
      enviar.mockResolvedValue({ enviado: false, motivo: 'El buzón no existe' });
      dibujar();

      await screen.findByText('Jugo de guayaba');
      await usuario.click(screen.getByRole('button', { name: /Enviar por correo/ }));
      await usuario.type(screen.getByLabelText(/destinatario/), 'nadie@ninguna.parte');
      await usuario.click(screen.getByRole('button', { name: /^Enviar$/ }));

      await waitFor(() => expect(notificar).toHaveBeenCalledWith('error', 'El buzón no existe'));
    });

    it('no deja enviar sin una dirección de correo', async () => {
      const usuario = userEvent.setup();
      dibujar();

      await screen.findByText('Jugo de guayaba');
      await usuario.click(screen.getByRole('button', { name: /Enviar por correo/ }));

      expect(screen.getByRole('button', { name: /^Enviar$/ })).toBeDisabled();
    });
  });
});

describe('periodosRapidos', () => {
  const de = (nombre: string, hoy: Date) => {
    const { desde, hasta } = periodosRapidos(hoy).find((p) => p.nombre === nombre)!;
    return [desde, hasta];
  };

  it('cuenta los días con hoy incluido', () => {
    const hoy = new Date(2026, 10, 30);
    expect(de('Hoy', hoy)).toEqual(['2026-11-30', '2026-11-30']);
    expect(de('7 días', hoy)).toEqual(['2026-11-24', '2026-11-30']);
    expect(de('30 días', hoy)).toEqual(['2026-11-01', '2026-11-30']);
  });

  it('«Mes pasado» es el mes completo, también en enero', () => {
    expect(de('Mes pasado', new Date(2026, 11, 1))).toEqual(['2026-11-01', '2026-11-30']);
    expect(de('Mes pasado', new Date(2027, 0, 15))).toEqual(['2026-12-01', '2026-12-31']);
  });

  it('«3 meses» y «6 meses» terminan hoy', () => {
    const hoy = new Date(2026, 10, 15);
    expect(de('3 meses', hoy)).toEqual(['2026-08-16', '2026-11-15']);
    expect(de('6 meses', hoy)).toEqual(['2026-05-16', '2026-11-15']);
  });
});

describe('TablaReporte', () => {
  const productos = Array.from({ length: 12 }, (_, i) => ({ nombre: i === 11 ? 'Limón' : `Producto ${i + 1}` }));
  const tabla = (extra = {}) => (
    <TablaReporte
      titulo="Detalle"
      filas={productos}
      clave={(p) => p.nombre}
      nombre="productos"
      buscarEn={(p: { nombre: string }) => p.nombre}
      columnas={[{ titulo: 'Producto', celda: (p) => p.nombre }]}
      {...extra}
    />
  );

  it('muestra diez filas y las demás en la página siguiente', async () => {
    render(tabla());

    expect(screen.getByText('Producto 10')).toBeInTheDocument();
    expect(screen.queryByText('Limón')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Página siguiente' }));
    expect(screen.getByText('Limón')).toBeInTheDocument();
    expect(screen.queryByText('Producto 10')).not.toBeInTheDocument();
  });

  it('busca en todas las páginas, sin tildes ni mayúsculas, y lo dice si no hay', async () => {
    render(tabla());
    const buscador = screen.getByRole('searchbox', { name: 'Buscar entre productos' });

    await userEvent.type(buscador, 'limon');
    expect(screen.getByText('Limón')).toBeInTheDocument();
    expect(screen.queryByText('Producto 1')).not.toBeInTheDocument();

    await userEvent.clear(buscador);
    await userEvent.type(buscador, 'pizza');
    expect(screen.getByText('No hay productos con «pizza».')).toBeInTheDocument();
  });

  it('plegada, se abre con un botón', async () => {
    render(tabla({ plegada: true }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    const boton = screen.getByRole('button', { name: /Detalle/ });
    expect(boton).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(boton);
    expect(boton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('dice que no hay datos en vez de dejar el cuerpo en blanco', () => {
    render(
      <TablaReporte
        titulo="Detalle"
        filas={[]}
        clave={(_, i) => i}
        columnas={[{ titulo: 'Concepto', celda: () => null }]}
      />,
    );

    expect(screen.getByText(/Sin datos en el período/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
