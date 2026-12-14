-- ============================================================
-- 0031_dinero_disponible_huerfano.sql
-- Limpieza única: los lugares de Dinero disponible que se "quitaron" antes
-- sólo se archivaban y sus saldos seguían sumando. Desde ahora quitar un
-- lugar lo borra (con sus saldos); esto borra los que ya estaban archivados
-- y cualquier saldo que apunte a un lugar que no existe.
-- Idempotente: se puede correr más de una vez.
-- ============================================================
delete from budget_fund_balances b
where not exists (select 1 from budget_funds f where f.id = b.fund_id)
   or b.fund_id in (select id from budget_funds where archived);

delete from budget_funds where archived;
