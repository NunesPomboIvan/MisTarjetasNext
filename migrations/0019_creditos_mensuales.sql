-- ============================================================
-- 0019_creditos_mensuales.sql
-- Créditos recurrentes: alguien que te paga un monto todos los meses
-- (alquiler, una ayuda mensual…). La fila de credits es la "plantilla":
--   month     = primer mes
--   end_month = último mes (null = sigue indefinidamente)
-- y cada mes cobrado queda en credit_payments.
-- Idempotente: el migrador re-ejecuta todos los archivos en cada corrida.
-- ============================================================

alter table credits add column if not exists recurring boolean not null default false;
alter table credits add column if not exists end_month text; -- "YYYY-MM"

create table if not exists credit_payments (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  credit_id      uuid not null references credits(id) on delete cascade,
  month          text not null, -- "YYYY-MM"
  collected_date date,
  created_at     timestamptz not null default now(),
  unique (credit_id, month)
);
create index if not exists credit_payments_user_idx on credit_payments (user_id);

-- Mono-usuario con anon key, sin sesión real: mismo criterio que el resto.
alter table credit_payments disable row level security;
