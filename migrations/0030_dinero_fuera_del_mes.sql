-- ============================================================
-- 0030_dinero_fuera_del_mes.sql
-- Dinero disponible: un lugar puede tener plata que no es para gastar en el
-- mes (un plazo fijo, un ahorro). Con in_budget = false se ve su saldo pero
-- no se suma al disponible del mes ni pasa al siguiente.
-- Idempotente: se puede correr más de una vez.
-- ============================================================
alter table budget_funds add column if not exists in_budget boolean not null default true;
