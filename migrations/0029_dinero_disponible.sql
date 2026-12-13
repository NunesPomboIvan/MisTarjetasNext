-- ============================================================
-- 0029_dinero_disponible.sql
-- Presupuesto → Dinero disponible: dónde está la plata al empezar el mes
-- (bancos, billeteras virtuales, efectivo), en pesos o dólares, por titular.
--
-- budget_funds: cada lugar donde hay plata (Banco Macro, Efectivo…).
-- budget_fund_balances: el saldo real cargado de un lugar en un mes.
--
-- El mes que no tiene saldos cargados arranca con lo que sobró del anterior
-- (después de gastos y destinos): eso se calcula, no se guarda.
-- Idempotente: se puede correr más de una vez.
-- ============================================================
create table if not exists budget_funds (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  titular_id  uuid references titulares(id) on delete set null,
  name        text not null,
  kind        text not null default 'bank' check (kind in ('bank', 'wallet', 'cash')),
  currency    text not null default 'ARS' check (currency in ('ARS', 'USD')),
  sort_order  int not null default 0,
  archived    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists budget_funds_user_idx on budget_funds (user_id);
create index if not exists budget_funds_titular_idx on budget_funds (titular_id);

create table if not exists budget_fund_balances (
  fund_id     uuid not null references budget_funds(id) on delete cascade,
  user_id     uuid not null,
  month       text not null, -- "YYYY-MM"
  amount      numeric(16, 2) not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (fund_id, month)
);
create index if not exists budget_fund_balances_user_month_idx on budget_fund_balances (user_id, month);

-- Igual que el resto del presupuesto: sin RLS.
alter table budget_funds         disable row level security;
alter table budget_fund_balances disable row level security;
