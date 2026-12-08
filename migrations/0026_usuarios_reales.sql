-- ============================================================
-- 0026_usuarios_reales.sql
-- Paso a usuarios reales (Supabase Auth). Hasta acá la app usaba la anon
-- key sin sesión y un user_id fijo (00000000-0000-0000-0000-000000000001),
-- con RLS apagado en casi todas las tablas.
--
-- Correr DESPUÉS de:
--   1) desplegar el código con login real, y
--   2) crear tu cuenta (Authentication → Users → Add user, o "Crear cuenta"
--      en el login).
--
-- Antes de correrlo, poné tu email abajo, en v_email.
--
-- Hace dos cosas, en una sola transacción:
--   A) Pasa todas las filas del usuario fijo a tu cuenta (todas las tablas
--      de public que tienen user_id).
--   B) Activa RLS en esas tablas y deja una sola regla: cada usuario ve y
--      modifica sólo sus filas. En categories, además, todos ven las
--      predefinidas (user_id null), pero no las pueden modificar.
--
-- Se puede correr más de una vez: lo ya pasado no se vuelve a tocar y las
-- reglas se recrean.
-- ============================================================
do $$
declare
  v_email   text := 'TU_EMAIL_ACA';
  v_old     uuid := '00000000-0000-0000-0000-000000000001';
  v_new     uuid;
  t         record;
  p         record;
  n         bigint;
begin
  select id into v_new from auth.users where lower(email) = lower(trim(v_email));
  if v_new is null then
    raise exception 'No existe un usuario con el email %: crealo primero en Authentication → Users', v_email;
  end if;

  -- A) Datos del usuario fijo → tu cuenta.
  for t in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'user_id' and tb.table_type = 'BASE TABLE'
    order by c.table_name
  loop
    execute format('update public.%I set user_id = $1 where user_id = $2', t.table_name)
      using v_new, v_old;
    get diagnostics n = row_count;
    raise notice '%: % filas pasadas', t.table_name, n;
  end loop;

  -- B) RLS: cada uno lo suyo.
  for t in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'user_id' and tb.table_type = 'BASE TABLE'
  loop
    -- Fuera las reglas viejas (las de 0002 y las que haya creado el panel).
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t.table_name loop
      execute format('drop policy if exists %I on public.%I', p.policyname, t.table_name);
    end loop;

    execute format('alter table public.%I enable row level security', t.table_name);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())',
      t.table_name
    );
  end loop;

  -- Categorías predefinidas: visibles para todos.
  create policy "presets readable" on public.categories
    for select to authenticated using (user_id is null and is_preset);
end $$;

-- Verificación: tablas de public SIN RLS (debería quedar vacío o sólo
-- tablas sin user_id).
select tablename from pg_tables where schemaname = 'public' and not rowsecurity;
