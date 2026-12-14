-- ============================================================
-- 0032_inversiones_color_tipo.sql
-- Inversiones: cada una guarda su color (de la paleta del mosaico) y su
-- tipo (banco / broker / efectivo / otro, que define el ícono). Antes el
-- color salía de la posición en el mosaico y cambiaba al reordenarse.
--
-- Migración única de las que ya existen (sólo las que todavía no tienen
-- color, así que se puede correr más de una vez):
--   · color: según el orden actual del mosaico (monto en pesos, de mayor a
--     menor, con el tipo de cambio vigente), recorriendo la paleta.
--   · tipo: deducido del nombre.
-- ============================================================
alter table investments
  add column if not exists color text
    check (color in ('blue', 'violet', 'amber', 'lilac', 'green'));
alter table investments
  add column if not exists kind text not null default 'other'
    check (kind in ('bank', 'broker', 'cash', 'other'));

with rate as (
  select distinct on (user_id) user_id, rate
  from exchange_rate_history
  order by user_id, created_at desc
),
ranked as (
  select
    i.id,
    i.name,
    row_number() over (
      partition by i.user_id
      order by
        case when i.currency = 'USD' and r.rate is not null then i.amount * r.rate else i.amount end desc,
        i.sort_order,
        i.created_at
    ) - 1 as pos
  from investments i
  left join rate r on r.user_id = i.user_id
  where i.color is null
)
update investments i
set
  color = (array['blue', 'violet', 'amber', 'lilac', 'green'])[(ranked.pos % 5) + 1],
  kind = case
    when ranked.name ilike '%macro%' or ranked.name ilike '%banco%' then 'bank'
    when ranked.name ilike '%balanz%' or ranked.name ~* '\miol\M' then 'broker'
    when ranked.name ilike '%guardado%' then 'cash'
    else 'other'
  end
from ranked
where i.id = ranked.id;

-- Igual que el resto: sin RLS.
alter table investments disable row level security;
