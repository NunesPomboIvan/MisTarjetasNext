-- ============================================================
-- 0034_movimientos_dinero.sql
-- Dinero disponible → movimientos fechados: cada pago, cobro, ajuste o
-- aporte queda registrado con fecha, monto y lugar (de dónde salió o a
-- dónde entró la plata). El saldo de cada lugar = saldo de arranque del
-- mes + sus movimientos.
--
-- amount va en la moneda del lugar. Siempre positivo, salvo los ajustes
-- (pueden ser negativos). month ("YYYY-MM") sale de date, para filtrar.
--
-- Vínculos opcionales: el renglón del presupuesto (line_id), el
-- vencimiento pagado (servicio + mes, período de tarjeta, cuota de
-- préstamo), el crédito cobrado (credit_id + credit_month para los
-- mensuales) o la inversión que recibió el aporte.
--
-- Requiere 0029 (budget_funds), 0018 (budget_lines, credits), bills,
-- loan_installments e investments. Idempotente: se puede correr más de una vez.
-- ============================================================
create table if not exists budget_fund_movements (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null,
  fund_id              uuid not null references budget_funds(id) on delete cascade,
  date                 date not null,
  month                text not null, -- "YYYY-MM" derivado de date
  kind                 text not null check (kind in ('payment', 'income', 'adjustment', 'investment')),
  amount               numeric(16, 2) not null,
  line_id              uuid references budget_lines(id) on delete set null,
  bill_id              uuid references bills(id) on delete set null,
  bill_month           text,
  card_id              uuid references cards(id) on delete set null,
  card_period_key      text,
  loan_installment_id  uuid references loan_installments(id) on delete set null,
  credit_id            uuid references credits(id) on delete set null,
  credit_month         text,
  investment_id        uuid references investments(id) on delete set null,
  note                 text,
  created_at           timestamptz not null default now()
);

-- Por si la tabla se creó antes sin el mes del crédito mensual.
alter table budget_fund_movements add column if not exists credit_month text;

-- Positivo salvo los ajustes.
alter table budget_fund_movements drop constraint if exists budget_fund_movements_amount_check;
alter table budget_fund_movements
  add constraint budget_fund_movements_amount_check check (kind = 'adjustment' or amount > 0);

create index if not exists budget_fund_movements_user_month_idx on budget_fund_movements (user_id, month);
create index if not exists budget_fund_movements_fund_idx on budget_fund_movements (fund_id);
create index if not exists budget_fund_movements_line_idx on budget_fund_movements (line_id);

-- Igual que el resto del presupuesto: sin RLS (Supabase la activa sola en
-- las tablas nuevas).
alter table budget_fund_movements disable row level security;
