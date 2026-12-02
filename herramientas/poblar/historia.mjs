#!/usr/bin/env node
/**
 * Historia de NutriExpress (HU-28, HU-29, HU-30): unos seis meses de operación
 * de un local de comida saludable en Montero, para que los reportes tengan qué
 * mostrar: ventas de mostrador, pedidos a domicilio con su cobro y su reparto,
 * producción con merma, compras, lotes que vencen, devoluciones y ajustes.
 *
 * Cómo lo hace:
 * - **Todo pasa por la API del gateway**, como lo haría el personal desde las
 *   pantallas: cada servicio guarda lo suyo y las reservas, los cobros, las
 *   notas de inventario y las réplicas viajan como en la operación real
 *   (RNF-ARQ-02). Nada se escribe a mano en una base ajena.
 * - Los días se simulan en orden, con una **cola de eventos en hora
 *   simulada**: compras de la mañana, producción, mostrador, pedidos (cobro,
 *   cocina, reparto), mermas y el cierre. Lo que pasa a las 12:05 se hace antes
 *   que lo de las 12:06, así el stock de cada momento es el de verdad.
 * - Cada servicio sella sus registros con la hora real. Por eso cada llamada
 *   se anota en `trabajo/segmentos.csv` (hora real, hora simulada) y después
 *   `mover-fechas.sql` lleva a su hora simulada **solo lo creado durante la
 *   corrida**, en la base de cada servicio. Lo que ya existía no se toca.
 *
 * No se corre suelta: la corre `historia.sh`, que antes apaga ms-reportes
 * (para que no mande avisos por correo a clientes inventados) y después mueve
 * las fechas, vacía su cola de eventos y lo vuelve a encender. Ver LEEME.md.
 *
 * Se puede cortar y retomar: `trabajo/estado.json` guarda el último día
 * simulado y `trabajo/cuentas.json` (solo lo lee su dueño) las contraseñas de
 * las cuentas que creó. Con la misma semilla, cada día sale igual.
 */
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from './historia-datos.mjs';
import { INSUMOS as INSUMOS_POBLADA, PRODUCTOS as PRODUCTOS_POBLADA } from './datos.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const URL_API = (process.env.NX_URL ?? 'http://127.0.0.1:8080/api').replace(/\/$/, '');
const TRABAJO = process.env.NX_TRABAJO ?? join(AQUI, 'trabajo');
const SEMILLA = Number(process.env.NX_SEMILLA ?? 20260601);
const DESDE = process.env.NX_DESDE ?? '2026-06-01';

/* ------------------------------------------------------------------ */
/* Tiempo                                                              */
/* ------------------------------------------------------------------ */

const MIN = 60_000;
const DIA_MS = 86_400_000;
/** Bolivia está en UTC-4 todo el año; las bases guardan la hora UTC. */
const DESFASE = 4 * 3_600_000;
const INICIO = Date.now();
const diaDe = (ms) => new Date(ms - DESFASE).toISOString().slice(0, 10);
const HOY = diaDe(INICIO);
const HASTA = process.env.NX_HASTA ?? HOY;
/** Nada simulado queda después de esto: dos horas antes de empezar la corrida. */
const CORTE = INICIO - 2 * 3_600_000;

/** Un momento del día en Montero, como milisegundos UTC. */
const a = (dia, hhmm) => Date.parse(`${dia}T${hhmm}:00Z`) + DESFASE;
const sumarDias = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
const diaSemana = (dia) => new Date(`${dia}T12:00:00Z`).getUTCDay();
const horaDe = (ms) => {
  const d = new Date(ms - DESFASE);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
};
/** Como lo guarda PostgreSQL en una columna TIMESTAMP (UTC, sin zona). */
const sql = (ms) => new Date(ms).toISOString().slice(0, 23).replace('T', ' ');
const corta = (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const NOMBRE_DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const redondear = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/* ------------------------------------------------------------------ */
/* Azar con semilla: cada día sale igual en cada corrida               */
/* ------------------------------------------------------------------ */

function semilla(texto) {
  let h = 2166136261;
  for (const c of texto) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function generador(n) {
  let x = n >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) | 0;
    let t = Math.imul(x ^ (x >>> 15), 1 | x);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let azar = generador(SEMILLA);
function conGenerador(n, hacer) {
  const anterior = azar;
  azar = generador(n);
  try {
    return hacer();
  } finally {
    azar = anterior;
  }
}
const entre = (x, y) => x + azar() * (y - x);
const entero = (x, y) => Math.floor(entre(x, y + 1));
const prob = (p) => azar() < p;
const elegir = (lista) => lista[Math.floor(azar() * lista.length)];
function elegirPeso(lista, peso) {
  const pesos = lista.map(peso);
  const total = pesos.reduce((s, x) => s + Math.max(0, x), 0);
  if (!(total > 0)) return null;
  let r = azar() * total;
  for (let i = 0; i < lista.length; i++) {
    r -= Math.max(0, pesos[i]);
    if (r < 0) return lista[i];
  }
  return lista.at(-1);
}
const normal = () => Math.sqrt(-2 * Math.log(1 - azar())) * Math.cos(2 * Math.PI * azar());
const lognormal = (s) => Math.exp(normal() * s - (s * s) / 2);
function poisson(l) {
  if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * normal()));
  const limite = Math.exp(-l);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= azar();
  } while (p > limite);
  return k - 1;
}

/* ------------------------------------------------------------------ */
/* Archivos de trabajo                                                 */
/* ------------------------------------------------------------------ */

mkdirSync(TRABAJO, { recursive: true });
const ARCHIVO = {
  estado: join(TRABAJO, 'estado.json'),
  cuentas: join(TRABAJO, 'cuentas.json'),
  segmentos: join(TRABAJO, 'segmentos.csv'),
  ajustes: join(TRABAJO, 'ajustes.sql'),
  cobro: join(TRABAJO, 'cobro-original.json'),
  restaurarCobro: join(TRABAJO, 'restaurar-cobro.sql'),
};
const leer = (archivo, siNo) => (existsSync(archivo) ? JSON.parse(readFileSync(archivo, 'utf8')) : siNo);
function guardar(archivo, datos) {
  writeFileSync(archivo, JSON.stringify(datos, null, 1));
  try {
    chmodSync(archivo, 0o600);
  } catch {
    // En Windows no hay permisos de Unix; la carpeta está fuera de Git.
  }
}
const estado = leer(ARCHIVO.estado, {});
estado.productos ??= {};
estado.base ??= {};
estado.consumo ??= {};
estado.demanda ??= {};
estado.documentos ??= {};
estado.reposicion ??= null;
const cuentas = leer(ARCHIVO.cuentas, { personal: {}, clientes: {} });
const claveNueva = () => `Nx${randomBytes(9).toString('base64url')}a7!`;
const literal = (x) => (x === null || x === undefined ? 'NULL' : `'${String(x).replaceAll("'", "''")}'`);

/* ------------------------------------------------------------------ */
/* La API, con cada llamada anotada en su hora simulada                */
/* ------------------------------------------------------------------ */

let ultimoSim = 0;
let simEvento = 0;
let llamadas = 0;
/** La hora simulada de la llamada que está por salir (nunca retrocede). */
function marcar() {
  const sim = Math.max(ultimoSim + 1000, simEvento);
  ultimoSim = sim;
  appendFileSync(ARCHIVO.segmentos, `${sql(Date.now())},${sql(sim)}\n`);
  llamadas++;
  return sim;
}
const ahora = () => Math.max(ultimoSim, simEvento);

/** Lo que responde el gateway cuando un servicio está caído: ahí sí se reintenta. */
const CAIDO = 'Este servicio no responde';

async function sinSesion(ruta, cuerpo) {
  marcar();
  const r = await fetch(URL_API + ruta, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(60_000),
  });
  return { r, datos: await r.json().catch(() => null) };
}

async function entrar(cuenta) {
  const { r, datos } = await sinSesion('/auth/login', { nombreUsuario: cuenta.usuario, contrasena: cuenta.clave });
  if (!r.ok) throw new Error(`No se pudo entrar como ${cuenta.usuario}: ${datos?.error ?? r.status}`);
  cuenta.token = datos.token;
  cuenta.id = datos.usuario.id;
}

async function api(cuenta, metodo, ruta, cuerpo, { reintentos = 3 } = {}) {
  for (let intento = 0; ; intento++) {
    if (!cuenta.token) await entrar(cuenta);
    cuenta.ultima = marcar();
    const opciones = { method: metodo, headers: { Authorization: `Bearer ${cuenta.token}` }, signal: AbortSignal.timeout(90_000) };
    if (cuerpo !== undefined) {
      opciones.headers['Content-Type'] = 'application/json';
      opciones.body = JSON.stringify(cuerpo);
    }
    let r;
    let texto;
    try {
      r = await fetch(URL_API + ruta, opciones);
      texto = await r.text();
    } catch (e) {
      // Sin respuesta no se sabe si se hizo: solo una consulta se puede repetir.
      if (metodo === 'GET' && intento < reintentos) {
        await esperar(3000);
        continue;
      }
      throw new Error(`${metodo} ${ruta}: ${e.message}`);
    }
    let datos = null;
    try {
      datos = texto ? JSON.parse(texto) : null;
    } catch {
      datos = { error: texto.slice(0, 200) };
    }
    if (r.ok) return datos;
    const mensaje = `${datos?.error ?? datos?.mensaje ?? ''}${datos?.detalles ? ` ${JSON.stringify(datos.detalles)}` : ''}`;
    if (r.status === 401 && intento < reintentos) {
      cuenta.token = null;
      continue;
    }
    if (r.status === 503 && mensaje.startsWith(CAIDO) && intento < reintentos + 6) {
      await esperar(5000);
      continue;
    }
    const error = new Error(`${metodo} ${ruta} → ${r.status}: ${mensaje}`);
    error.status = r.status;
    throw error;
  }
}

function pedirClave(usuario) {
  if (process.env.NX_CLAVE) return Promise.resolve(process.env.NX_CLAVE);
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = (s) => {
    if (!s.includes('\n') && !s.startsWith('Contraseña')) return;
    rl.output.write(s);
  };
  return new Promise((ok) => rl.question(`Contraseña de ${usuario}: `, (c) => { rl.close(); console.log(); ok(c); }));
}

