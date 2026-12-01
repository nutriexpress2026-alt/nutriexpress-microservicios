-- Lleva a su hora simulada lo que creó una corrida de historia.mjs.
--
-- Cada servicio selló sus registros con la hora real. historia.mjs anotó, por
-- cada llamada, la hora real en que salió y la hora simulada que le tocaba
-- (/tmp/poblada-segmentos.csv dentro del contenedor de PostgreSQL). Aquí, en la
-- base de cada servicio, cada fecha de un registro **nacido durante la corrida**
-- pasa a «hora simulada de su llamada + lo que tardó» (como mucho 20 s). Lo que
-- ya existía antes de la corrida no se toca, y correrlo dos veces no mueve nada
-- dos veces: lo ya movido quedó fuera de la ventana de la corrida.
--
-- Lo aplica historia.sh:  psql -U postgres -f mover-fechas.sql

\set ON_ERROR_STOP on

-- En cada base, la misma preparación: la tabla de segmentos de la corrida y dos
-- funciones temporales (mover una fecha; decir si nació durante la corrida).

\c identidad_db
CREATE TEMP TABLE seg (ini timestamp, sim timestamp);
\copy seg FROM '/tmp/poblada-segmentos.csv' WITH (FORMAT csv)
CREATE INDEX ON seg (ini);
ANALYZE seg;
CREATE FUNCTION pg_temp.mover(t timestamp) RETURNS timestamp LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN t IS NULL THEN NULL ELSE coalesce(
    (SELECT s.sim + least(t - s.ini, interval '20 seconds') FROM seg s WHERE s.ini <= t ORDER BY s.ini DESC LIMIT 1), t) END $$;
CREATE FUNCTION pg_temp.en_corrida(t timestamp) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT t >= (SELECT min(ini) FROM seg) AND t <= (SELECT max(ini) FROM seg) + interval '5 minutes' $$;
BEGIN;
UPDATE usuario SET fecha_registro = pg_temp.mover(fecha_registro), ultimo_acceso = pg_temp.mover(ultimo_acceso)
 WHERE pg_temp.en_corrida(fecha_registro);
COMMIT;

\c catalogo_db
CREATE TEMP TABLE seg (ini timestamp, sim timestamp);
\copy seg FROM '/tmp/poblada-segmentos.csv' WITH (FORMAT csv)
CREATE INDEX ON seg (ini);
ANALYZE seg;
CREATE FUNCTION pg_temp.mover(t timestamp) RETURNS timestamp LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN t IS NULL THEN NULL ELSE coalesce(
    (SELECT s.sim + least(t - s.ini, interval '20 seconds') FROM seg s WHERE s.ini <= t ORDER BY s.ini DESC LIMIT 1), t) END $$;
CREATE FUNCTION pg_temp.en_corrida(t timestamp) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT t >= (SELECT min(ini) FROM seg) AND t <= (SELECT max(ini) FROM seg) + interval '5 minutes' $$;
BEGIN;
UPDATE receta SET creada_en = pg_temp.mover(creada_en) WHERE pg_temp.en_corrida(creada_en);
UPDATE orden_produccion SET fecha = pg_temp.mover(fecha), fecha_finalizacion = pg_temp.mover(fecha_finalizacion)
 WHERE pg_temp.en_corrida(fecha);
COMMIT;

\c inventario_db
CREATE TEMP TABLE seg (ini timestamp, sim timestamp);
\copy seg FROM '/tmp/poblada-segmentos.csv' WITH (FORMAT csv)
CREATE INDEX ON seg (ini);
ANALYZE seg;
CREATE FUNCTION pg_temp.mover(t timestamp) RETURNS timestamp LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN t IS NULL THEN NULL ELSE coalesce(
    (SELECT s.sim + least(t - s.ini, interval '20 seconds') FROM seg s WHERE s.ini <= t ORDER BY s.ini DESC LIMIT 1), t) END $$;
