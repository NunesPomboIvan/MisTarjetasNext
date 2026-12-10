-- ============================================================
-- 0028_vencimientos_alcance_y_renglones_multicategoria.sql
-- 1) bill_payments.skipped: "Eliminar solo este mes" en un vencimiento que se
--    repite. La fila (bill_id, month) marca esa ocurrencia como borrada sin
--    tocar la serie ni los otros meses.
-- 2) budget_lines.category_ids: un renglón del presupuesto puede agrupar
--    varias categorías (ej. "Hogar" = Servicios + Expensas). Se sigue
--    guardando la primera en category_id para lo que todavía lo lea.
--    Los renglones que ya tienen categoría pasan a una lista con esa sola.
-- Idempotente: se puede correr más de una vez.
-- ============================================================
alter table bill_payments add column if not exists skipped boolean not null default false;

alter table budget_lines add column if not exists category_ids uuid[] not null default '{}';

update budget_lines
set category_ids = array[category_id]
where category_id is not null
  and (category_ids is null or cardinality(category_ids) = 0);

-- Igual que el resto: sin RLS.
alter table bill_payments disable row level security;
alter table budget_lines disable row level security;