/* ------------------------------------------------------------------ */
/* Lo que hay en el sistema                                            */
/* ------------------------------------------------------------------ */

const admin = { usuario: process.env.NX_USUARIO ?? 'admin', clave: null, token: null };
const PRODUCTOS = [];
const PRODUCTO = new Map();
const INSUMOS = new Map();
const INSUMO_POR_NOMBRE = new Map();
const ALMACEN = {};
let NEGOCIO = { lat: -17.34202, lon: -63.255769 };
const omitidos = [];

const PREFIJO_LOTE = { verduleria: 'VE', avicola: 'AV', pescaderia: 'PE', lacteos: 'LA', distribuidora: 'DA' };
const PRIMER_DOCUMENTO = { verduleria: 1520, avicola: 873, pescaderia: 214, lacteos: 3310, distribuidora: 10458 };

async function cargarSistema() {
  const negocio = await api(admin, 'GET', '/negocio').catch(() => null);
  if (negocio?.ubicacion?.latitud) NEGOCIO = { lat: negocio.ubicacion.latitud, lon: negocio.ubicacion.longitud };

  const almacenes = await api(admin, 'GET', '/almacenes');
  for (const c of ['Seco', 'Refrigerado']) {
    ALMACEN[c] = (almacenes.find((x) => x.tipoConservacion === c && x.preferido) ?? almacenes.find((x) => x.tipoConservacion === c))?.id;
  }

  for (const i of await api(admin, 'GET', '/insumos')) {
    if (i.activo === false) continue;
    const p = INSUMOS_POBLADA.find((x) => x.nombre.toLowerCase() === i.nombre.toLowerCase());
    const insumo = {
      id: i.id,
      nombre: i.nombre,
      unidad: i.unidad?.abreviatura ?? 'kg',
      base: p?.costo ?? (Number(i.costoUnitario) > 0 ? Number(i.costoUnitario) : 10),
      minimo: Number(i.stockMinimo ?? 0),
      perecedero: Boolean(i.controlaVencimiento),
      vida: p?.vence ?? 7,
      proveedor:
        Object.entries(D.PROVEEDOR_DE).find(([n]) => n.toLowerCase() === i.nombre.toLowerCase())?.[1] ??
        (i.tipoConservacion === 'Refrigerado' ? 'verduleria' : 'distribuidora'),
      // Lo que se compra entra al almacén de su conservación (inventario rechaza otro).
      idAlmacen: ALMACEN[i.tipoConservacion],
      existencias: i.existencias ?? [],
      stock: Number(i.stockTotal ?? 0),
    };
    INSUMOS.set(i.id, insumo);
    INSUMO_POR_NOMBRE.set(i.nombre.toLowerCase(), insumo);
  }

  for (const p of await api(admin, 'GET', '/productos?incluirInactivos=true')) {
    if (!p.activo) continue;
    // Un precio de prueba (Bs 0,01 para probar la pasarela) no es un producto a la venta.
    if (Number(p.precio) < 1) {
      omitidos.push(`${p.nombre} (precio Bs ${p.precio})`);
      continue;
    }
    const versiones = await api(admin, 'GET', `/productos/${p.id}/recetas`);
    const r = versiones.find((v) => v.activa);
    if (r && !r.insumos.every((x) => x.insumoActivo !== false && INSUMOS.has(x.idIngrediente))) {
      omitidos.push(`${p.nombre} (su receta usa un insumo inactivo)`);
      continue;
    }
    const categoria = p.categoria?.nombre;
    const poblada = PRODUCTOS_POBLADA.find((x) => x.nombre.toLowerCase() === p.nombre.toLowerCase());
    const dem = D.DEMANDA[p.nombre] ?? D.DEMANDA_POR_CATEGORIA[categoria] ?? { franjas: [0.3, 0.4, 0.3], linea: 0.3, calor: 0 };
    const producto = {
      id: p.id,
      nombre: p.nombre,
      precio: Number(p.precio),
      grupo: D.GRUPO_DE_CATEGORIA[categoria] ?? 'comida',
      dem,
      receta: r
        ? {
            id: r.id,
            rendimiento: r.rendimiento,
            divisible: r.divisible !== false,
            minutos: r.tiempoPreparacionMinutos ?? 20,
            insumos: r.insumos.map((x) => ({ insumo: INSUMOS.get(x.idIngrediente), porUnidad: x.cantidadRequerida / r.rendimiento })),
          }
        : null,
      // Sin receta, se compra hecho (agua, yogur bebible).
      compra: r ? null : (poblada?.compra ?? redondear(Number(p.precio) * 0.5, 1)),
      vida: r ? (dem.vida ?? 2) : null,
      idAlmacen: ALMACEN[p.tipoConservacion] ?? ALMACEN.Refrigerado,
    };
    PRODUCTOS.push(producto);
    PRODUCTO.set(p.id, producto);
  }
}

/* ------------------------------------------------------------------ */
/* El stock que la simulación lleva en la cabeza                       */
/* ------------------------------------------------------------------ */

/**
 * Por producto, lo hecho por la simulación en tandas con su día (para saber
 * qué vence) y lo reservado por pedidos en curso. El stock que ya había antes
 * de la primera corrida (`estado.base`) queda aparte: no se vende ni se da de
 * baja, así no aparece «vendido» en junio algo que se produjo en noviembre.
 */
const lotesDe = new Map();
const reservado = new Map();
const existencia = (p) => (lotesDe.get(p.id) ?? []).reduce((s, l) => s + l.c, 0);
const disponible = (p) => existencia(p) - (reservado.get(p.id) ?? 0);
function sacar(p, cantidad) {
  const lotes = lotesDe.get(p.id) ?? [];
  let falta = cantidad;
  while (falta > 0 && lotes.length) {
    const x = Math.min(lotes[0].c, falta);
    lotes[0].c -= x;
    falta -= x;
    if (lotes[0].c <= 0) lotes.shift();
  }
  lotesDe.set(p.id, lotes);
}
function poner(p, cantidad, dia) {
  if (cantidad <= 0) return;
  const lotes = lotesDe.get(p.id) ?? [];
  if (lotes.at(-1)?.d === dia) lotes.at(-1).c += cantidad;
  else lotes.push({ c: cantidad, d: dia });
  lotesDe.set(p.id, lotes);
}
/** Lo que dice el sistema manda: si no coincide, se corrige la cuenta propia. */
function cuadrar(p, real, dia) {
  if (estado.base[p.id] === undefined) estado.base[p.id] = real;
  const propio = Math.max(0, real - estado.base[p.id]);
  const modelo = existencia(p);
  if (propio < modelo) sacar(p, modelo - propio);
  else if (propio > modelo) {
    const lotes = [...(lotesDe.get(p.id) ?? []), { c: propio - modelo, d: sumarDias(dia, -1) }];
    lotesDe.set(p.id, lotes.sort((x, y) => (x.d < y.d ? -1 : x.d > y.d ? 1 : 0)));
  }
}

/* ------------------------------------------------------------------ */
/* Personal y clientes                                                 */
/* ------------------------------------------------------------------ */

const personal = new Map();
let ROL_EMPLEADO = null;
const CARGO = {};
const REPARTIDORES = D.PERSONAL.filter((p) => p.cargo === 'Repartidor').map((p) => p.usuario);

async function contratar(def, cuando = a(def.ingreso, '08:30')) {
  const cuenta = { ...def, token: null, ultima: 0 };
  const guardada = cuentas.personal[def.usuario];
  if (guardada) {
    Object.assign(cuenta, guardada);
    personal.set(def.usuario, cuenta);
    return cuenta;
  }
  cuenta.clave = claveNueva();
  simEvento = Math.max(simEvento, cuando);
  let creado;
  try {
    creado = await api(admin, 'POST', '/usuarios', {
      nombre: def.nombre,
      apellido: def.apellido,
      email: `${def.usuario}@nutriexpress.bo`,
      nombreUsuario: def.usuario,
      contrasena: cuenta.clave,
      idRol: ROL_EMPLEADO,
      idCargo: CARGO[def.cargo],
      fechaIngreso: def.ingreso,
    });
  } catch (e) {
    if (e.status === 409) {
      throw new Error(`Ya existe la cuenta «${def.usuario}» pero trabajo/cuentas.json no tiene su contraseña: désela de baja o recupere el archivo`);
    }
    throw e;
  }
  cuenta.id = creado.id;
  cuentas.personal[def.usuario] = { id: creado.id, clave: cuenta.clave };
  guardar(ARCHIVO.cuentas, cuentas);
  personal.set(def.usuario, cuenta);
  resumen.personal++;
  return cuenta;
}

const turno = (usuario, dia) => {
  const t = D.turnoDe(usuario, dia, diaSemana(dia));
  return t ? [a(dia, t[0]), a(dia, t[1])] : null;
};
/** Quién de ese cargo está trabajando a esa hora (o el más cercano a su horario). */
function deTurno(cargo, t, dia) {
  const lista = [...personal.values()].filter((c) => c.cargo === cargo && c.id);
  const conTurno = lista.map((c) => ({ c, h: turno(c.usuario, dia) })).filter((x) => x.h);
  const ahoraSi = conTurno.filter((x) => x.h[0] <= t && t <= x.h[1]);
  if (ahoraSi.length) return elegir(ahoraSi).c;
  const distancia = (x) => Math.min(Math.abs(x.h[0] - t), Math.abs(x.h[1] - t));
  if (conTurno.length) return conTurno.sort((x, y) => distancia(x) - distancia(y))[0].c;
  return lista[0] ?? admin;
}

/** El domingo no viene el almacenero: lo que haya que registrar lo hace la cocina. */
const deInventario = (dia) => (turno('gonzalo.cuellar', dia) ? deTurno('Almacenero', ahora(), dia) : deTurno('Cocinero', ahora(), dia));

