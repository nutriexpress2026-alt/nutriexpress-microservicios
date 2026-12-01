import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ListaBarras, TarjetaGrafico, colorMetodoPago } from '@/components/reportes/Graficos';
import {
  CambiosDeCosto,
  CienCuadritos,
  GruposDeProductos,
  ListaDeCompras,
  PromesasDeEntrega,
  Torta,
} from '@/components/reportes/GraficosDecision';
import { LoMasImportante } from '@/components/reportes/LoMasImportante';

// Recharts mide su contenedor con ResizeObserver, que jsdom no trae.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
import { TablaDatos } from '@/components/reportes/PiezasReporte';
import { formatearBs } from '@/lib/formato';

/**
 * Las piezas del tablero de los reportes. Los gráficos de Recharts necesitan
 * un navegador de verdad para medirse; aquí se prueba lo que los rodea: que
 * cada gráfico tenga su respuesta, su explicación y su tabla, y que lo
 * importante esté escrito, no solo pintado.
 */

describe('LoMasImportante', () => {
  it('dice qué pasó, qué tan urgente es y qué se puede hacer', () => {
    render(
      <LoMasImportante
        hallazgos={[
          { tono: 'mal', titulo: 'Se acabó: Palta', detalle: 'No queda nada.', accion: 'Cómprela primero.' },
          { tono: 'dato', titulo: 'Se vende más los jueves', detalle: 'Bs 1.064 por día.', accion: null },
        ]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Lo más importante' })).toBeInTheDocument();
    expect(screen.getByText('Urgente')).toBeInTheDocument();
    expect(screen.getByText('Se acabó: Palta')).toBeInTheDocument();
    expect(screen.getByText(/Cómprela primero/)).toBeInTheDocument();
    // Lo que es solo información no trae una acción inventada.
    expect(screen.getAllByText('Qué puede hacer:')).toHaveLength(1);
  });

  it('sin conclusiones no dibuja nada', () => {
    const { container } = render(<LoMasImportante hallazgos={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('TarjetaGrafico', () => {
  it('responde arriba, explica cómo se lee y, con un botón, muestra la tabla', async () => {
    render(
      <TarjetaGrafico
        titulo="¿Quién vendió más?"
        respuesta="Ana vendió más"
        ayuda="Cada barra es una persona"
        tabla={
          <TablaDatos
            filas={[{ nombre: 'Ana', total: 30 }]}
            clave={(f) => f.nombre}
            columnas={[
              { titulo: 'Vendedor', celda: (f) => f.nombre },
              { titulo: 'Total', numerica: true, celda: (f) => formatearBs(f.total) },
            ]}
          />
        }
      >
        <p>el gráfico</p>
      </TarjetaGrafico>,
    );

    expect(screen.getByText('el gráfico')).toBeInTheDocument();
    expect(screen.getByText('Ana vendió más')).toBeInTheDocument();
    expect(screen.getByText('¿Cómo se lee?')).toBeInTheDocument();
    expect(screen.getByText('Cada barra es una persona')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Gráfico/ })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByRole('button', { name: /Tabla/ }));

    expect(screen.queryByText('el gráfico')).not.toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Bs 30,00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tabla/ })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Torta', () => {
  const partes = [
    { nombre: 'QR', valor: 75, color: colorMetodoPago('QR'), detalle: '3 ventas' },
    { nombre: 'Efectivo', valor: 25, color: colorMetodoPago('Efectivo'), detalle: '1 venta' },
  ];

  it('deja escritos el total, el monto y el porcentaje de cada parte', () => {
    render(
      <Torta
        partes={partes}
        formatear={formatearBs}
        centro={{ valor: 'Bs 100,00', texto: 'cobrado' }}
        etiqueta="Métodos de pago"
      />,
    );

    expect(screen.getByRole('figure', { name: 'Métodos de pago' })).toBeInTheDocument();
    expect(screen.getByText('cobrado')).toBeInTheDocument();
    expect(screen.getByText('Bs 75,00')).toBeInTheDocument();
    // (Intl separa «Bs» y «%» con un espacio duro: \s lo reconoce.)
    expect(screen.getByText(/75,0\s%\s·\s3 ventas/)).toBeInTheDocument();
    expect(screen.getByText(/25,0\s%\s·\s1 venta/)).toBeInTheDocument();
  });

  it('cada método conserva su color aunque cambie el orden', () => {
    expect(colorMetodoPago('QR')).not.toBe(colorMetodoPago('Efectivo'));
    expect(colorMetodoPago('QR')).toBe(colorMetodoPago('QR'));
  });
});

describe('ListaBarras', () => {
  it('escribe el nombre completo, la cifra y lo que no entró', () => {
    render(
      <ListaBarras
        etiqueta="Productos"
        filas={[
          { nombre: 'Ensalada de quinua con pollo y verduras', valor: 50, cifra: 'Bs 50', detalle: '2 unidades' },
        ]}
        pie="Los otros 3 suman Bs 12."
      />,
    );

    expect(screen.getByRole('list', { name: 'Productos' })).toBeInTheDocument();
    expect(screen.getByText('Ensalada de quinua con pollo y verduras')).toBeInTheDocument();
    expect(screen.getByText('Bs 50')).toBeInTheDocument();
    expect(screen.getByText('2 unidades')).toBeInTheDocument();
    expect(screen.getByText('Los otros 3 suman Bs 12.')).toBeInTheDocument();
  });
});

describe('CienCuadritos', () => {
  it('dibuja cien y escribe cuántos de cada 100 son, con los motivos', () => {
    render(
      <CienCuadritos
        etiqueta="Cómo terminan los pedidos"
        formatear={(n) => `${n} pedidos`}
        partes={[
          { nombre: 'llegan al cliente', valor: 92, color: 'green' },
          { nombre: 'están en curso', valor: 0, color: 'blue' },
          { nombre: 'se cancelan', valor: 8, color: 'orange', detalles: ['No se pagó a tiempo: 8'] },
        ]}
      />,
    );

    expect(screen.getByRole('img', { name: 'Cómo terminan los pedidos' }).children).toHaveLength(100);
    expect(screen.getByText('92 de cada 100')).toBeInTheDocument();
    expect(screen.getByText('8 de cada 100')).toBeInTheDocument();
    expect(screen.getByText('No se pagó a tiempo: 8')).toBeInTheDocument();
    // Lo que no hay no ocupa lugar.
    expect(screen.queryByText(/en curso/)).not.toBeInTheDocument();
  });
});

describe('PromesasDeEntrega', () => {
  it('marca con palabras la recomendada', () => {
    render(
      <PromesasDeEntrega
        tiempos={{
          entregas: 50,
          mitad: 38,
          nueveDeDiez: 49,
          tramos: [],
          promesas: [
            { minutos: 40, cumple: 60 },
            { minutos: 50, cumple: 92 },
          ],
          recomendada: 50,
        }}
      />,
    );

    const filas = screen.getAllByRole('listitem');
    expect(filas[0]).not.toHaveTextContent('Recomendado');
    expect(filas[1]).toHaveTextContent(/50 minutos.*Recomendado.*92 de cada 100/);
  });
});

describe('GruposDeProductos', () => {
  const producto = (n: number, grupo: 'cuidar' | 'precio') => ({
    idProducto: n,
    nombre: `Producto ${n}`,
    unidades: 73,
    ganancia: 100,
    gananciaPorUnidad: 27.85,
    grupo,
  });

  it('dice qué hacer con cada grupo y cuánto deja cada producto', () => {
    render(<GruposDeProductos productos={[producto(1, 'cuidar')]} />);

    expect(screen.getByRole('heading', { name: 'Cuidarlos' })).toBeInTheDocument();
    expect(screen.getByText('Que nunca falten. No les baje la calidad.')).toBeInTheDocument();
    expect(screen.getByText(/Se vendieron 73 · cada uno deja Bs\s27,85/)).toBeInTheDocument();
    // Los otros tres grupos también se explican, aunque estén vacíos.
    expect(screen.getAllByText('Ningún producto está en este grupo.')).toHaveLength(3);
  });

  it('si son muchos, los demás quedan a un clic', () => {
    render(<GruposDeProductos productos={Array.from({ length: 8 }, (_, i) => producto(i + 1, 'precio'))} />);
    expect(screen.getByText('Ver 3 más')).toBeInTheDocument();
  });
});

describe('CambiosDeCosto', () => {
  it('escribe el costo de antes y el de ahora; solo avisa con color de los cambios grandes', () => {
    render(
      <CambiosDeCosto
        etiqueta="Costos"
        cambios={[
          { nombre: 'Jugo', antes: 4, ahora: 5, cambio: 25 },
          { nombre: 'Sopa', antes: 10, ahora: 9.8, cambio: -2 },
        ]}
      />,
    );

    expect(screen.getByText('+25 %')).toHaveClass('text-peligro');
    expect(screen.getByText('−2 %')).toHaveClass('text-tinta');
    expect(screen.getByText(/Antes Bs\s4,00 · ahora Bs\s5,00/)).toBeInTheDocument();
  });
});

describe('ListaDeCompras', () => {
  const item = { tipo: 'Insumo' as const, unidad: 'kg', usoPorDia: 0.5, valor: null };

  it('dice con palabras qué tan urgente es y para cuánto alcanza', () => {
    render(
      <ListaDeCompras
        items={[
          { ...item, item: 'Palta', existencia: 0, dias: 0, estado: 'agotado' },
          { ...item, item: 'Pollo', existencia: 0.4, dias: 0.8, estado: 'urgente' },
          { ...item, item: 'Arroz', existencia: 2.5, dias: 5, estado: 'pronto' },
        ]}
      />,
    );

    const [palta, pollo, arroz] = screen.getAllByRole('listitem');
    expect(palta).toHaveTextContent(/Se acabó.*No queda nada/);
    expect(pollo).toHaveTextContent(/Comprar ya.*menos de 1 día/);
    expect(arroz).toHaveTextContent(/Esta semana.*5 días.*hay 2,5 kg.*por día se usa 0,5 kg/);
  });
});
