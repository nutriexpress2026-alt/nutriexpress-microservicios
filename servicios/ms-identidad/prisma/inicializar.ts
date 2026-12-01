/**
 * Arranque de la base de ms-identidad: si identidad_db está vacía crea las
 * tablas desde prisma/esquema.sql, y después carga los datos iniciales.
 * Se ejecuta en cada arranque del contenedor; las dos partes son idempotentes.
 */
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { main as sembrar, prismaSemilla } from './seed.js';

/**
 * Espera a que PostgreSQL responda (hasta un minuto). Cada intento usa una
 * conexión nueva: un `pg.Client` que falló no se puede volver a conectar. Con uno solo,
 * si fallaba el primer intento fallaban todos, aunque la base ya respondiera, y el
 * servicio se cerraba al minuto.
 */
async function esperarBase(intentos = 30): Promise<pg.Client> {
  for (let i = 1; ; i++) {
    const intento = new pg.Client({ connectionString: process.env.DATABASE_URL });
    try {
      await intento.connect();
      return intento;
    } catch (e) {
      await intento.end().catch(() => undefined);
      if (i >= intentos) throw e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

const cliente = await esperarBase();
const { rows } = await cliente.query(`select to_regclass('public.usuario') is not null as existe`);
if (!rows[0].existe) {
  const sql = readFileSync(fileURLToPath(new URL('./esquema.sql', import.meta.url)), 'utf8');
  await cliente.query(sql);
  console.log('ms-identidad: tablas creadas');
} else {
  // Base que ya existía: solo lo agregado después de la primera versión (idempotente).
  const sql = readFileSync(fileURLToPath(new URL('./esquema.sql', import.meta.url)), 'utf8');
  const marca = sql.indexOf('-- >>> Posteriores a la primera versión');
  if (marca >= 0) await cliente.query(sql.slice(marca));
}
await cliente.end();

await sembrar();
await prismaSemilla.$disconnect();