const clientes = [];
const sinTildes = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function direccion(etiqueta) {
  const km = 0.25 + Math.pow(azar(), 0.8) * 2.8;
  const angulo = azar() * 2 * Math.PI;
  const lat = NEGOCIO.lat + (km * Math.cos(angulo)) / 111.32;
  const lon = NEGOCIO.lon + (km * Math.sin(angulo)) / (111.32 * Math.cos((NEGOCIO.lat * Math.PI) / 180));
  return {
    etiqueta,
    calle: elegir(D.CALLES),
    numero: String(entero(12, 1890)),
    referencia: etiqueta === 'Casa' ? `B/ ${elegir(D.BARRIOS)}, ${elegir(D.REFERENCIAS_CASA)}` : elegir(D.REFERENCIAS_TRABAJO),
    latitud: Number(lat.toFixed(6)),
    longitud: Number(lon.toFixed(6)),
    km,
  };
}

/** Los clientes de todo el período, siempre los mismos: 34 antes de junio y más cada mes. */
function generarClientes() {
  conGenerador(semilla(`${SEMILLA}:clientes`), () => {
    const usados = new Set();
    const cupos = [
      ['2026-04-06', '2026-05-31', 34], ['2026-06-01', '2026-06-30', 9], ['2026-07-01', '2026-07-31', 10],
      ['2026-08-01', '2026-08-31', 13], ['2026-09-01', '2026-09-30', 17], ['2026-10-01', '2026-10-31', 21],
      ['2026-11-01', '2026-11-30', 24],
    ];
    for (const [ini, fin, n] of cupos) {
      const dias = Math.round((Date.parse(fin) - Date.parse(ini)) / DIA_MS);
      for (let k = 0; k < n; k++) {
        const mujer = prob(0.56);
        const nombre = elegir(mujer ? D.NOMBRES_MUJER : D.NOMBRES_HOMBRE);
        const ap1 = elegir(D.APELLIDOS);
        let ap2 = elegir(D.APELLIDOS);
        while (ap2 === ap1) ap2 = elegir(D.APELLIDOS);
        const base = sinTildes(`${nombre.split(' ')[0]}.${ap1}`).replace(/[^a-z0-9.]/g, '');
        let llave = base;
        for (let n2 = 2; usados.has(llave); n2++) llave = `${base}${n2}`;
        usados.add(llave);
        const dia = sumarDias(ini, Math.floor(azar() * (dias + 1)));
        const tipo = prob(0.15) ? 'frecuente' : prob(0.41) ? 'regular' : 'ocasional';
        const direcciones = [direccion('Casa')];
        if (prob(0.35)) direcciones.push(direccion('Trabajo'));
        const c = {
          llave,
          usuario: llave,
          email: `${llave}@example.com`,
          nombre,
          apellido: `${ap1} ${ap2}`,
          dia,
          alta: a(dia, '09:00') + entero(0, 600) * MIN + entero(0, 59) * 1000,
          tipo,
          peso: { frecuente: 3.2, regular: 1.0, ocasional: 0.35 }[tipo],
          baja:
            tipo === 'ocasional' && prob(0.4) ? sumarDias(dia, entero(30, 90))
            : tipo === 'regular' && prob(0.15) ? sumarDias(dia, entero(60, 150))
            : null,
          metodo: elegirPeso(['QR', 'Efectivo', 'Tarjeta'], (m) => ({ QR: 0.5, Efectivo: 0.32, Tarjeta: 0.18 })[m]),
          preferencia: prob(0.35) ? elegir(D.PREFERENCIAS) : null,
          restriccion: prob(0.15) ? elegir(D.RESTRICCIONES) : null,
          direcciones,
          token: null,
          ultima: 0,
        };
        if (c.dia > HASTA) continue;
        Object.assign(c, cuentas.clientes[llave] ?? {});
        clientes.push(c);
      }
    }
  });
  clientes.sort((x, y) => x.alta - y.alta);
  // Los platos de siempre de cada uno.
  for (const c of clientes) {
    c.favoritos = conGenerador(semilla(`${SEMILLA}:${c.llave}`), () => {
      const fav = new Set();
      for (let k = 0; k < 12 && fav.size < 4; k++) {
        const p = elegirPeso(PRODUCTOS, (x) => x.dem.linea);
        if (p) fav.add(p.id);
      }
      return [...fav];
    });
  }
}

/**
 * Fecha de nacimiento del cliente (el registro la exige): de 1960 a 2006, con su
 * propia semilla para que no cambie el resto de la historia.
 */
function fechaNacimientoDe(c) {
  const dos = (n) => String(n).padStart(2, '0');
  return conGenerador(semilla(`${SEMILLA}:${c.llave}:nacimiento`), () =>
    `${entero(1960, 2006)}-${dos(entero(1, 12))}-${dos(entero(1, 28))}`);
}

async function registrarCliente(c) {
  if (c.id) return;
  simEvento = Math.max(simEvento, c.alta);
  c.clave = claveNueva();
  for (let intento = 0; ; intento++) {
    const { r, datos } = await sinSesion('/auth/registro', {
      nombre: c.nombre,
      apellido: c.apellido,
      email: c.email,
      nombreUsuario: c.usuario,
      contrasena: c.clave,
      fechaNacimiento: fechaNacimientoDe(c),
      ...(c.preferencia ? { preferenciaAlimentaria: c.preferencia } : {}),
      ...(c.restriccion ? { restriccionDietetica: c.restriccion } : {}),
    });
    if (r.ok) {
      c.token = datos.token;
      c.id = datos.usuario.id;
      break;
    }
    // Alguien ya usa ese nombre de usuario o ese correo: se le agrega un número.
    if (r.status === 409 && intento < 3) {
      c.usuario = `${c.llave}${entero(10, 99)}`;
      c.email = `${c.usuario}@example.com`;
      continue;
    }
    throw new Error(`No se pudo registrar a ${c.usuario}: ${datos?.error ?? r.status}`);
  }
  c.ubicaciones = [];
  for (const [k, d] of c.direcciones.entries()) {
    const u = await api(c, 'POST', '/ubicaciones', {
      etiqueta: d.etiqueta, calle: d.calle, numero: d.numero, referencia: d.referencia,
      latitud: d.latitud, longitud: d.longitud, principal: k === 0,
    });
    c.ubicaciones.push(u.id);
  }
  cuentas.clientes[c.llave] = { id: c.id, usuario: c.usuario, email: c.email, clave: c.clave, ubicaciones: c.ubicaciones };
  guardar(ARCHIVO.cuentas, cuentas);
  resumen.clientes++;
}

/** A quién le toca pedir: los frecuentes más, los nuevos con entusiasmo, los que se fueron ya no. */
function elegirCliente(dia) {
  const inicio = a(dia, '00:00');
  const activos = clientes.filter((c) => c.id && c.alta < inicio && (!c.baja || c.baja > dia));
  return elegirPeso(activos, (c) => c.peso * (inicio - c.alta < 14 * DIA_MS ? 1.6 : 1) * (c.pedidosHoy ? 0.15 : 1));
}

/* ------------------------------------------------------------------ */
/* Clima y demanda                                                     */
/* ------------------------------------------------------------------ */

const clima = new Map();
function generarClima() {
  conGenerador(semilla(`${SEMILLA}:clima`), () => {
    let frio = 0;
    for (let dia = sumarDias('2026-06-01', -10); dia <= sumarDias(HASTA, 1); dia = sumarDias(dia, 1)) {
      const c = D.CLIMA[Number(dia.slice(5, 7))] ?? D.CLIMA[11];
      if (frio === 0 && prob(c.surazo)) frio = entero(2, 4);
      let temp = c.media + 2.2 * normal();
      const surazo = frio > 0;
      if (surazo) {
        temp -= entre(7, 11);
        frio--;
      }
      clima.set(dia, { temp: redondear(temp, 1), lluvia: prob(c.lluvia + (surazo ? 0.3 : 0)), surazo });
    }
  });
}

const progreso = (dia) =>
  Math.min(1, Math.max(0, (Date.parse(dia) - Date.parse('2026-06-01')) / (Date.parse('2026-11-30') - Date.parse('2026-06-01'))));
/** Los precios suben medio punto por mes; los de `datos.mjs` son los de fin de noviembre. */
const inflacion = (dia) => 1 + 0.005 * ((Date.parse(dia) - Date.parse('2026-06-01')) / (30.4 * DIA_MS) - 5.9);

/** Cuánta gente se espera hoy: crecimiento, día de la semana, quincena, feriado y clima. */
function factores(dia) {
  const ds = diaSemana(dia);
  const dd = Number(dia.slice(8, 10));
  const p = progreso(dia);
  const cl = clima.get(dia) ?? { temp: 25, lluvia: false, surazo: false };
  const pago = dd <= 5 ? 1.1 : dd === 15 || dd === 16 ? 1.05 : dd >= 26 ? 0.94 : 1;
  const feriado = D.FERIADOS[dia] ?? { mostrador: 1, pedidos: 1 };
  const frio = cl.temp < 17 ? [0.85, 1.12] : [1, 1];
  const lluvia = cl.lluvia ? [0.8, 1.18] : [1, 1];
  // El mostrador crece despacio (curva suave); el domicilio, más rápido y con
  // un empujón desde la promoción de septiembre.
  const mostrador = 15.5 * (1 + 0.45 * (3 * p * p - 2 * p * p * p)) * D.DIA_SEMANA_MOSTRADOR[ds] * pago * feriado.mostrador * frio[0] * lluvia[0];
  const pedidos = 4.3 * (1 + 1.3 * p ** 1.15 + (dia >= '2026-09-15' ? 0.15 : 0)) * D.DIA_SEMANA_PEDIDOS[ds] * pago * feriado.pedidos * frio[1] * lluvia[1];
  return { mostrador, pedidos, clima: cl, feriado: D.FERIADOS[dia]?.nombre ?? null };
}

function horaAlAzar(dia, horas, ultimaHora, minutosUltima = 60) {
  const h = Number(elegirPeso(Object.keys(horas), (k) => horas[k]));
  const minutos = h === ultimaHora ? minutosUltima : 60;
  return a(dia, `${String(h).padStart(2, '0')}:00`) + Math.floor(azar() * minutos) * MIN + entero(0, 59) * 1000;
}

const TRANSICION = {
  comida: { bebida: 0.62, postre: 0.16, comida: 0.22 },
  bebida: { comida: 0.45, postre: 0.22, bebida: 0.33 },
  postre: { bebida: 0.55, comida: 0.32, postre: 0.13 },
};

