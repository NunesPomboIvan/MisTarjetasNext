-- ============================================================
-- 0020_vencimientos_deudas.sql
-- 1) Deudas: un crédito al revés (plata que debés). Misma tabla `credits`
--    con `kind` = 'debt'; en el presupuesto resta en vez de sumar.
-- 2) Vencimientos: servicios a pagar (luz, gas, internet...) con su día de
--    vencimiento y la marca de pagado mes a mes. Las tarjetas y préstamos
--    salen de sus propias tablas.
-- Idempotente: se puede correr más de una vez.
-- ============================================================

alter table credits add column if not exists kind text not null default 'credit';
do $$ begin
  alter table credits add constraint credits_kind_check check (kind in ('credit', 'debt'));
exception when duplicate_object then null; end $$;
create index if not exists credits_user_kind_idx on credits (user_id, kind);

create table if not exists bills (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  name        text not null,
  -- Monto estimado (puede variar cada mes); null = sin monto.
  amount      numeric(14, 2),
  currency    text not null default 'ARS',
  -- Día del mes en que vence (1-31; si el mes es más corto, el último día).
  due_day     smallint not null check (due_day between 1 and 31),
  -- Mensual: primer mes "YYYY-MM". Única vez: el mes del vencimiento.
  month       text not null,
  recurring   boolean not null default true,
  -- Último mes de un mensual (null = sin fin).
  end_month   text,
  created_at  timestamptz not null default now()
);
create index if not exists bills_user_idx on bills (user_id);

create table if not exists bill_payments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  bill_id     uuid not null references bills(id) on delete cascade,
  month       text not null,
  paid_date   date,
  -- Lo que se pagó realmente ese mes (opcional).
  amount      numeric(14, 2),
  created_at  timestamptz not null default now(),
  unique (bill_id, month)
);
create index if not exists bill_payments_user_idx on bill_payments (user_id);

-- Mono-usuario con anon key, sin sesión real: mismo criterio que credits.
alter table bills disable row level security;
alter table bill_payments disable row level security;
