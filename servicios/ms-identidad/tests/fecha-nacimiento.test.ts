import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../src/app.js';
import { hoyEnBolivia } from '../src/dtos/cliente.dto.js';
import { crearEmpleado, sufijo } from './ayudantes.js';

/**
 * Fecha de nacimiento del cliente: se pide al registrarse, se guarda en
 * `cliente.fecha_nacimiento` y la edad la calcula la base (vista `cliente_con_edad`).
 */
const cabecera = (token: string) => ({ Authorization: `Bearer ${token}` });

/** Años cumplidos, contados aparte de la base: los años, menos uno si aún no llegó el cumpleaños. */
function edadEsperada(nacimiento: string, hoy: string): number {
  const anios = Number(hoy.slice(0, 4)) - Number(nacimiento.slice(0, 4));
  return hoy.slice(5) < nacimiento.slice(5) ? anios - 1 : anios;
}

/** La fecha que está `dias` después de `fecha` («AAAA-MM-DD»). */
function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function registrar(fechaNacimiento?: string) {
  const usuario = `nac${sufijo()}`;
  return request(app)
    .post('/api/auth/registro')
    .send({
      nombre: 'Cliente',
      apellido: 'Nacimiento',
      email: `${usuario}@correo.bo`,
      nombreUsuario: usuario,
      contrasena: 'Cliente1234!',
      ...(fechaNacimiento === undefined ? {} : { fechaNacimiento }),
    });
}

let tokenVendedor: string;

beforeAll(async () => {
  tokenVendedor = (await crearEmpleado('Vendedor')).token;
});

/** Registra un cliente y devuelve su ficha, vista por el personal. */
async function fichaDeUnNuevo(fechaNacimiento: string) {
  const alta = await registrar(fechaNacimiento).expect(201);
  const id = alta.body.usuario.id as number;
  return (await request(app).get(`/api/clientes/${id}`).set(cabecera(tokenVendedor)).expect(200)).body;
}

describe('Registro con fecha de nacimiento', () => {
  it('la guarda y la ficha trae la edad que calcula la base', async () => {
    const ficha = await fichaDeUnNuevo('2000-03-15');
    expect(ficha.fechaNacimiento).toBe('2000-03-15');
    expect(ficha.edad).toBe(edadEsperada('2000-03-15', hoyEnBolivia()));
  });

  it('sin fecha de nacimiento no registra', async () => {
    const r = await registrar().expect(400);
    expect(r.body.error).toMatch(/fecha de nacimiento es obligatoria/);
  });

  it.each([
    ['una fecha futura', () => sumarDias(hoyEnBolivia(), 1), /no puede ser futura/],
    ['una fecha que no existe', () => '2001-02-30', /no existe/],
    ['un formato distinto de AAAA-MM-DD', () => '15/03/2000', /AAAA-MM-DD/],
    ['una fecha anterior a 1900', () => '1899-12-31', /desde 1900/],
  ])('rechaza %s', async (_caso, fecha, mensaje) => {
    const r = await registrar(fecha()).expect(400);
    expect(r.body.error).toMatch(mensaje);
  });
});

describe('Edad calculada por la base', () => {
  it('cumple años el día justo, con la fecha de Bolivia', async () => {
    const hoy = hoyEnBolivia();
    const anio = Number(hoy.slice(0, 4)) - 30;
    // Quien nació hace 30 años hoy ya los cumplió; quien nació un día después, todavía no.
    const cumpleHoy = `${anio}${hoy.slice(4)}`;
    const cumpleManana = sumarDias(cumpleHoy, 1);
    // El 29 de febrero no existe en todos los años: la prueba del día justo no aplica.
    if (hoy.endsWith('-02-29')) return;

    expect((await fichaDeUnNuevo(cumpleHoy)).edad).toBe(30);
    expect((await fichaDeUnNuevo(cumpleManana)).edad).toBe(29);
  });

  it('el personal la corrige y la edad cambia con ella', async () => {
    const ficha = await fichaDeUnNuevo('1990-06-01');
    const r = await request(app)
      .put(`/api/clientes/${ficha.id}`)
      .set(cabecera(tokenVendedor))
      .send({ fechaNacimiento: '1980-06-01' })
      .expect(200);
    expect(r.body).toMatchObject({ fechaNacimiento: '1980-06-01', edad: edadEsperada('1980-06-01', hoyEnBolivia()) });
  });

  it('sin fecha de nacimiento (clientes anteriores), la edad queda vacía', async () => {
    const ficha = await fichaDeUnNuevo('1990-06-01');
    const r = await request(app)
      .put(`/api/clientes/${ficha.id}`)
      .set(cabecera(tokenVendedor))
      .send({ fechaNacimiento: null })
      .expect(200);
    expect(r.body).toMatchObject({ fechaNacimiento: null, edad: null });
  });

  it('la lista de clientes también trae la edad', async () => {
    const ficha = await fichaDeUnNuevo('1975-01-20');
    const r = await request(app)
      .get(`/api/clientes?termino=${encodeURIComponent(ficha.email)}`)
      .set(cabecera(tokenVendedor))
      .expect(200);
    expect(r.body.datos[0]).toMatchObject({ id: ficha.id, edad: edadEsperada('1975-01-20', hoyEnBolivia()) });
  });
});