/** Lo que alguien pide: un plato, quizá una bebida y un postre, según la hora y el calor. */
function armarLineas(t, canal, cliente, cl) {
  const h = horaDe(t);
  const franja = h < 10.5 ? 0 : h < 15 ? 1 : 2;
  const peso = (p) => {
    const d = p.dem;
    const media = (d.franjas[0] + d.franjas[1] + d.franjas[2]) / 3 || 1;
    const base = canal === 'mostrador' ? d.franjas[franja] : d.linea * (0.55 + (0.45 * d.franjas[franja]) / media);
    return base * Math.max(0.35, 1 + (d.calor ?? 0) * (cl.temp - 25));
  };
  const n = canal === 'mostrador'
    ? elegirPeso([1, 2, 3, 4], (k) => [0.55, 0.32, 0.11, 0.02][k - 1])
    : elegirPeso([1, 2, 3, 4, 5], (k) => [0.22, 0.38, 0.24, 0.12, 0.04][k - 1]);
  const lineas = new Map();
  let grupo = null;
  for (let k = 0; k < n; k++) {
    let candidatos = PRODUCTOS;
    if (grupo) {
      const siguiente = elegirPeso(Object.keys(TRANSICION[grupo]), (g) => TRANSICION[grupo][g]);
      const delGrupo = PRODUCTOS.filter((p) => p.grupo === siguiente);
      if (delGrupo.length) candidatos = delGrupo;
    }
    let p = null;
    if (cliente?.favoritos?.length && prob(0.6)) {
      const fav = cliente.favoritos.map((id) => PRODUCTO.get(id)).filter((x) => x && candidatos.includes(x));
      p = fav.length ? elegirPeso(fav, peso) : null;
    }
    p ??= elegirPeso(candidatos, peso);
    if (!p) continue;
    grupo = p.grupo;
    const cantidad = canal === 'mostrador'
      ? elegirPeso([1, 2, 3], (q) => [0.86, 0.12, 0.02][q - 1])
      : elegirPeso([1, 2, 3], (q) => [0.72, 0.23, 0.05][q - 1]);
    lineas.set(p.id, (lineas.get(p.id) ?? 0) + cantidad);
  }
  return [...lineas].map(([id, cantidad]) => ({ p: PRODUCTO.get(id), cantidad }));
}

/** Lo que de verdad se puede vender: si falta, menos cantidad, otro parecido o nada. */
function ajustar(lineas) {
  const usados = new Map();
  const libre = (x) => disponible(x) - (usados.get(x.id) ?? 0);
  const salida = [];
  for (const l of lineas) {
    let { p, cantidad } = l;
    if (libre(p) < cantidad) {
      if (libre(p) > 0) cantidad = libre(p);
      else if (prob(0.55)) {
        const otro = elegirPeso(
          PRODUCTOS.filter((x) => x.grupo === p.grupo && x.id !== p.id && libre(x) >= 1),
          (x) => x.dem.linea + x.dem.franjas[1],
        );
        if (!otro) continue;
        p = otro;
        cantidad = Math.min(cantidad, libre(otro));
      } else continue;
    }
    usados.set(p.id, (usados.get(p.id) ?? 0) + cantidad);
    const previa = salida.find((s) => s.p.id === p.id);
    if (previa) previa.cantidad += cantidad;
    else salida.push({ p, cantidad });
  }
  return salida;
}

function armarVenta(t, dia, cl) {
  const h = horaDe(t);
  const metodo = prob(0.4 + 0.18 * progreso(dia)) ? 'QR' : 'Efectivo';
  return {
    t,
    lineas: armarLineas(t, 'mostrador', null, cl),
    tipo: prob(h >= 10.5 && h < 15 ? 0.6 : 0.38) ? 'Mesa' : 'Llevar',
    metodo,
    cliente: prob(0.08) ? elegirCliente(dia) : null,
    anula: prob(0.012),
    qrFalla: metodo === 'QR' && prob(0.008),
  };
}

function armarPedido(c, t, dia, cl) {
  const h = horaDe(t);
  const ds = diaSemana(dia);
  const idx = c.direcciones.length > 1 && ds >= 1 && ds <= 5 && h >= 11 && h <= 15 && prob(0.55) ? 1 : 0;
  let metodo = prob(0.8) ? c.metodo : elegir(['QR', 'Efectivo', 'Tarjeta']);
  // El efectivo contra entrega va dejando lugar al QR.
  if (metodo === 'Efectivo' && prob(0.1 + 0.3 * progreso(dia))) metodo = 'QR';
  return {
    t,
    cliente: c,
    lineas: armarLineas(t, 'linea', c, cl),
    metodo,
    idx,
    km: c.direcciones[idx].km,
    abandona: metodo !== 'Efectivo' && prob(0.025),
    cancela: prob(0.03),
    noEntregado: prob(0.01),
  };
}

/* ------------------------------------------------------------------ */
/* La cola de eventos del día                                          */
/* ------------------------------------------------------------------ */

let cola = [];
let secuencia = 0;
const errores = [];
const repetidos = new Map();
/**
 * Un error suelto se anota y la historia sigue; el mismo error tres veces es un
 * problema de la historia, no del día: se detiene antes de arruinar semanas.
 */
function anotarError(dia, error, t = ahora()) {
  const texto = `${dia} ${new Date(t - DESFASE).toISOString().slice(11, 16)} ${error.message}`;
  errores.push(texto);
  console.error(`  ! ${texto}`);
  const clave = error.message.replace(/\d+/g, '#');
  repetidos.set(clave, (repetidos.get(clave) ?? 0) + 1);
  if (repetidos.get(clave) >= 3 || errores.length > 60) {
    throw new Error(`Se repite un error, la historia se detiene: ${error.message}`, { cause: error });
  }
}
/** Lo que cae después del corte no pasa, salvo lo que termina algo ya empezado. */
function programar(t, accion, { obligatorio = false } = {}) {
  if (!obligatorio && t > CORTE) return;
  cola.push({ t, n: secuencia++, accion });
}
async function correrCola(dia) {
  while (cola.length) {
    let k = 0;
    for (let i = 1; i < cola.length; i++) {
      if (cola[i].t < cola[k].t || (cola[i].t === cola[k].t && cola[i].n < cola[k].n)) k = i;
    }
    const [e] = cola.splice(k, 1);
    simEvento = e.t;
    try {
      await e.accion();
    } catch (error) {
      anotarError(dia, error, e.t);
    }
  }
}

const resumen = {
  personal: 0, clientes: 0, ventas: 0, anuladas: 0, pedidos: 0, entregados: 0, canceladosCliente: 0,
  sinPago: 0, noEntregados: 0, ordenes: 0, compras: 0, mermas: 0, devoluciones: 0, reposiciones: 0,
  ajustes: 0, perdidas: 0, rechazadas: 0, sinInsumos: 0,
};
let delDia = {};

/* ------------------------------------------------------------------ */
/* Inventario: sincronizar, comprar, mermas                            */
/* ------------------------------------------------------------------ */

async function sincronizar(dia) {
  for (const i of await api(admin, 'GET', '/insumos')) {
    const x = INSUMOS.get(i.id);
    if (x) {
      x.stock = Number(i.stockTotal ?? 0);
      x.existencias = i.existencias ?? [];
    }
  }
  await resincronizarProductos(dia);
  for (const p of PRODUCTOS) reservado.set(p.id, 0);
}

async function resincronizarProductos(dia) {
  for (const p of await api(admin, 'GET', '/productos?incluirInactivos=true')) {
    const x = PRODUCTO.get(p.id);
    if (x) cuadrar(x, Number(p.stockTotal ?? 0), dia);
  }
}

function redondearCompra(i, x) {
  if (i.unidad === 'u') {
    const paso = /huevo/i.test(i.nombre) ? 30 : /tortilla/i.test(i.nombre) ? 10 : 1;
    return Math.ceil(x / paso) * paso;
  }
  const paso = i.minimo <= 0.2 || x < 0.6 ? 0.1 : 0.5;
  return redondear(Math.ceil(x / paso - 1e-9) * paso);
}

/** El precio del día: inflación, temporada y lo que pidió el proveedor esa mañana. */
function costoDe(i, dia) {
  const t = D.TEMPORADA[i.nombre];
  const mes = Number(dia.slice(5, 7));
  const estacion = t ? 1 + t.amplitud * Math.cos((2 * Math.PI * (mes - t.pico)) / 12) : 1;
  const c = i.base * inflacion(dia) * estacion * lognormal(0.035);
  return c >= 20 ? Math.round(c * 2) / 2 : Math.round(c * 10) / 10;
}

/** Los lotes que vencieron se dan de baja a primera hora (FEFO: salen justo esos). */
async function mermaDeLotes(dia) {
  const quien = deInventario(dia);
  const lotes = await api(quien, 'GET', '/stock/vencimientos');
  const porInsumo = new Map();
  for (const l of lotes) {
    if (!(l.stock > 0) || l.fechaVencimiento.slice(0, 10) >= dia) continue;
    const i = INSUMO_POR_NOMBRE.get(l.insumo.toLowerCase());
    if (!i) continue;
    const k = `${i.id}@${l.idAlmacen}`;
    const x = porInsumo.get(k) ?? { i, idAlmacen: l.idAlmacen, cantidad: 0, codigos: [] };
    x.cantidad = redondear(x.cantidad + l.stock);
    x.codigos.push(l.codigo);
    porInsumo.set(k, x);
  }
  const lineas = [...porInsumo.values()];
  if (!lineas.length) return;
  await api(quien, 'POST', '/egresos', {
    motivo: 'Merma',
    observacion: `Lotes vencidos: ${lineas.map((x) => `${x.i.nombre} (${x.codigos.filter(Boolean).join(', ')})`).join('; ')}`.slice(0, 200),
    insumos: lineas.map((x) => ({ idIngrediente: x.i.id, idAlmacen: x.idAlmacen, cantidad: x.cantidad })),
  });
  for (const x of lineas) x.i.stock = redondear(x.i.stock - x.cantidad);
  resumen.mermas++;
}

/** Lo que sale (merma, ajuste) sale de donde está el insumo, que no siempre es donde se compra. */
function almacenCon(i, cantidad) {
  const lista = [...(i.existencias ?? [])].sort((x, y) => y.stock - x.stock);
  return (lista.find((e) => e.stock >= cantidad) ?? lista[0])?.idAlmacen ?? i.idAlmacen;
}

