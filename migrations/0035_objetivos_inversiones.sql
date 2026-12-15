-- ============================================================
-- 0035_objetivos_inversiones.sql
-- Inversiones → objetivos de ahorro (ej. "Vacaciones", meta $2.000.000).
-- Un objetivo junta una o varias inversiones (plazo fijo + dólares…) y
-- muestra cuánto falta. Una inversión es de un solo objetivo como máximo.
--
-- Requiere 0025 (investments). Idempotente: se puede correr más de una vez.
-- ============================================================
create table if not exists savings_goals (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  name           text not null,
  icon           text,
  color          text,
  target_amount  numeric(16, 2) not null check (target_amount > 0),
  currency       text not null default 'ARS' check (currency in ('ARS', 'USD')),
  target_date    date,            -- opcional
  sort_order     int not null default 0,
  archived       boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists savings_goals_user_idx on savings_goals (user_id);

-- Al borrar el objetivo, sus inversiones quedan sin objetivo.
alter table investments add column if not exists goal_id uuid
  references savings_goals(id) on delete set null;
create index if not exists investments_goal_idx on investments (goal_id);

-- Igual que Inversiones: sin RLS (Supabase la activa sola en las tablas nuevas).
alter table savings_goals disable row level security;
