-- ============================================================
-- 0027_presupuesto_por_titular.sql
-- Presupuesto por titular: cada renglón (budget_lines) es de un titular y
-- el Presupuesto muestra los del titular activo. Los montos de cada mes
-- (budget_values) cuelgan del renglón, así que lo siguen solos. El tipo de
-- cambio por mes (budget_months) queda compartido.
-- Los renglones que ya existen pasan al primer titular (como tarjetas y
-- créditos).
-- Idempotente: se puede correr más de una vez.
-- ============================================================
alter table budget_lines add column if not exists titular_id uuid references titulares(id) on delete set null;
create index if not exists budget_lines_titular_idx on budget_lines (titular_id);

update budget_lines l
set titular_id = (
  select t.id from titulares t
  where t.user_id = l.user_id
  order by t.created_at
  limit 1
)
where l.titular_id is null;

-- Igual que el resto: sin RLS.
alter table budget_lines disable row level security;