const codigoLote = (prov, dia, n) => `${PREFIJO_LOTE[prov] ?? 'LO'}${dia.slice(2).replaceAll('-', '')}-${n}`;

/**
 * Compras de la mañana (lunes a sábado): lo perecedero para hoy y mañana (el
 * sábado, hasta el lunes); lo seco los lunes y jueves, o antes si se acaba.
 * Una nota por proveedor.
 */
async function comprar(dia, necesidad) {
  const quien = deTurno('Almacenero', ahora(), dia);
  const ds = diaSemana(dia);
  const manana = ds === 6 ? 1.8 : 1;
  const tocaSeco = ds === 1 || ds === 4;
  let lote = 0;

  // Lo que el proveedor repone de una devolución de días anteriores.
  const rep = estado.reposicion;
  if (rep && rep.dia < dia && !rep.idNotaEgreso) estado.reposicion = null;
  else if (rep && rep.dia < dia) try {
    const i = INSUMOS.get(rep.idIngrediente);
    const linea = { idIngrediente: rep.idIngrediente, idAlmacen: rep.idAlmacen, cantidad: rep.cantidad, costoUnitario: rep.costoUnitario };
    if (i?.perecedero) {
      linea.codigoLote = codigoLote(rep.proveedor, dia, 'R1');
      linea.fechaVencimiento = sumarDias(dia, i.vida);
    }
    await api(quien, 'POST', '/ingresos', {
      motivo: 'Reposicion',
      idNotaEgreso: rep.idNotaEgreso,
      proveedor: D.PROVEEDORES[rep.proveedor].nombre,
      insumos: [linea],
    });
    if (i) i.stock = redondear(i.stock + rep.cantidad);
    estado.reposicion = null;
    resumen.reposiciones++;
  } catch (e) {
    estado.reposicion = null;
    anotarError(dia, e);
  }

  const notas = new Map();
  const nota = (prov) => {
    if (!notas.has(prov)) notas.set(prov, { insumos: [], productos: [] });
    return notas.get(prov);
  };
  for (const i of INSUMOS.values()) {
    const hoy = necesidad.get(i.id) ?? 0;
    const promedio = estado.consumo[i.id] ?? hoy;
    if (hoy === 0 && promedio === 0) continue;
    let objetivo;
    if (i.perecedero) objetivo = hoy + promedio * manana * 1.1 + i.minimo * 0.6;
    else {
      if (!tocaSeco && i.stock >= hoy + promedio * 2 + i.minimo) continue;
      objetivo = hoy + promedio * 5 + i.minimo * 1.3;
    }
    const falta = objetivo - i.stock;
    if (falta <= Math.max(objetivo * 0.05, 0.001)) continue;
    const linea = { idIngrediente: i.id, idAlmacen: i.idAlmacen, cantidad: redondearCompra(i, falta), costoUnitario: costoDe(i, dia) };
    if (i.perecedero) {
      linea.codigoLote = codigoLote(i.proveedor, dia, String(++lote).padStart(2, '0'));
      linea.fechaVencimiento = sumarDias(dia, i.vida);
    }
    nota(i.proveedor).insumos.push(linea);
  }
  // Lo que se revende hecho (aguas, yogur bebible).
  for (const p of PRODUCTOS.filter((x) => x.compra)) {
    const ritmo = Math.max(1, estado.demanda[p.id] ?? 1);
    const hay = disponible(p);
    if (hay >= ritmo * 2.5 && !(tocaSeco && hay < ritmo * 5)) continue;
    const cantidad = Math.ceil((ritmo * 7 - hay) / 6) * 6;
    if (cantidad <= 0) continue;
    nota('distribuidora').productos.push({
      idProducto: p.id, idAlmacen: p.idAlmacen, cantidad,
      costoUnitario: redondear(p.compra * inflacion(dia) * lognormal(0.02), 2),
    });
  }

  for (const [prov, n] of notas) {
    const datos = D.PROVEEDORES[prov];
    estado.documentos[prov] = (estado.documentos[prov] ?? PRIMER_DOCUMENTO[prov]) + 1;
    let creada;
    try {
      creada = await api(quien, 'POST', '/ingresos', {
      motivo: 'Compra',
      proveedor: datos.nombre,
      numeroDocumento: `${datos.prefijo}-${String(estado.documentos[prov]).padStart(6, '0')}`,
      insumos: n.insumos,
      productos: n.productos,
      });
    } catch (e) {
      anotarError(dia, e);
      continue;
    }
    for (const l of n.insumos) {
      const i = INSUMOS.get(l.idIngrediente);
      i.stock = redondear(i.stock + l.cantidad);
    }
    for (const l of n.productos) poner(PRODUCTO.get(l.idProducto), l.cantidad, dia);
    resumen.compras++;
    if ((prov === 'verduleria' || prov === 'avicola') && !estado.reposicion && prob(0.035)) {
      planearDevolucion(dia, creada.nota?.id ?? creada.id, n.insumos, prov);
    }
  }
}

/** Algo llegó mal: se devuelve parte al proveedor, que lo repone en la próxima compra. */
function planearDevolucion(dia, idNota, lineas, prov) {
  const opciones = D.DEVOLUCIONES.map((d) => ({ d, l: lineas.find((x) => INSUMOS.get(x.idIngrediente).nombre === d.insumo) })).filter((x) => x.l);
  if (!opciones.length) return;
  const { d, l } = elegir(opciones);
  const cantidad = Math.max(0.1, redondear(l.cantidad * entre(0.15, 0.35), 1));
  programar(a(dia, '06:45'), async () => {
    const quien = deTurno('Almacenero', ahora(), dia);
    const egreso = await api(quien, 'POST', '/egresos', {
      motivo: 'Devolucion',
      idNotaIngreso: idNota,
      observacion: d.observacion,
      insumos: [{ idIngrediente: l.idIngrediente, idAlmacen: l.idAlmacen, cantidad }],
    });
    const i = INSUMOS.get(l.idIngrediente);
    i.stock = redondear(i.stock - cantidad);
    estado.reposicion = { dia, idNotaEgreso: egreso.nota?.id ?? egreso.id, idIngrediente: l.idIngrediente, idAlmacen: l.idAlmacen, cantidad, costoUnitario: l.costoUnitario, proveedor: prov };
    resumen.devoluciones++;
  });
}

async function accidente(dia) {
  const opciones = D.ACCIDENTES
    .map((x) => ({ ...x, i: INSUMO_POR_NOMBRE.get(x.insumo.toLowerCase()) }))
    .filter((x) => x.i && x.i.stock > x.cantidad[1] * 1.5);
  if (!opciones.length) return;
  const x = elegir(opciones);
  const cantidad = x.i.unidad === 'u' ? entero(x.cantidad[0], x.cantidad[1]) : redondear(entre(x.cantidad[0], x.cantidad[1]), 1);
  await api(deTurno('Cocinero', ahora(), dia), 'POST', '/egresos', {
    motivo: 'Merma',
    observacion: x.observacion,
    insumos: [{ idIngrediente: x.i.id, idAlmacen: almacenCon(x.i, cantidad), cantidad }],
  });
  x.i.stock = redondear(x.i.stock - cantidad);
  resumen.mermas++;
}

function esUltimoDiaHabil(dia) {
  if (diaSemana(dia) === 0) return false;
  let siguiente = sumarDias(dia, 1);
  while (diaSemana(siguiente) === 0) siguiente = sumarDias(siguiente, 1);
  return siguiente.slice(5, 7) !== dia.slice(5, 7);
}

/** El conteo físico de fin de mes: siempre falta un poco de algo y sobra de otra cosa. */
async function conteoDelMes(dia) {
  const quien = deTurno('Almacenero', ahora(), dia);
  const mes = MESES[Number(dia.slice(5, 7)) - 1];
  const secos = [...INSUMOS.values()].filter((i) => !i.perecedero && i.stock > 1);
  const faltan = [];
  for (let k = 0; k < 3 && secos.length; k++) faltan.push(secos.splice(Math.floor(azar() * secos.length), 1)[0]);
  const lineas = faltan.map((i) => ({
    i,
    cantidad: i.unidad === 'u' ? Math.max(1, Math.round(i.stock * entre(0.01, 0.03))) : Math.max(0.01, redondear(i.stock * entre(0.004, 0.018), 2)),
  }));
  if (lineas.length) {
    await api(quien, 'POST', '/egresos', {
      motivo: 'Ajuste',
      observacion: `Conteo físico de ${mes}: faltante contra el sistema`,
      insumos: lineas.map((x) => ({ idIngrediente: x.i.id, idAlmacen: almacenCon(x.i, x.cantidad), cantidad: x.cantidad })),
    });
    for (const x of lineas) x.i.stock = redondear(x.i.stock - x.cantidad);
    resumen.ajustes++;
  }
  const sobra = secos.length ? elegir(secos) : null;
  if (sobra) {
    const cantidad = sobra.unidad === 'u' ? entero(1, 4) : redondear(entre(0.05, 0.3), 2);
    await api(quien, 'POST', '/ingresos', {
      motivo: 'Ajuste',
      numeroDocumento: `Conteo ${dia.slice(5, 7)}/${dia.slice(0, 4)}`,
      insumos: [{ idIngrediente: sobra.id, idAlmacen: sobra.idAlmacen, cantidad, costoUnitario: costoDe(sobra, dia) }],
    });
    sobra.stock = redondear(sobra.stock + cantidad);
    resumen.ajustes++;
  }
}

/* ------------------------------------------------------------------ */
/* Producción                                                          */
/* ------------------------------------------------------------------ */

/**
 * Lo que la cocina decide hacer con lo que espera vender (y su error de
 * cálculo): lo del día en dos tandas, a primera hora y antes del almuerzo; lo
 * que dura (barras, galletas, mousse), cada pocos días en corridas enteras.
 */
