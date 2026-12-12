-- ============================================================
-- 0029_presupuesto_a_invertir.sql
-- budget_months.invest_usd: "A invertir este mes" (en US$) de la tarjeta
-- "Podés ahorrar este mes". Un monto por mes; null = sin cargar.
-- Idempotente: se puede correr más de una vez.
-- ============================================================
alter table budget_months add column if not exists invest_usd numeric;
