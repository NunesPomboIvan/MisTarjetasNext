-- ============================================================
-- 0024_subcategorias.sql
-- Subcategorías: una categoría puede tener una madre (un solo nivel).
-- Ej. Transporte → Combustible, Seguro, Patente.
-- 1) categories.parent_id: la madre. Al borrar la madre se borran sus
--    subcategorías (y los consumos que las usaban quedan sin categoría).
-- 2) El nombre pasa a ser único dentro de la misma madre (así "Seguro"
--    puede estar en Transporte y en Hogar), sin distinguir mayúsculas.
-- 3) Subcategorías predefinidas para Transporte.
-- Idempotente: se puede correr más de una vez.
-- ============================================================
alter table categories add column if not exists parent_id uuid references categories(id) on delete cascade;
create index if not exists categories_parent_idx on categories (parent_id);

-- Unicidad: antes (user_id, name) para todo el usuario; ahora por madre.
alter table categories drop constraint if exists categories_user_id_name_key;
create unique index if not exists categories_user_parent_name_key
  on categories (
    user_id,
    coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid),
    lower(name)
  );

-- Subcategorías predefinidas (globales) de Transporte.
insert into categories (user_id, name, emoji, color_bg, color_text, is_preset, parent_id)
select null, s.name, s.emoji, p.color_bg, p.color_text, true, p.id
from categories p
cross join (values
  ('Combustible', '⛽'),
  ('Seguro',      '🛡️'),
  ('Patente',     '🧾'),
  ('Peajes',      '🛣️'),
  ('Estacionamiento', '🅿️'),
  ('Service',     '🔧')
) as s(name, emoji)
where p.user_id is null and p.is_preset and p.name = 'Transporte' and p.parent_id is null
  and not exists (
    select 1 from categories c
    where c.user_id is null and c.parent_id = p.id and lower(c.name) = lower(s.name)
  );