function planificar(demanda, domingo) {
  const plan = [];
  for (const p of PRODUCTOS.filter((x) => x.receta)) {
    const r = p.receta;
    const enteras = (q) => (r.divisible ? q : Math.ceil(q / r.rendimiento) * r.rendimiento);
    const d = demanda.get(p.id) ?? { antes: 0, despues: 0 };
    const total = d.antes + d.despues;
    const usable = disponible(p);
    if (p.vida <= 2) {
      const hacer = enteras(Math.max(0, Math.round(total * lognormal(0.14) * 1.04 - usable)));
      if (hacer <= 0) continue;
      if (domingo || hacer < 3) {
        plan.push({ p, cantidad: hacer, tanda: 'mañana' });
        continue;
      }
      const parte = Math.min(0.85, Math.max(0.45, (d.antes + 0.4 * d.despues) / Math.max(total, 1)));
      const temprano = Math.min(hacer, enteras(Math.max(1, Math.round(hacer * parte))));
      plan.push({ p, cantidad: temprano, tanda: 'mañana' });
      if (hacer - temprano > 0) plan.push({ p, cantidad: hacer - temprano, tanda: 'mediodía' });
    } else {
      const ritmo = Math.max(0.3, (estado.demanda[p.id] ?? total) * lognormal(0.1));
      if (usable >= ritmo * Math.min(2.2, p.vida * 0.4) + 0.5) continue;
      const hacer = enteras(Math.max(1, Math.ceil(ritmo * Math.min(5, p.vida - 0.5) - usable)));
      plan.push({ p, cantidad: hacer, tanda: 'mañana' });
    }
  }
  return plan;
}

let produccionPendiente = null;
/** El producto terminado entra al inventario por un evento: antes de vender se espera que llegue. */
async function esperarProduccion() {
  if (!produccionPendiente) return;
  const { orden, cocinero } = produccionPendiente;
  produccionPendiente = null;
  for (let k = 0; k < 60; k++) {
    const o = await api(cocinero, 'GET', `/ordenes/${orden}`);
    if (o.notas?.ingreso) return;
    await esperar(250);
  }
  console.warn(`  (la orden ${orden} tarda en entrar al inventario)`);
}

async function producir(o, dia) {
  const { p } = o;
  const r = p.receta;
  const cocinero = deTurno('Cocinero', ahora(), dia);
  // Si una compra quedó corta, se hace lo que alcanza.
  let maximo = Infinity;
  for (const x of r.insumos) maximo = Math.min(maximo, Math.floor((x.insumo.stock * 0.995 - 0.002) / x.porUnidad));
  let cantidad = Math.min(o.cantidad, maximo);
  if (!r.divisible) cantidad = Math.floor(cantidad / r.rendimiento) * r.rendimiento;
  if (!(cantidad >= 1)) {
    resumen.sinInsumos++;
    return;
  }
  const orden = await api(cocinero, 'POST', '/ordenes', { idReceta: r.id, cantidad });
  await api(cocinero, 'POST', `/ordenes/${orden.id}/iniciar`);
  for (const x of r.insumos) x.insumo.stock = redondear(x.insumo.stock - x.porUnidad * cantidad);
  const minutos = Math.min(80, Math.round(r.minutos * (1 + 0.18 * Math.log2(Math.max(1, cantidad / r.rendimiento)))) + entero(5, 12));
  // Merma: una porción que se cae, una barra que se rompe.
  let obtenida = cantidad;
  if (cantidad >= 4 && prob(0.08)) obtenida--;
  if (cantidad >= 8 && prob(0.025)) obtenida--;
  if (!r.divisible && r.rendimiento >= 10 && prob(0.1)) obtenida--;
  programar(ahora() + minutos * MIN, async () => {
    try {
      await api(cocinero, 'POST', `/ordenes/${orden.id}/finalizar`, { cantidadObtenida: obtenida });
    } catch (e) {
      // Sin insumos suficientes la orden no puede cerrarse: se cancela y no pasa nada más.
      await api(cocinero, 'POST', `/ordenes/${orden.id}/cancelar`).catch(() => undefined);
      for (const x of r.insumos) x.insumo.stock = redondear(x.insumo.stock + x.porUnidad * cantidad);
      throw e;
    }
    poner(p, obtenida, dia);
    // Inventario la registra por un evento: se espera aquí, así su nota lleva esta hora.
    produccionPendiente = { orden: orden.id, cocinero };
    await esperarProduccion();
    resumen.ordenes++;
    delDia.ordenes++;
  }, { obligatorio: true });
}

/* ------------------------------------------------------------------ */
/* Mostrador                                                           */
/* ------------------------------------------------------------------ */

async function venderEnMostrador(v, dia) {
  await esperarProduccion();
  const items = ajustar(v.lineas);
  if (!items.length) {
    resumen.perdidas++;
    return;
  }
  const cajero = deTurno('Vendedor', ahora(), dia);
  const cuerpo = { tipoVenta: v.tipo, metodoPago: v.metodo, items: items.map((l) => ({ idProducto: l.p.id, cantidad: l.cantidad })) };
  if (v.cliente?.id) cuerpo.idCliente = v.cliente.id;
  let venta;
  try {
    venta = await api(cajero, 'POST', '/ventas', cuerpo);
  } catch (e) {
    if (e.status === 409) {
      await resincronizarProductos(dia);
      resumen.rechazadas++;
      return;
    }
    throw e;
  }
  for (const l of items) sacar(l.p, l.cantidad);
  resumen.ventas++;
  delDia.ventas++;
  delDia.bs += Number(venta.total ?? 0);
  const devolver = () => items.forEach((l) => poner(l.p, l.cantidad, dia));
  const anular = async () => {
    await api(cajero, 'POST', `/ventas/${venta.id}/anular`, { motivo: elegir(D.MOTIVOS_ANULACION) });
    devolver();
    resumen.anuladas++;
  };
  if (v.metodo !== 'QR') {
    if (v.anula) programar(ahora() + entero(1, 6) * MIN, anular, { obligatorio: true });
    return;
  }
  const idPago = venta.cobro?.id;
  if (!idPago) return;
  if (v.qrFalla) {
    // El cliente no llegó a pagar: el cajero cierra el cobro y la venta se anula sola.
    programar(ahora() + entero(3, 6) * MIN, async () => {
      await api(cajero, 'POST', `/pagos/${idPago}/anular`);
      devolver();
      resumen.anuladas++;
    }, { obligatorio: true });
    return;
  }
  programar(ahora() + entero(40, 150) * 1000, async () => {
    await api(cajero, 'POST', `/pagos/${idPago}/confirmar`);
    if (v.anula) programar(ahora() + entero(2, 6) * MIN, anular, { obligatorio: true });
  }, { obligatorio: true });
}

/* ------------------------------------------------------------------ */
/* Pedidos a domicilio                                                 */
/* ------------------------------------------------------------------ */

const libreDesde = new Map();
let enPreparacion = 0;
let lluviaHoy = false;
const liberar = (pd) => pd.items.forEach((l) => reservado.set(l.p.id, (reservado.get(l.p.id) ?? 0) - l.cantidad));

async function cambiarEstado(cuenta, pd, destino) {
  for (let k = 0; ; k++) {
    try {
      return await api(cuenta, 'PATCH', `/gestion/pedidos/${pd.id}/estado`, { estado: destino });
    } catch (e) {
      // El pago se acredita por un evento: si todavía no llegó, se espera un poco.
      if (e.status === 409 && k < 12) {
        await esperar(400);
        continue;
      }
      throw e;
    }
  }
}

async function confirmarPedido(pd, dia) {
  await esperarProduccion();
  const c = pd.cliente;
  if (!c.id) return;
  const items = ajustar(pd.lineas);
  if (!items.length) {
    resumen.perdidas++;
    return;
  }
  let r;
  try {
    r = await api(c, 'POST', '/pedidos', {
      metodoPago: pd.metodo,
      ubicacion: { idUbicacion: c.ubicaciones[pd.idx] ?? c.ubicaciones[0] },
      items: items.map((l) => ({ idProducto: l.p.id, cantidad: l.cantidad })),
    });
  } catch (e) {
    if (e.status === 409) {
      await resincronizarProductos(dia);
      resumen.rechazadas++;
      return;
    }
    throw e;
  }
  Object.assign(pd, { id: r.id, items, dia, intentosPago: 0 });
  for (const l of items) reservado.set(l.p.id, (reservado.get(l.p.id) ?? 0) + l.cantidad);
  resumen.pedidos++;
  delDia.pedidos++;
  delDia.bs += Number(r.total ?? 0);
  if (pd.metodo === 'Efectivo') {
    programar(ahora() + entero(2, 7) * MIN, () => aCocina(pd), { obligatorio: true });
    return;
  }
  pd.idPago = r.cobro?.id;
  pd.cobroReal = Date.now();
  if (pd.abandona) programar(ahora() + entero(12, 16) * MIN, () => cobroSinPagar(pd), { obligatorio: true });
  else programar(ahora() + entero(60, 240) * 1000, () => pagar(pd), { obligatorio: true });
}

/** El cliente no pagó el QR: el cajero cierra el cobro y el pedido se cancela «Sin pago». */
async function cobroSinPagar(pd) {
  await api(deTurno('Vendedor', ahora(), pd.dia), 'POST', `/pagos/${pd.idPago}/anular`);
  liberar(pd);
  resumen.sinPago++;
}

/** La pasarela simulada da por pagado el cobro a los dos segundos de abierto (de reloj real). */
async function pagar(pd) {
  const falta = 2300 - (Date.now() - pd.cobroReal);
  if (falta > 0) await esperar(falta);
  const pago = await api(pd.cliente, 'GET', `/pagos/${pd.idPago}`);
  if (pago.estado !== 'Pagado') {
    if (++pd.intentosPago > 5) throw new Error(`El cobro ${pd.idPago} del pedido ${pd.id} no se acredita (${pago.estado})`);
    programar(ahora() + MIN, () => pagar(pd), { obligatorio: true });
    return;
  }
  programar(ahora() + entero(2, 8) * MIN, () => aCocina(pd), { obligatorio: true });
}

async function aCocina(pd) {
  if (pd.cancela) {
    await api(pd.cliente, 'POST', `/pedidos/${pd.id}/cancelar`);
    liberar(pd);
    resumen.canceladosCliente++;
    return;
  }
  await cambiarEstado(deTurno('Cocinero', ahora(), pd.dia), pd, 'En preparacion');
  const unidades = pd.items.reduce((s, l) => s + l.cantidad, 0);
  const minutos = 7 + 2 * (unidades - 1) + 2.5 * enPreparacion + entre(0, 7);
  enPreparacion++;
  programar(ahora() + Math.round(minutos * MIN), () => {
    enPreparacion = Math.max(0, enPreparacion - 1);
    return despachar(pd);
  }, { obligatorio: true });
}

