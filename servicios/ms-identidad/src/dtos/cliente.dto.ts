import { z } from 'zod';
import { camposDePagina } from './paginacion.dto.js';
import { camposPersonales } from './perfil.dto.js';

/** CU-VEN-02 — Gestionar Cliente. */

/** Hoy en Bolivia, «AAAA-MM-DD». El formato en-CA escribe la fecha así. */
export const hoyEnBolivia = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());

/** Que «2026-02-30» no pase: la fecha tiene que existir en el calendario. */
const existeEnElCalendario = (fecha: string) => {
  const dia = new Date(`${fecha}T00:00:00Z`);
  return !Number.isNaN(dia.getTime()) && dia.toISOString().slice(0, 10) === fecha;
};

/**
 * Fecha de nacimiento del cliente, «AAAA-MM-DD» (lo que envía un `<input type="date">`).
 * Las comparaciones son de texto: en ese formato, el orden alfabético es el de las fechas.
 */
export const campoFechaNacimiento = z
  .string({ error: 'la fecha de nacimiento es obligatoria' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'la fecha de nacimiento va como AAAA-MM-DD')
  .refine(existeEnElCalendario, 'la fecha de nacimiento no existe')
  .refine((fecha) => fecha >= '1900-01-01', 'la fecha de nacimiento debe ser desde 1900')
  .refine((fecha) => fecha <= hoyEnBolivia(), 'la fecha de nacimiento no puede ser futura');

/** «AAAA-MM-DD» como lo guarda la columna DATE: medianoche UTC, sin horas. */
export const aFechaDeBase = (fecha: string) => new Date(`${fecha}T00:00:00Z`);

/** Lo propio del cliente. El titular sí las administra. */
export const esquemaPreferencias = z.object({
  preferenciaAlimentaria: z.string().trim().max(100).nullable().optional(),
  restriccionDietetica: z.string().trim().max(100).nullable().optional(),
});

/**
 * Los cuatro campos personales salen de `perfil.dto`, no se repiten aquí.
 * Antes existían dos definiciones que no coincidían: una recortaba espacios y
 * la otra no.
 */
const datosPersonales = {
  ...camposPersonales,
  ...esquemaPreferencias.shape,
};

/** Actualización por parte del personal (CLIENTE_GESTIONAR). */
export const esquemaActualizarCliente = z
  .object({
    ...datosPersonales,
    activo: z.boolean().optional(),
    // El personal puede completarla o corregirla; nula la borra.
    fechaNacimiento: campoFechaNacimiento.nullable(),
  })
  .partial();

/**
 * Autoservicio: el cliente modifica sus propios datos.
 *
 * CU-VEN-02, variación: "El cliente puede modificar sus propios datos, pero no
 * los de otros clientes." Por eso este esquema no admite `activo`: dar de baja
 * una cuenta es una decisión del personal, no del titular.
 */
export const esquemaActualizarPerfil = z.object(datosPersonales).partial();

export const esquemaFiltroClientes = z.object({
  termino: z.string().trim().min(1).max(100).optional(),
  incluirInactivos: z
    .enum(['true', 'false'])
    .optional()
    .transform((valor) => valor === 'true'),
  ...camposDePagina,
});

export type DatosActualizarCliente = z.infer<typeof esquemaActualizarCliente>;
export type DatosActualizarPerfil = z.infer<typeof esquemaActualizarPerfil>;
export type FiltroClientesDTO = z.infer<typeof esquemaFiltroClientes>;

export interface ClienteDTO {
  id: number;
  nombre: string;
  apellido: string;
  nombreCompleto: string;
  email: string;
  telefono: string | null;
  nombreUsuario: string;
  activo: boolean;
  fechaRegistro: string;
  preferenciaAlimentaria: string | null;
  restriccionDietetica: string | null;
  /** «AAAA-MM-DD», o nula si se registró antes de pedirla. */
  fechaNacimiento: string | null;
  /** Años cumplidos, calculados por la base (vista `cliente_con_edad`). */
  edad: number | null;
  /** Operaciones asociadas: por qué una ficha con historial no se elimina. */
  cantidadPedidos: number;
  cantidadVentas: number;
}
