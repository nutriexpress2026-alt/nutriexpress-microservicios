import { describe, it, expect } from 'vitest';
import { edadAl, formatearBsCorto, formatearFechaSinHora, formatearMedida } from '@/lib/formato';
import { formatearEje } from '@/components/reportes/Graficos';
import { plural } from '@/lib/series';

/** Las cifras de los reportes las lee gente del negocio: sin siglas ni decimales de sobra. */

describe('formatearMedida', () => {
  it('escribe las unidades con palabras', () => {
    expect(formatearMedida(10, 'u')).toBe('10 unidades');
    expect(formatearMedida(1, 'u')).toBe('1 unidad');
    expect(formatearMedida(4.07, 'u')).toBe('4,07 unidades');
  });

  it('deja los decimales que ayudan, sin convertir en cero lo muy chico', () => {
    // 67,05 − 66,1 = 0,95. Con un solo decimal, la pantalla decía 67,1 − 66,1 = 0,95.
    expect(formatearMedida(67.05, 'kg')).toBe('67,05 kg');
    expect(formatearMedida(8.881, 'L')).toBe('8,88 L');
    expect(formatearMedida(0.004, 'kg')).toBe('0,004 kg');
    expect(formatearMedida(0, 'kg')).toBe('0 kg');
  });
});

describe('las cifras grandes', () => {
  it('llevan siempre el punto de los miles', () => {
    expect(plural(1018, 'producto', 'productos')).toBe('1.018 productos');
    expect(plural(1, 'venta', 'ventas')).toBe('1 venta');
    // En los ejes, completas: abreviadas salían «24 k» y «6 K».
    expect(formatearEje(6000)).toBe('6.000');
    expect(formatearEje(24000)).toBe('24.000');
  });

  it('van sin centavos, menos las chicas', () => {
    // (Intl separa «Bs» y el número con un espacio duro: \s lo reconoce.)
    expect(formatearBsCorto(23388.4)).toMatch(/^Bs\s23\.388$/);
    expect(formatearBsCorto(5.44)).toMatch(/^Bs\s5,44$/);
  });
});

describe('fecha de nacimiento', () => {
  it('la edad sube recién el día del cumpleaños', () => {
    expect(edadAl('2000-03-15', '2026-03-14')).toBe(25);
    expect(edadAl('2000-03-15', '2026-03-15')).toBe(26);
    expect(edadAl('2000-12-31', '2026-01-01')).toBe(25);
  });

  it('muestra el día que se eligió, sin correrlo por la zona horaria', () => {
    // Leída como medianoche UTC, «2000-03-15» en Bolivia era el 14 de marzo.
    expect(formatearFechaSinHora('2000-03-15')).toBe('15 de marzo de 2000');
  });
});