async function despachar(pd) {
  const t = ahora();
  const todos = REPARTIDORES.map((u) => personal.get(u)).filter((r) => r?.id);
  const deTurnoAhora = todos.filter((r) => {
    const h = turno(r.usuario, pd.dia);
    return h && h[0] <= t && t <= h[1];
  });
  const candidatos = deTurnoAhora.length ? deTurnoAhora : todos;
  const rider = candidatos.sort((x, y) => (libreDesde.get(x.usuario) ?? 0) - (libreDesde.get(y.usuario) ?? 0))[0];
  if (!rider) throw new Error('No hay ningún repartidor con cuenta');
  const libre = libreDesde.get(rider.usuario) ?? 0;
  if (libre > t + MIN) {
    // Todos en la calle: el pedido espera al primero que vuelva.
    programar(libre + entero(1, 3) * MIN, () => despachar(pd), { obligatorio: true });
    return;
  }
  await api(deTurno('Vendedor', t, pd.dia), 'PUT', `/gestion/pedidos/${pd.id}/repartidor`, { idRepartidor: rider.id });
  await cambiarEstado(rider, pd, 'En camino');
  const h = horaDe(t);
  const trafico = (h >= 12 && h < 14) || (h >= 18 && h < 19.5) ? 1.25 : 1;
  const viaje = (5 + pd.km * 3.1 * trafico) * lognormal(0.22) * (lluviaHoy ? 1.2 : 1);
  libreDesde.set(rider.usuario, ahora() + viaje * 1.8 * MIN);
  programar(ahora() + Math.round(viaje * MIN), () => entregar(pd, rider), { obligatorio: true });
}

async function entregar(pd, rider) {
  if (pd.noEntregado) {
    // Nadie abrió: el pedido vuelve y el stock con él.
    await cambiarEstado(rider, pd, 'Cancelado');
    liberar(pd);
    resumen.noEntregados++;
    return;
  }
  await cambiarEstado(rider, pd, 'Entregado');
  for (const l of pd.items) sacar(l.p, l.cantidad);
  liberar(pd);
  resumen.entregados++;
}

/* ------------------------------------------------------------------ */
/* El cierre                                                           */
/* ------------------------------------------------------------------ */

/** Lo preparado que ya no se puede vender mañana se da de baja al cerrar. */
async function cierre(dia) {
  await esperarProduccion();
  const quien = deTurno('Vendedor', ahora(), dia);
  const lineas = [];
  for (const x of await api(admin, 'GET', '/productos?incluirInactivos=true')) {
    const p = PRODUCTO.get(x.id);
    if (!p) continue;
    cuadrar(p, Number(x.stockTotal ?? 0), dia);
    if (!p.vida) continue;
    const limite = sumarDias(dia, -(p.vida - 1));
    const vencen = (lotesDe.get(p.id) ?? []).filter((l) => l.d <= limite).reduce((s, l) => s + l.c, 0);
    let falta = Math.min(vencen, disponible(p));
    const total = falta;
    for (const e of [...(x.existencias ?? [])].sort((u, v) => v.stock - u.stock)) {
      const y = Math.min(falta, e.stock);
      if (y > 0) {
        lineas.push({ idProducto: p.id, idAlmacen: e.idAlmacen, cantidad: y });
        falta -= y;
      }
    }
    sacar(p, total - falta);
  }
  if (!lineas.length) return;
  await api(quien, 'POST', '/egresos', {
    motivo: 'Merma',
    observacion: `Cierre del ${corta(dia)}: preparado que ya no se puede vender`,
    productos: lineas,
  });
  resumen.mermas++;
}

/* ------------------------------------------------------------------ */
/* Un día                                                              */
/* ------------------------------------------------------------------ */

async function simularDia(dia) {
  azar = generador(semilla(`${SEMILLA}:${dia}`));
  const ds = diaSemana(dia);
  const domingo = ds === 0;
  const f = factores(dia);
  const cl = f.clima;
  lluviaHoy = cl.lluvia;
  const reloj0 = Date.now();
  const llamadas0 = llamadas;
  delDia = { ventas: 0, pedidos: 0, ordenes: 0, bs: 0 };
  cola = [];
  enPreparacion = 0;
  libreDesde.clear();
  for (const c of clientes) c.pedidosHoy = 0;
  // Si la corrida se corta a mitad del día, al retomarla sigue con el siguiente.
  estado.ultimoDia = dia;

  // Quien entra a trabajar hoy, y cómo amaneció el inventario.
  for (const def of D.PERSONAL) {
    if (def.ingreso === dia && !personal.has(def.usuario)) {
      await contratar(def, a(dia, '05:30'));
    }
  }
  simEvento = Math.max(simEvento, a(dia, '05:50'));
  await sincronizar(dia);

  // 1. La gente que llega hoy.
  const ventas = [];
  const horasM = domingo ? D.HORAS_MOSTRADOR_DOMINGO : D.HORAS_MOSTRADOR;
  for (let k = poisson(f.mostrador); k > 0; k--) {
    const t = horaAlAzar(dia, horasM, domingo ? 13 : 19, domingo ? 45 : 60);
    if (t <= CORTE) ventas.push(armarVenta(t, dia, cl));
  }
  const pedidos = [];
  const horasP = domingo ? D.HORAS_PEDIDOS_DOMINGO : D.HORAS_PEDIDOS;
  const ultimaHora = domingo ? 13 : 19;
  const limitePedidos = Math.min(CORTE - 80 * MIN, a(dia, domingo ? '13:30' : '19:30'));
  const nuevos = clientes.filter((c) => c.dia === dia && !c.id && c.alta <= CORTE);
  for (const c of nuevos) {
    // Quien se registra suele estrenar la cuenta con un pedido.
    const t = c.alta + entero(5, 20) * MIN;
    if (t <= limitePedidos && t >= a(dia, '09:00')) {
      pedidos.push(armarPedido(c, t, dia, cl));
      c.pedidosHoy++;
    }
  }
  for (let k = poisson(f.pedidos) - pedidos.length; k > 0; k--) {
    const t = horaAlAzar(dia, horasP, ultimaHora, 30);
    if (t > limitePedidos) continue;
    const c = elegirCliente(dia);
    if (!c) continue;
    c.pedidosHoy++;
    pedidos.push(armarPedido(c, t, dia, cl));
  }

  // 2. Lo que la cocina prevé, y lo que hay que comprar para eso.
  const demanda = new Map();
  for (const x of [...ventas, ...pedidos]) {
    for (const l of x.lineas) {
      const d = demanda.get(l.p.id) ?? { antes: 0, despues: 0 };
      if (horaDe(x.t) < 11) d.antes += l.cantidad;
      else d.despues += l.cantidad;
      demanda.set(l.p.id, d);
    }
  }
  for (const p of PRODUCTOS) {
    const d = demanda.get(p.id);
    const total = d ? d.antes + d.despues : 0;
    estado.demanda[p.id] = estado.demanda[p.id] === undefined ? total : redondear(0.8 * estado.demanda[p.id] + 0.2 * total, 2);
  }
  const plan = planificar(demanda, domingo);
  const necesidad = new Map();
  for (const o of plan) {
    for (const x of o.p.receta.insumos) necesidad.set(x.insumo.id, (necesidad.get(x.insumo.id) ?? 0) + x.porUnidad * o.cantidad);
  }
  for (const i of INSUMOS.values()) {
    const hoy = necesidad.get(i.id) ?? 0;
    estado.consumo[i.id] = estado.consumo[i.id] === undefined ? hoy : redondear(0.85 * estado.consumo[i.id] + 0.15 * hoy, 4);
  }

  // 3. La agenda del día.
  programar(a(dia, '05:55'), () => mermaDeLotes(dia));
  if (!domingo) programar(a(dia, '06:00'), () => comprar(dia, necesidad));
  let tanda1 = a(dia, domingo ? '06:30' : '06:15');
  let tanda2 = a(dia, '10:20');
  for (const o of plan) {
    if (o.tanda === 'mañana') {
      programar(tanda1, () => producir(o, dia));
      tanda1 += entero(2, 4) * MIN;
    } else {
      programar(tanda2, () => producir(o, dia));
      tanda2 += entero(2, 4) * MIN;
    }
  }
  for (const u of REPARTIDORES) {
    const h = turno(u, dia);
    if (!h || !personal.has(u)) continue;
    programar(h[0], () => api(personal.get(u), 'PUT', '/gestion/disponibilidad', { disponible: true }));
    programar(h[1], () => api(personal.get(u), 'PUT', '/gestion/disponibilidad', { disponible: false }));
  }
  for (const c of nuevos) programar(c.alta, () => registrarCliente(c));
  for (const v of ventas) programar(v.t, () => venderEnMostrador(v, dia));
  for (const pd of pedidos) programar(pd.t, () => confirmarPedido(pd, dia));
  if (!domingo && prob(0.07)) programar(a(dia, '09:00') + entero(0, 480) * MIN, () => accidente(dia));
  if (esUltimoDiaHabil(dia)) programar(a(dia, '17:30'), () => conteoDelMes(dia));
  programar(a(dia, domingo ? '14:40' : '20:40'), () => cierre(dia));

  await correrCola(dia);

  estado.ultimoDia = dia;
  estado.productos = Object.fromEntries(lotesDe);
  guardar(ARCHIVO.estado, estado);
  const extra = [cl.surazo ? 'surazo' : cl.lluvia ? 'lluvia' : '', f.feriado ?? ''].filter(Boolean).join(', ');
  console.log(
    `${dia} ${NOMBRE_DIA[ds]} ${String(cl.temp).padStart(4)} °C${extra ? ` (${extra})` : ''} · ` +
      `${delDia.ventas} ventas · ${delDia.pedidos} pedidos · ${delDia.ordenes} órdenes · Bs ${Math.round(delDia.bs)} · ` +
      `${llamadas - llamadas0} llamadas · ${Math.round((Date.now() - reloj0) / 1000)} s`,
  );
}

/* ------------------------------------------------------------------ */
/* Antes y después                                                     */
/* ------------------------------------------------------------------ */

