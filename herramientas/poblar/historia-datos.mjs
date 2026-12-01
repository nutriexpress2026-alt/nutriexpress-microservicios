/**
 * Datos del escenario de `historia.mjs`: seis meses de un local de comida
 * saludable en Montero (Santa Cruz), con mostrador y pedidos a domicilio.
 *
 * Todo es inventado y se nota que lo es: los clientes tienen correos de
 * `example.com` (dominio reservado, RFC 2606: un correo ahí no le llega a nadie)
 * y no tienen teléfono, para no usar por accidente el número de una persona real.
 */

/** El personal que aparece en los reportes. Las cuentas de prueba del sistema no se tocan. */
export const PERSONAL = [
  { usuario: 'daniela.rojas', nombre: 'Daniela', apellido: 'Rojas Suárez', cargo: 'Vendedor', ingreso: '2026-02-02' },
  { usuario: 'jhonny.vaca', nombre: 'Jhonny', apellido: 'Vaca Áñez', cargo: 'Vendedor', ingreso: '2026-03-16' },
  { usuario: 'mariela.justiniano', nombre: 'Mariela', apellido: 'Justiniano Peña', cargo: 'Vendedor', ingreso: '2026-08-17' },
  { usuario: 'rosa.mamani', nombre: 'Rosa', apellido: 'Mamani Quispe', cargo: 'Cocinero', ingreso: '2026-02-02' },
  { usuario: 'edwin.choque', nombre: 'Edwin', apellido: 'Choque Flores', cargo: 'Cocinero', ingreso: '2026-04-06' },
  { usuario: 'gonzalo.cuellar', nombre: 'Gonzalo', apellido: 'Cuéllar Roca', cargo: 'Almacenero', ingreso: '2026-02-02' },
  { usuario: 'luis.saucedo', nombre: 'Luis Fernando', apellido: 'Saucedo Ribera', cargo: 'Repartidor', ingreso: '2026-03-02' },
  { usuario: 'brayan.parada', nombre: 'Brayan', apellido: 'Parada Montaño', cargo: 'Repartidor', ingreso: '2026-05-04' },
  { usuario: 'ronald.arteaga', nombre: 'Ronald', apellido: 'Arteaga Melgar', cargo: 'Repartidor', ingreso: '2026-09-07' },
];

/**
 * Turnos (hora local de Montero). Día de la semana: 0 domingo … 6 sábado.
 * Cada función dice si la persona trabaja ese día y en qué horario.
 */
