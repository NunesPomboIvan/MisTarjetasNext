-- ============================================================
-- 0025_inversiones.sql
-- Inversiones (Cuenta → Finanzas → Inversiones): renglones propios (plazo
-- fijo, FCI, dólares, cripto…) con el importe actual de cada uno, en pesos
-- o en dólares. La pantalla muestra cada uno y el total en las dos monedas
-- con el tipo de cambio general.
-- Idempotente: se puede correr más de una vez.
-- ============================================================
create table if not exists investments (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null,
  name       text not null,
  currency   text not null default 'ARS' check (currency in ('ARS', 'USD')),
  amount     numeric(16, 2) not null default 0,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists investments_user_idx on investments (user_id);

-- Igual que presupuesto / créditos: sin RLS.
alter table investments disable row level security;
