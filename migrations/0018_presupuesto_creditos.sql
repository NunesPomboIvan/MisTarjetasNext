-- ============================================================
-- 0018_presupuesto_creditos.sql
-- Presupuesto mensual (Cuenta → Presupuesto) y Créditos (gente que nos
-- debe plata).
--
-- El presupuesto replica la planilla mensual:
--   Ingresos + Créditos − Tarjetas/Préstamos − Gastos = Disponible
--   Disponible se reparte en destinos (USD inmueble, USD personales…) y
--   lo que sobra queda como "Inversiones".
-- "Tarjetas - Préstamos" y "Créditos" no se guardan: se calculan de los
-- consumos/cuotas y de la tabla credits.
--
-- Idempotente: el migrador re-ejecuta todos los archivos en cada corrida.
-- ============================================================

-- Renglones configurables del presupuesto.
create table if not exists budget_lines (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  name           text not null,
  -- income = suma al disponible · expense = resta · allocation = destino
  -- del disponible (ahorro en USD, inmueble, etc.)
  kind           text not null check (kind in ('income', 'expense', 'allocation')),
  currency       text not null default 'ARS' check (currency in ('ARS', 'USD')),
  -- Monto que se usa todos los meses salvo que el mes tenga uno propio.
  default_amount numeric(14, 2) not null default 0,
  -- Sólo destinos: suma a "Inversión total".
  is_investment  boolean not null default false,
  sort_order     int not null default 0,
  archived       boolean not null default false,
  created_at     timestamptz not null default now()
);
create index if not exists budget_lines_user_idx on budget_lines (user_id);

-- Monto de un renglón en un mes puntual (pisa default_amount).
create table if not exists budget_values (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null,
  line_id    uuid not null references budget_lines(id) on delete cascade,
  month      text not null, -- "YYYY-MM"
  amount     numeric(14, 2) not null,
  updated_at timestamptz not null default now(),
  unique (line_id, month)
);
create index if not exists budget_values_user_month_idx on budget_values (user_id, month);

-- Datos propios de un mes (por ahora, el tipo de cambio para pasar USD a $).
create table if not exists budget_months (
  user_id       uuid not null,
  month         text not null, -- "YYYY-MM"
  exchange_rate numeric(14, 4),
  updated_at    timestamptz not null default now(),
  primary key (user_id, month)
);

-- Créditos: plata que nos deben. Cada fila es un cobro esperado en un mes;
-- varias cuotas del mismo préstamo comparten group_id.
create table if not exists credits (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  debtor         text not null,
  description    text,
  amount         numeric(14, 2) not null,
  currency       text not null default 'ARS' check (currency in ('ARS', 'USD')),
  month          text not null, -- "YYYY-MM" en que se espera cobrar
  group_id       uuid,
  installment    int,
  installments   int,
  collected      boolean not null default false,
  collected_date date,
  created_at     timestamptz not null default now()
);
create index if not exists credits_user_month_idx on credits (user_id, month);

-- Mono-usuario con anon key, sin sesión real: mismo criterio que el resto.
alter table budget_lines  disable row level security;
alter table budget_values disable row level security;
alter table budget_months disable row level security;
alter table credits       disable row level security;