const LUN_SAB = [1, 2, 3, 4, 5, 6];
export function turnoDe(usuario, dia, diaSemana) {
  const conMariela = dia >= '2026-08-17';
  switch (usuario) {
    case 'daniela.rojas':
      if (LUN_SAB.includes(diaSemana)) return ['08:00', '14:00'];
      return conMariela ? null : ['09:00', '14:00'];
    case 'jhonny.vaca':
      return LUN_SAB.includes(diaSemana) ? ['14:00', '20:00'] : null;
    case 'mariela.justiniano':
      if (!conMariela) return null;
      if (diaSemana === 0) return ['09:00', '14:00'];
      return diaSemana === 5 || diaSemana === 6 ? ['11:00', '15:00'] : null;
    case 'rosa.mamani':
      return LUN_SAB.includes(diaSemana) ? ['06:00', '14:00'] : null;
    case 'edwin.choque':
      return LUN_SAB.includes(diaSemana) ? ['10:00', '20:00'] : ['06:00', '14:00'];
    case 'gonzalo.cuellar':
      return LUN_SAB.includes(diaSemana) ? ['06:00', '18:00'] : null;
    case 'luis.saucedo':
      return LUN_SAB.includes(diaSemana) ? ['09:00', '20:00'] : null;
    case 'brayan.parada':
      if (diaSemana === 1) return null;
      return diaSemana === 0 ? ['09:00', '14:00'] : ['11:00', '20:00'];
    case 'ronald.arteaga':
      if (dia < '2026-09-07') return null;
      return LUN_SAB.includes(diaSemana) ? ['11:00', '20:00'] : null;
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Clientes                                                            */
/* ------------------------------------------------------------------ */

export const NOMBRES_MUJER = [
  'María José', 'Camila', 'Valeria', 'Andrea', 'Gabriela', 'Daniela', 'Fernanda', 'Carla', 'Paola', 'Natalia',
  'Lucía', 'Sofía', 'Mariana', 'Alejandra', 'Patricia', 'Claudia', 'Verónica', 'Rocío', 'Jimena', 'Karen',
  'Silvia', 'Mónica', 'Lorena', 'Vanessa', 'Ximena', 'Paula', 'Stephanie', 'Melany', 'Nicole', 'Ana Belén',
];
export const NOMBRES_HOMBRE = [
  'José Luis', 'Juan Carlos', 'Diego', 'Marcelo', 'Rodrigo', 'Mauricio', 'Fernando', 'Ricardo', 'Álvaro', 'Gustavo',
  'Sergio', 'Javier', 'Andrés', 'Pablo', 'Daniel', 'Miguel Ángel', 'Óscar', 'Erick', 'Kevin', 'Cristian',
  'Hugo', 'Raúl', 'Jorge', 'Gonzalo', 'Iván', 'Joaquín', 'Alexander', 'Franz', 'Wilson', 'Edson',
];
export const APELLIDOS = [
  'Saucedo', 'Vaca', 'Roca', 'Suárez', 'Áñez', 'Justiniano', 'Ribera', 'Melgar', 'Parada', 'Cuéllar',
  'Arteaga', 'Montaño', 'Coímbra', 'Durán', 'Gutiérrez', 'Pinto', 'Terrazas', 'Chávez', 'Salvatierra', 'Zabala',
  'Moreno', 'Hurtado', 'Égüez', 'Antelo', 'Banegas', 'Barba', 'Peña', 'Rivero', 'Soliz', 'Oliva',
  'Méndez', 'Toledo', 'Montenegro', 'Rodríguez', 'Quiroga', 'Velasco', 'Céspedes', 'Mamani', 'Quispe', 'Choque',
  'Condori', 'Flores', 'Apaza', 'Gómez', 'Torrico', 'Rojas', 'Aguilera', 'Lijerón', 'Paz', 'Pedraza',
];

export const PREFERENCIAS = ['Vegetariana', 'Alta en proteínas', 'Baja en carbohidratos', 'Baja en calorías', 'Mediterránea'];
export const RESTRICCIONES = ['Sin lactosa', 'Sin gluten', 'Alergia a frutos secos', 'Sin azúcar añadida'];

/** Calles y barrios con los nombres de siempre en las ciudades del país. */
export const CALLES = [
  'Calle Warnes', 'Calle Sucre', 'Calle Bolívar', 'Calle Ayacucho', 'Calle Florida', 'Calle Junín',
  'Calle Independencia', 'Calle 24 de Septiembre', 'Calle Campero', 'Calle Cochabamba', 'Calle Potosí',
  'Calle Tarija', 'Calle Beni', 'Calle Pando', 'Calle Ballivián', 'Calle Libertad', 'Calle Murillo',
  'Calle Ingavi', 'Av. Circunvalación', 'Av. Santa Cruz', 'Av. Germán Busch', 'Av. Banzer', 'Av. Ignacio Warnes',
  'Calle Los Pinos', 'Calle Las Acacias', 'Calle Los Tajibos', 'Calle Los Mangales', 'Calle 6 de Agosto',
];
export const BARRIOS = [
  'San José', 'El Carmen', 'Los Tajibos', 'Santa Rosita', 'Las Palmas', 'Primero de Mayo', 'San Antonio',
  'Los Ángeles', 'Cristo Rey', 'El Remanso', 'Villa Copacabana', 'La Floresta', 'Santa Bárbara', 'El Bosque',
];
export const REFERENCIAS_CASA = [
  'casa de rejas verdes', 'portón negro, al lado de la tienda', 'casa de dos pisos color crema',
  'frente a la cancha del barrio', 'a media cuadra de la farmacia', 'casa esquina con jardín',
  'portón de madera, timbre a la derecha', 'al lado del taller de motos', 'casa amarilla con toldo azul',
  'detrás de la escuela', 'frente al surtidor', 'condominio, bloque B',
];
export const REFERENCIAS_TRABAJO = [
  'oficinas del segundo piso', 'recepción del consultorio', 'frente al banco, preguntar en caja',
  'tienda de celulares, mostrador', 'ferretería, preguntar por la encargada', 'colegio, portería principal',
  'clínica, área administrativa', 'agencia de viajes, planta baja',
];

/* ------------------------------------------------------------------ */
/* Demanda                                                             */
/* ------------------------------------------------------------------ */

/**
 * Cuánto se pide cada producto. `franjas`: peso en el mostrador por la mañana
 * (hasta 10:30), al mediodía (hasta 15:00) y por la tarde. `linea`: peso en los
 * pedidos a domicilio. `calor`: cuánto sube (o baja) por cada grado sobre 25 °C.
 * `vida`: días que se puede vender lo preparado, contando el día en que se hizo.
 */
export const DEMANDA = {
  'Ensalada Cesar con pollo': { franjas: [0.6, 3.2, 1.0], linea: 3.0, calor: 0.012, vida: 2 },
  'Ensalada mediterranea': { franjas: [0.3, 2.1, 0.8], linea: 1.9, calor: 0.014, vida: 2 },
  'Ensalada de quinua y palta': { franjas: [0.4, 2.2, 0.8], linea: 2.2, calor: 0.012, vida: 2 },
  'Ensalada caprese': { franjas: [0.2, 1.4, 0.6], linea: 1.2, calor: 0.014, vida: 2 },
  'Ensalada de espinaca con huevo': { franjas: [0.7, 1.5, 0.6], linea: 1.2, calor: 0.006, vida: 2 },
  'Bowl de quinua y verduras': { franjas: [0.3, 2.4, 0.6], linea: 2.6, calor: -0.004, vida: 2 },
  'Pechuga a la plancha con pure': { franjas: [0.1, 2.8, 0.7], linea: 3.2, calor: -0.016, vida: 2 },
  'Wrap integral de pollo': { franjas: [0.8, 2.0, 1.4], linea: 2.0, calor: 0, vida: 2 },
  'Trucha a la plancha con verduras': { franjas: [0, 1.5, 0.4], linea: 1.7, calor: -0.01, vida: 2 },
  'Arroz integral con pollo y brócoli': { franjas: [0.1, 2.2, 0.5], linea: 2.4, calor: -0.012, vida: 2 },
  'Tortilla de espinaca': { franjas: [1.5, 1.1, 0.5], linea: 1.0, calor: -0.006, vida: 2 },
  'Jugo verde detox': { franjas: [1.4, 0.8, 0.8], linea: 0.8, calor: 0.03, vida: 1 },
  'Limonada con hierbabuena': { franjas: [0.4, 1.9, 1.2], linea: 1.4, calor: 0.045, vida: 1 },
  'Batido de frutilla y avena': { franjas: [2.2, 0.7, 1.2], linea: 0.9, calor: 0.02, vida: 1 },
  'Jugo de naranja natural': { franjas: [2.8, 1.2, 0.9], linea: 1.2, calor: 0.025, vida: 1 },
  'Jugo de Banana': { franjas: [1.0, 0.5, 0.6], linea: 0.5, calor: 0.02, vida: 1 },
  'Yogur bebible de frutilla': { franjas: [1.4, 0.4, 0.9], linea: 0.5, calor: 0.01 },
  'Agua natural': { franjas: [0.5, 1.6, 1.0], linea: 0.9, calor: 0.04 },
  'Agua mineral con gas': { franjas: [0.2, 0.8, 0.5], linea: 0.4, calor: 0.035 },
  'Mousse de maracuya light': { franjas: [0.2, 0.6, 1.2], linea: 0.7, calor: 0.012, vida: 3 },
  'Barra de avena y almendras': { franjas: [1.4, 0.5, 1.2], linea: 0.5, calor: 0, vida: 20 },
  'Galletas de avena sin azucar': { franjas: [0.9, 0.35, 1.1], linea: 0.45, calor: -0.004, vida: 20 },
};

/** Para un producto que no está en la tabla (agregado a mano en el sistema). */
export const DEMANDA_POR_CATEGORIA = {
  Ensaladas: { franjas: [0.3, 1.0, 0.4], linea: 0.8, calor: 0.01, vida: 2 },
  'Platos principales': { franjas: [0.1, 1.0, 0.3], linea: 0.9, calor: -0.01, vida: 2 },
  'Bebidas naturales': { franjas: [0.7, 0.5, 0.5], linea: 0.4, calor: 0.03, vida: 1 },
  'Postres saludables': { franjas: [0.3, 0.3, 0.7], linea: 0.3, calor: 0, vida: 3 },
};

/** En qué grupo cae cada categoría, para armar combinaciones creíbles (plato + bebida + postre). */
export const GRUPO_DE_CATEGORIA = {
  Ensaladas: 'comida',
  'Platos principales': 'comida',
  'Bebidas naturales': 'bebida',
  'Postres saludables': 'postre',
};

/** Llegadas al mostrador por hora (lunes a sábado de 08 a 20; domingo de 09 a 14). */
export const HORAS_MOSTRADOR = { 8: 0.7, 9: 0.8, 10: 0.7, 11: 1.1, 12: 1.9, 13: 1.7, 14: 0.9, 15: 0.6, 16: 0.7, 17: 0.8, 18: 0.9, 19: 0.7 };
export const HORAS_MOSTRADOR_DOMINGO = { 9: 0.6, 10: 0.9, 11: 1.1, 12: 1.4, 13: 1.0 };
/** Pedidos a domicilio por hora (se aceptan hasta media hora antes de cerrar). */
export const HORAS_PEDIDOS = { 9: 0.3, 10: 0.6, 11: 1.3, 12: 1.8, 13: 1.2, 14: 0.5, 15: 0.4, 16: 0.5, 17: 0.7, 18: 1.1, 19: 0.6 };
export const HORAS_PEDIDOS_DOMINGO = { 9: 0.5, 10: 0.9, 11: 1.3, 12: 1.4, 13: 0.5 };

/** Lunes … domingo según getUTCDay (0 = domingo). */
export const DIA_SEMANA_MOSTRADOR = [0.45, 0.95, 1.0, 1.0, 1.05, 1.15, 1.1];
export const DIA_SEMANA_PEDIDOS = [0.9, 0.9, 0.95, 1.0, 1.0, 1.2, 1.3];

/** Feriados del período: cierran oficinas (menos mostrador) y la gente pide más a casa. */
export const FERIADOS = {
  '2026-06-21': { nombre: 'Año Nuevo Andino Amazónico', mostrador: 0.75, pedidos: 1.1 },
  '2026-08-06': { nombre: 'Día de la Patria', mostrador: 0.55, pedidos: 1.15 },
  '2026-09-24': { nombre: 'Aniversario de Santa Cruz', mostrador: 0.6, pedidos: 1.2 },
  '2026-11-02': { nombre: 'Todos Santos', mostrador: 0.7, pedidos: 0.9 },
};

/** Temperatura media de Montero por mes (°C) y probabilidad diaria de que entre un surazo. */
export const CLIMA = {
  5: { media: 23, surazo: 0.06, lluvia: 0.1 },
  6: { media: 22, surazo: 0.07, lluvia: 0.08 },
  7: { media: 21, surazo: 0.07, lluvia: 0.06 },
  8: { media: 24, surazo: 0.05, lluvia: 0.07 },
  9: { media: 26, surazo: 0.03, lluvia: 0.12 },
  10: { media: 28, surazo: 0.015, lluvia: 0.2 },
  11: { media: 29, surazo: 0.01, lluvia: 0.26 },
};

/* ------------------------------------------------------------------ */
/* Compras                                                             */
/* ------------------------------------------------------------------ */

export const PROVEEDORES = {
  verduleria: { nombre: 'Verdulería Doña Elena', prefijo: 'NV' },
  avicola: { nombre: 'Granja Avícola Los Tajibos', prefijo: 'F' },
  pescaderia: { nombre: 'Pescadería del Norte', prefijo: 'F' },
  lacteos: { nombre: 'Lácteos San Pedro', prefijo: 'F' },
  distribuidora: { nombre: 'Distribuidora Andina', prefijo: 'F' },
};

export const PROVEEDOR_DE = {
  'Pechuga de pollo': 'avicola', Huevo: 'avicola',
  Trucha: 'pescaderia',
  'Yogur griego natural': 'lacteos', 'Queso fresco': 'lacteos', 'Leche descremada': 'lacteos',
  'Lechuga romana': 'verduleria', Tomate: 'verduleria', Limon: 'verduleria', Espinaca: 'verduleria',
  Pepino: 'verduleria', Palta: 'verduleria', Frutilla: 'verduleria', 'Brócoli': 'verduleria',
  Albahaca: 'verduleria', Zanahoria: 'verduleria', 'Manzana verde': 'verduleria', Apio: 'verduleria',
  Hierbabuena: 'verduleria', 'Maracuyá': 'verduleria', Naranja: 'verduleria', Papa: 'verduleria',
  Jengibre: 'verduleria', Banana: 'verduleria', 'Plátano': 'verduleria',
  'Aceitunas negras': 'distribuidora',
};

/**
 * Cómo se mueve el precio de algunos insumos en el año: amplitud (±) y el mes
 * en que está más caro. La frutilla es barata en invierno; el tomate y el
 * limón suben con el calor y las lluvias.
 */
export const TEMPORADA = {
  Tomate: { amplitud: 0.16, pico: 12 },
  Limon: { amplitud: 0.2, pico: 11 },
  Frutilla: { amplitud: 0.22, pico: 12 },
  Palta: { amplitud: 0.14, pico: 10 },
  'Lechuga romana': { amplitud: 0.1, pico: 1 },
  Naranja: { amplitud: 0.12, pico: 12 },
  'Maracuyá': { amplitud: 0.15, pico: 9 },
  Espinaca: { amplitud: 0.08, pico: 12 },
};

/** Motivos con que se anula una venta en el mostrador. */
export const MOTIVOS_ANULACION = [
  'El cliente cambió su pedido',
  'Producto registrado por error',
  'Se registró dos veces',
  'El cliente desistió de la compra',
  'Error en la cantidad',
];

/** Accidentes que terminan en una merma de insumos. */
export const ACCIDENTES = [
  { insumo: 'Huevo', cantidad: [6, 12], observacion: 'Se cayó una bandeja de huevos en la cocina' },
  { insumo: 'Leche descremada', cantidad: [1, 2], observacion: 'Envase de leche dañado al descargar' },
  { insumo: 'Tomate', cantidad: [0.5, 1.2], observacion: 'Tomates golpeados, no aptos para la venta' },
  { insumo: 'Lechuga romana', cantidad: [0.4, 1], observacion: 'Lechuga marchita al revisar la cámara' },
  { insumo: 'Yogur griego natural', cantidad: [0.5, 1], observacion: 'Se cortó la cadena de frío: yogur descartado' },
  { insumo: 'Palta', cantidad: [0.4, 0.8], observacion: 'Paltas demasiado maduras' },
];

/** Devoluciones al proveedor: lo que llegó mal en la compra de la mañana. */
export const DEVOLUCIONES = [
  { insumo: 'Palta', observacion: 'Palta golpeada en la entrega' },
  { insumo: 'Frutilla', observacion: 'Frutilla con hongos, se devuelve al proveedor' },
  { insumo: 'Tomate', observacion: 'Tomate demasiado maduro para la semana' },
  { insumo: 'Pechuga de pollo', observacion: 'Pechuga fuera de la temperatura acordada' },
];
