-- ============================================================
-- 0026_creditos_por_titular.sql
-- Créditos y deudas por titular, y enlazados entre titulares.
-- 1) credits.titular_id: el titular dueño (el que estaba activo al
--    cargarlo). Créditos, Deudas y el Presupuesto muestran los del titular
--    activo. Los que ya existen pasan al primer titular (como las tarjetas
--    en 0007).
-- 2) credits.counterpart_titular_id: si la persona es OTRO titular, ese
--    titular. Es un solo registro que se ve de los dos lados: para el dueño
--    es lo que cargó (ej. deuda con María) y para el otro titular, al revés
--    (crédito: Ivan le debe). Cualquiera de los dos lo puede modificar.
-- Idempotente: se puede correr más de una vez.
-- ============================================================
alter table credits add column if not exists titular_id uuid references titulares(id) on delete set null;
alter table credits add column if not exists counterpart_titular_id uuid references titulares(id) on delete set null;
create index if not exists credits_titular_idx on credits (titular_id);
create index if not exists credits_counterpart_titular_idx on credits (counterpart_titular_id);

-- Los créditos sin titular pasan al primer titular del usuario.
update credits c
set titular_id = (
  select t.id from titulares t
  where t.user_id = c.user_id
  order by t.created_at
  limit 1
)
where c.titular_id is null;

-- Igual que el resto: sin RLS.
alter table credits disable row level security;