CREATE FUNCTION pg_temp.en_corrida(t timestamp) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT t >= (SELECT min(ini) FROM seg) AND t <= (SELECT max(ini) FROM seg) + interval '5 minutes' $$;
BEGIN;
UPDATE nota_ingreso SET fecha = pg_temp.mover(fecha) WHERE pg_temp.en_corrida(fecha);
UPDATE nota_egreso SET fecha = pg_temp.mover(fecha) WHERE pg_temp.en_corrida(fecha);
UPDATE lote SET fecha_registro = pg_temp.mover(fecha_registro) WHERE pg_temp.en_corrida(fecha_registro);
UPDATE reserva SET creada_en = pg_temp.mover(creada_en), cerrada_en = pg_temp.mover(cerrada_en)
 WHERE pg_temp.en_corrida(creada_en);
COMMIT;

\c pagos_db
CREATE TEMP TABLE seg (ini timestamp, sim timestamp);
\copy seg FROM '/tmp/poblada-segmentos.csv' WITH (FORMAT csv)
CREATE INDEX ON seg (ini);
ANALYZE seg;
CREATE FUNCTION pg_temp.mover(t timestamp) RETURNS timestamp LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN t IS NULL THEN NULL ELSE coalesce(
    (SELECT s.sim + least(t - s.ini, interval '20 seconds') FROM seg s WHERE s.ini <= t ORDER BY s.ini DESC LIMIT 1), t) END $$;
CREATE FUNCTION pg_temp.en_corrida(t timestamp) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT t >= (SELECT min(ini) FROM seg) AND t <= (SELECT max(ini) FROM seg) + interval '5 minutes' $$;
BEGIN;
-- El vencimiento del cobro conserva su plazo desde que se abrió (15 minutos).
UPDATE pago SET
    fecha_expiracion = CASE WHEN fecha_expiracion IS NULL THEN NULL
                            ELSE pg_temp.mover(fecha_creacion) + (fecha_expiracion - fecha_creacion) END,
    fecha_creacion = pg_temp.mover(fecha_creacion),
    fecha_confirmacion = pg_temp.mover(fecha_confirmacion)
 WHERE pg_temp.en_corrida(fecha_creacion);
UPDATE evento_pago SET recibido_en = pg_temp.mover(recibido_en) WHERE pg_temp.en_corrida(recibido_en);
COMMIT;

\c pedidos_db
CREATE TEMP TABLE seg (ini timestamp, sim timestamp);
\copy seg FROM '/tmp/poblada-segmentos.csv' WITH (FORMAT csv)
CREATE INDEX ON seg (ini);
ANALYZE seg;
CREATE FUNCTION pg_temp.mover(t timestamp) RETURNS timestamp LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN t IS NULL THEN NULL ELSE coalesce(
    (SELECT s.sim + least(t - s.ini, interval '20 seconds') FROM seg s WHERE s.ini <= t ORDER BY s.ini DESC LIMIT 1), t) END $$;
CREATE FUNCTION pg_temp.en_corrida(t timestamp) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT t >= (SELECT min(ini) FROM seg) AND t <= (SELECT max(ini) FROM seg) + interval '5 minutes' $$;
BEGIN;
UPDATE ubicacion SET fecha_registro = pg_temp.mover(fecha_registro) WHERE pg_temp.en_corrida(fecha_registro);
UPDATE pedido SET fecha = pg_temp.mover(fecha), fecha_entrega = pg_temp.mover(fecha_entrega) WHERE pg_temp.en_corrida(fecha);
UPDATE turno_repartidor SET actualizado_en = pg_temp.mover(actualizado_en) WHERE pg_temp.en_corrida(actualizado_en);
COMMIT;

\c ventas_db
CREATE TEMP TABLE seg (ini timestamp, sim timestamp);
\copy seg FROM '/tmp/poblada-segmentos.csv' WITH (FORMAT csv)
CREATE INDEX ON seg (ini);
ANALYZE seg;
CREATE FUNCTION pg_temp.mover(t timestamp) RETURNS timestamp LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN t IS NULL THEN NULL ELSE coalesce(
    (SELECT s.sim + least(t - s.ini, interval '20 seconds') FROM seg s WHERE s.ini <= t ORDER BY s.ini DESC LIMIT 1), t) END $$;
CREATE FUNCTION pg_temp.en_corrida(t timestamp) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT t >= (SELECT min(ini) FROM seg) AND t <= (SELECT max(ini) FROM seg) + interval '5 minutes' $$;
BEGIN;
UPDATE venta SET fecha = pg_temp.mover(fecha), anulada_en = pg_temp.mover(anulada_en) WHERE pg_temp.en_corrida(fecha);
COMMIT;
