-- ============================================================
-- 0022_servicios_con_tarjeta.sql
-- Vencimientos → servicios:
-- 1) Medio de pago: `card_id` = tarjeta con la que se paga (débito
--    automático); null = efectivo / se paga aparte. Los que van con tarjeta
--    se pagan en el resumen, que vence el mes siguiente.
-- 2) El monto de cada mes se guarda en bill_payments.amount (ya existía).
--    Una fila con paid_date null = monto cargado a mano para ese mes, todavía
--    sin pagar. No hace falta cambiar la tabla.
-- Idempotente: se puede correr más de una vez.
-- ============================================================
alter table bills add column if not exists card_id uuid references cards(id) on delete set null;

-- Igual que en 0020: sin RLS (si el dashboard lo activó, se vuelve a apagar).
alter table bills disable row level security;
alter table bill_payments disable row level security;