/**
 * HU-27: con el cobro en modo Real, un QR de la historia sería una deuda de
 * verdad en Libélula. Durante la corrida va en Simulado; al terminar vuelve
 * el modo de antes, y `restaurar-cobro.sql` deja también quién y cuándo lo
 * había cambiado (historia.sh lo aplica aunque la corrida se corte).
 */
async function prepararCobro() {
  const actual = await api(admin, 'GET', '/configuracion/cobro');
  if (actual.modo === 'Simulado') return;
  if (!existsSync(ARCHIVO.cobro)) {
    guardar(ARCHIVO.cobro, actual);
    const cuando = actual.actualizadoEn ? sql(Date.parse(actual.actualizadoEn)) : null;
    writeFileSync(
      ARCHIVO.restaurarCobro,
      `\\set ON_ERROR_STOP on\n\\c pagos_db\nUPDATE configuracion SET valor = ${literal(actual.modo)}, actualizado_en = ${literal(cuando)}, ` +
        `actualizado_por = ${literal(actual.actualizadoPor)} WHERE clave = 'MODO_COBRO';\n`,
    );
  }
  await api(admin, 'PUT', '/configuracion/cobro', { modo: 'Simulado' });
  console.log(`Cobro en modo Simulado durante la corrida (estaba en ${actual.modo})`);
}

async function cerrarCorrida() {
  for (const u of REPARTIDORES) {
    const r = personal.get(u);
    if (r?.id) await api(r, 'PUT', '/gestion/disponibilidad', { disponible: false }).catch(() => undefined);
  }
  const original = leer(ARCHIVO.cobro, null);
  if (original && original.modo !== 'Simulado') {
    await api(admin, 'PUT', '/configuracion/cobro', { modo: original.modo }).catch((e) =>
      console.error(`No se pudo volver al cobro ${original.modo}: ${e.message} (lo hace restaurar-cobro.sql)`),
    );
  }
  // El último acceso de cada cuenta de la historia: su última actividad simulada.
  const lineas = ['\\set ON_ERROR_STOP on', '\\c identidad_db'];
  for (const c of [...personal.values(), ...clientes]) {
    if (c.id && c.ultima) lineas.push(`UPDATE usuario SET ultimo_acceso = '${sql(c.ultima)}' WHERE id_usuario = ${Number(c.id)};`);
  }
  writeFileSync(ARCHIVO.ajustes, `${lineas.join('\n')}\n`);
  estado.productos = Object.fromEntries(lotesDe);
  guardar(ARCHIVO.estado, estado);

  const minutos = Math.round((Date.now() - INICIO) / MIN);
  console.log(`\nHistoria: ${llamadas} llamadas en ${minutos} min`);
  console.log(`  Personal nuevo ${resumen.personal} · clientes nuevos ${resumen.clientes}`);
  console.log(`  Ventas ${resumen.ventas} (anuladas ${resumen.anuladas}) · pedidos ${resumen.pedidos} (entregados ${resumen.entregados}, ` +
    `cancelados por el cliente ${resumen.canceladosCliente}, sin pago ${resumen.sinPago}, no entregados ${resumen.noEntregados})`);
  console.log(`  Órdenes de producción ${resumen.ordenes} · compras ${resumen.compras} · mermas ${resumen.mermas} · ` +
    `devoluciones ${resumen.devoluciones} (repuestas ${resumen.reposiciones}) · ajustes ${resumen.ajustes}`);
  console.log(`  Clientes que no encontraron lo que buscaban ${resumen.perdidas} · rechazadas por stock ${resumen.rechazadas} · ` +
    `producción sin insumos ${resumen.sinInsumos}`);
  if (omitidos.length) console.log(`  Fuera de la historia: ${omitidos.join('; ')}`);
  if (errores.length) console.log(`  Errores (${errores.length}):\n    ${errores.slice(0, 25).join('\n    ')}`);
}

/**
 * NX_ENSAYO=1: lee el catálogo y simula solo la demanda de todo el período, sin
 * escribir nada, para calibrar (cuántas ventas y pedidos, qué se pide, a qué hora).
 */
async function ensayo() {
  admin.clave = await pedirClave(admin.usuario);
  await entrar(admin);
  await cargarSistema();
  generarClima();
  generarClientes();
  clientes.forEach((c, k) => { c.id ??= -1 - k; });
  const porProducto = new Map();
  const porMes = new Map();
  const horas = new Array(24).fill(0);
  const metodos = {};
  let lineas = 0;
  let unidades = 0;
  let bs = 0;
  for (let dia = DESDE; dia <= HASTA; dia = sumarDias(dia, 1)) {
    azar = generador(semilla(`${SEMILLA}:${dia}`));
    const domingo = diaSemana(dia) === 0;
    const f = factores(dia);
    for (const c of clientes) c.pedidosHoy = 0;
    const mes = porMes.get(dia.slice(0, 7)) ?? { ventas: 0, pedidos: 0, bs: 0, dias: 0 };
    mes.dias++;
    const xs = [];
    for (let k = poisson(f.mostrador); k > 0; k--) {
      xs.push({ canal: 'm', ...armarVenta(horaAlAzar(dia, domingo ? D.HORAS_MOSTRADOR_DOMINGO : D.HORAS_MOSTRADOR, domingo ? 13 : 19, domingo ? 45 : 60), dia, f.clima) });
    }
    for (let k = poisson(f.pedidos); k > 0; k--) {
      const c = elegirCliente(dia);
      if (!c) continue;
      c.pedidosHoy++;
      xs.push({ canal: 'p', ...armarPedido(c, horaAlAzar(dia, domingo ? D.HORAS_PEDIDOS_DOMINGO : D.HORAS_PEDIDOS, domingo ? 13 : 19, 30), dia, f.clima) });
    }
    for (const x of xs) {
      if (x.canal === 'm') mes.ventas++;
      else mes.pedidos++;
      metodos[`${x.canal}:${x.metodo}`] = (metodos[`${x.canal}:${x.metodo}`] ?? 0) + 1;
      horas[Math.floor(horaDe(x.t))]++;
      for (const l of x.lineas) {
        lineas++;
        unidades += l.cantidad;
        bs += l.cantidad * l.p.precio;
        mes.bs += l.cantidad * l.p.precio;
        porProducto.set(l.p.nombre, (porProducto.get(l.p.nombre) ?? 0) + l.cantidad);
      }
    }
    porMes.set(dia.slice(0, 7), mes);
  }
  console.log('\nPor mes (promedio por día):');
  for (const [m, x] of porMes) console.log(`  ${m}: ${(x.ventas / x.dias).toFixed(1)} ventas · ${(x.pedidos / x.dias).toFixed(1)} pedidos · Bs ${Math.round(x.bs / x.dias)}`);
  const total = [...porMes.values()].reduce((s, x) => s + x.ventas + x.pedidos, 0);
  console.log(`\nTotal: ${total} compras, ${(lineas / total).toFixed(2)} líneas y ${(unidades / total).toFixed(2)} unidades por compra, ticket Bs ${(bs / total).toFixed(1)}`);
  console.log('Métodos:', JSON.stringify(metodos));
  console.log('Horas:', horas.map((n, h) => (n ? `${h}h ${n}` : '')).filter(Boolean).join(' · '));
  console.log('\nUnidades por producto:');
  for (const [n, u] of [...porProducto].sort((x, y) => y[1] - x[1])) console.log(`  ${String(u).padStart(6)}  ${(100 * u / unidades).toFixed(1).padStart(5)} %  ${n}`);
}

async function main() {
  if (process.env.NX_ENSAYO) {
    ARCHIVO.segmentos = join(TRABAJO, 'ensayo-segmentos.csv');
    writeFileSync(ARCHIVO.segmentos, '');
    return ensayo();
  }
  if (existsSync(ARCHIVO.segmentos) && readFileSync(ARCHIVO.segmentos, 'utf8').trim()) {
    throw new Error('trabajo/segmentos.csv tiene una corrida cuyas fechas no se movieron: corra mover-fechas antes (historia.sh lo hace)');
  }
  writeFileSync(ARCHIVO.segmentos, '');
  const primero = estado.ultimoDia ? sumarDias(estado.ultimoDia, 1) : DESDE;
  console.log(`Historia de NutriExpress contra ${URL_API}: del ${primero} al ${HASTA} (semilla ${SEMILLA})`);
  if (primero > HASTA) {
    console.log('No queda nada por simular.');
    return;
  }
  admin.clave = await pedirClave(admin.usuario);
  simEvento = a('2026-01-20', '09:00');
  await entrar(admin);
  await prepararCobro();
  try {
    await cargarSistema();
    const roles = await api(admin, 'GET', '/roles');
    ROL_EMPLEADO = roles.find((r) => r.nombre === 'Empleado')?.id;
    for (const c of await api(admin, 'GET', '/cargos')) CARGO[c.nombre] = c.id;
    generarClima();
    generarClientes();
    for (const [id, lotes] of Object.entries(estado.productos)) lotesDe.set(Number(id), lotes);

    // Lo que pasó antes del primer día: contrataciones y clientes que ya estaban.
    const previos = [
      ...D.PERSONAL.filter((d) => d.ingreso < primero).map((d) => ({ t: a(d.ingreso, '08:30'), hacer: () => contratar(d) })),
      ...clientes.filter((c) => c.dia < primero && !c.id).map((c) => ({ t: c.alta, hacer: () => registrarCliente(c) })),
    ].sort((x, y) => x.t - y.t);
    for (const x of previos) {
      simEvento = Math.max(simEvento, x.t);
      await x.hacer();
    }
    // Ctrl+C o docker stop: termina el día en curso y cierra la corrida como corresponde.
    let detener = false;
    for (const senal of ['SIGINT', 'SIGTERM']) {
      process.on(senal, () => {
        detener = true;
        console.log('Se detiene al terminar el día en curso…');
      });
    }
    for (let dia = primero; dia <= HASTA && !detener; dia = sumarDias(dia, 1)) await simularDia(dia);
  } finally {
    await cerrarCorrida();
  }
}

main().catch((e) => {
  console.error(`\nLa historia se detuvo: ${e.message}\nLo hecho queda registrado: historia.sh mueve sus fechas, y al volver a correrla sigue desde el día siguiente al último completo.`);
  process.exit(1);
});
