-- ============================================================
-- 0021_deudas_sin_fecha.sql
-- Deudas (o créditos) sin fecha de pago establecida: no caen en ningún mes
-- ni en el presupuesto; se listan aparte hasta que se pagan o se les pone
-- fecha. `month` queda con el mes de alta (sólo para ordenar).
-- Idempotente: se puede correr más de una vez.
-- ============================================================
alter table credits add column if not exists undated boolean not null default false;
