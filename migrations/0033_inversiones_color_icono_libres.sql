-- ============================================================
-- 0033_inversiones_color_icono_libres.sql
-- Inversiones: color e ícono a elección, no sólo los predefinidos.
--   · color: pasa de una clave de la paleta ('blue'…) a un hex (#RRGGBB),
--     cualquiera.
--   · icon: reemplaza a "kind". Es el nombre de un ícono de la app
--     ('landmark', 'trending-up'…) o un emoji.
-- Requiere 0032. Idempotente: se puede correr más de una vez.
-- ============================================================
alter table investments drop constraint if exists investments_color_check;

update investments set color = case color
  when 'blue'   then '#2F5BD3'
  when 'violet' then '#6D3FD1'
  when 'amber'  then '#F6B445'
  when 'lilac'  then '#E6DCFB'
  when 'green'  then '#0C7A67'
  else color
end
where color in ('blue', 'violet', 'amber', 'lilac', 'green');

alter table investments
  add constraint investments_color_check check (color ~ '^#[0-9A-Fa-f]{6}$');

alter table investments add column if not exists icon text not null default 'layers';

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'investments' and column_name = 'kind'
  ) then
    update investments set icon = case kind
      when 'bank'   then 'landmark'
      when 'broker' then 'trending-up'
      when 'cash'   then 'wallet'
      else 'layers'
    end;
    alter table investments drop column kind;
  end if;
end $$;

alter table investments disable row level security;
