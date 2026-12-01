import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AvisoSinCosto, CifraGanancia, columnasGanancia } from '@/components/reportes/Ganancia';
import { TablaReporte } from '@/components/reportes/PiezasReporte';
import type { LineaProductoReporte } from '@/types';

/**
 * La ganancia en los reportes de ventas y de pedidos (RF-VEN-07, RF-PED-10):
 * el agua comprada a Bs 4 y vendida a Bs 7, tres unidades.
 */

const agua = {
  costo: 12,
  ganancia: 9,
  margen: 42.86,
  unidadesSinCosto: 0,
};

describe('CifraGanancia', () => {
  it('dice cuánto se ganó y cuánto queda de cada Bs 100, sin esconder lo que falta descontar', () => {
    render(<CifraGanancia ganancia={agua} />);

    expect(screen.getByText('Bs 9,00')).toBeInTheDocument();
    // (Intl separa «Bs» y el número con un espacio duro: \s lo reconoce.)
    expect(screen.getByText(/De cada Bs 100 quedan Bs\s43\. Falta descontar sueldos/)).toBeInTheDocument();
  });

  it('una pérdida se ve como pérdida, y se explica', () => {
    render(<CifraGanancia ganancia={{ costo: 25, ganancia: -4, margen: -19.05, unidadesSinCosto: 0 }} />);

    expect(screen.getByText('-Bs 4,00')).toHaveClass('text-peligro');
    expect(screen.getByText('Se vendió por menos de lo que costó')).toBeInTheDocument();
  });

  it('sin costo no inventa una ganancia', () => {
    render(<CifraGanancia ganancia={{ costo: null, ganancia: null, margen: null, unidadesSinCosto: 2 }} />);

    expect(screen.getByText('Sin datos')).toBeInTheDocument();
    expect(screen.getByText('Todavía no se sabe cuánto costó lo vendido')).toBeInTheDocument();
  });

  it('muestra cuánto cambió, con palabras y no solo con un color', () => {
    render(<CifraGanancia ganancia={agua} cambio={{ porcentaje: -12.5, etiqueta: 'octubre', mejorSi: 'sube' }} />);

    expect(screen.getByText(/12,5 % menos que en octubre/)).toHaveClass('text-peligro');
  });
});

describe('el cambio de una cifra', () => {
  it('si es chico se dice, pero sin pintarlo de bueno ni de malo', () => {
    render(<CifraGanancia ganancia={agua} cambio={{ porcentaje: -1, etiqueta: 'octubre', mejorSi: 'sube' }} />);
    expect(screen.getByText(/1 % menos que en octubre/)).toHaveClass('text-tinta-suave');
  });

  it('sin nada con qué comparar, no aparece', () => {
    render(<CifraGanancia ganancia={agua} cambio={{ porcentaje: null, etiqueta: 'octubre' }} />);
    expect(screen.queryByText(/que en octubre/)).not.toBeInTheDocument();
  });
});

describe('AvisoSinCosto', () => {
  it('dice cuántas unidades quedaron fuera de la ganancia', () => {
    render(<AvisoSinCosto unidades={2} />);
    expect(screen.getByText(/2 unidades vendidas no entran en la ganancia/)).toBeInTheDocument();
  });

  it('si todas tienen costo, no dice nada', () => {
    const { container } = render(<AvisoSinCosto unidades={0} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('columnasGanancia', () => {
  it('agrega lo que costó, la ganancia y lo que queda de cada Bs 100', () => {
    const fila: LineaProductoReporte = {
      idProducto: 1,
      nombre: 'Agua natural',
      unidades: 3,
      importe: 21,
      participacion: 100,
      ...agua,
    };
    render(
      <TablaReporte<LineaProductoReporte>
        titulo="Por producto"
        filas={[fila]}
        clave={(f) => f.idProducto}
        columnas={[{ titulo: 'Producto', celda: (f) => f.nombre }, ...columnasGanancia<LineaProductoReporte>()]}
      />,
    );

    expect(screen.getByRole('columnheader', { name: 'Ganancia' })).toBeInTheDocument();
    expect(screen.getByText('Bs 9,00')).toHaveClass('text-marca-300');
    expect(screen.getByRole('columnheader', { name: 'De cada Bs 100 quedan' })).toBeInTheDocument();
    expect(screen.getByText('Bs 42,86')).toBeInTheDocument();
  });
});
