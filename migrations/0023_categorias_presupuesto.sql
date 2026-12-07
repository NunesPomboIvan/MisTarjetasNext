-- ============================================================
-- 0023_categorias_presupuesto.sql
-- Categorías en el presupuesto:
-- 1) budget_lines.category_id: el renglón (ej. "Comida", $600.000) se conecta
--    a una categoría. Lo gastado en esa categoría le va restando: consumos de
--    tarjeta (en el mes en que vence el resumen) y servicios de Vencimientos.
-- 2) bills.category_id: la categoría del servicio (ej. Servicios, Expensas).
-- Idempotente: se puede correr más de una vez.
-- ============================================================
alter table budget_lines add column if not exists category_id uuid references categories(id) on delete set null;
alter table bills add column if not exists category_id uuid references categories(id) on delete set null;

-- Igual que en 0018 / 0020: sin RLS.
alter table budget_lines disable row level security;
alter table bills disable row level security;
