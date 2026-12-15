-- ============================================================
-- 0036_servicio_pagado_con_tarjeta.sql
-- Vencimientos → pagar un servicio con tarjeta: se carga el consumo en la
-- tarjeta y el mes del servicio queda vinculado a ese consumo. Está pagado
-- mientras exista el consumo (paid_date queda en null); si se borra, el
-- vínculo se limpia solo y vuelve a "No pagado".
--
-- Requiere 0020 (bill_payments). Idempotente: se puede correr más de una vez.
-- ============================================================
alter table bill_payments add column if not exists expense_id uuid
  references expenses(id) on delete set null;
create index if not exists bill_payments_expense_idx on bill_payments (expense_id);
