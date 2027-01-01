-- ============================================================
-- 0037_notificaciones_push.sql
-- Celulares que reciben el aviso de "hoy vence" (Ajustes → Avisos).
--
-- A diferencia del resto de las tablas, acá la RLS queda ACTIVADA y sin
-- políticas: sólo la usa el servidor con la service role. NO hay que apagarla.
--
-- Idempotente: se puede correr más de una vez.
-- ============================================================
create table if not exists push_subscriptions (
  endpoint text primary key,
  user_id uuid not null,
  p256dh text not null,
  auth text not null,
  -- Último día avisado: evita repetir si el aviso diario corre dos veces.
  last_sent_on date,
  created_at timestamptz not null default now()
);
alter table push_subscriptions enable row level security;
