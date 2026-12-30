-- ============================================================================
-- Fecha o acesso: só conta criada por administrador entra, e ninguém se promove.
--
-- Rodar DEPOIS de 20260803120000_admin_flag_app_metadata.sql.
--
-- ANTES de rodar as duas, confira quem existe. Conta de estranho tem que sair antes,
-- senão o preenchimento abaixo dá acesso a ela:
--
--   select u.email, u.created_at, u.raw_user_meta_data->>'control' as controle_meta,
--          p.control as controle_perfil
--   from auth.users u left join public.user_profiles p on p.id = u.id
--   order by u.created_at desc;
--
-- ENSAIO: troque o `commit;` final por `rollback;` para testar sem mudar nada.
--
-- "Membro" = tem app_metadata.control. Só service_role e o SQL Editor escrevem ali.
-- Usuário criado pelo botão "Add user" do dashboard NÃO é membro: crie pelo sistema.
-- ============================================================================

begin;

-- ------------------------------------------------ 1. quem já existe vira membro
-- Quem ficou sem control na migration anterior entra como não-admin (menor privilégio).
update auth.users u
set raw_app_meta_data =
      coalesce(u.raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object(
           'control',
           coalesce(
             nullif((select p.control from public.user_profiles p where p.id = u.id), 'administrador'),
             'auxiliar'
           )
         )
where coalesce(u.raw_app_meta_data ->> 'control', '') = '';

create or replace function public.current_user_is_member()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() -> 'app_metadata' ->> 'control', '') <> '';
$$;

-- --------------------------------- 2. cadastro novo não escolhe o próprio cargo
-- Antes: control vinha de raw_user_meta_data, que quem se cadastra preenche.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username  text := coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1));
  v_full_name text := coalesce(new.raw_user_meta_data ->> 'full_name', v_username);
  v_control   text := coalesce(new.raw_app_meta_data ->> 'control', 'auxiliar');
begin
  insert into public.user_profiles (id, username, full_name, role, control)
  values (new.id, v_username, v_full_name,
          case when v_control = 'administrador' then 'admin' else 'operator' end,
          v_control)
  on conflict (id) do nothing;
  return new;
end $$;

-- ------------------------------------- 3. ninguém muda o próprio cargo ou login
-- A policy de UPDATE deixa o usuário editar a própria linha (nome, foto). Sem esta
-- trava ele também edita control/role/username. auth.uid() nulo = service_role,
-- SQL Editor ou o próprio Auth.
create or replace function public.guard_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and not public.current_user_is_admin()
     and (new.id, new.username, new.role, new.control)
         is distinct from (old.id, old.username, old.role, old.control)
  then
    raise exception 'Apenas administradores alteram usuário, cargo ou permissão';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_profile_fields on public.user_profiles;
create trigger trg_guard_profile_fields
  before update on public.user_profiles
  for each row execute function public.guard_profile_fields();

-- ------------------------------------------------- 4. dados: só para membros
drop policy if exists "Leitura autenticada — system_data" on public.system_data;
drop policy if exists "Escrita autenticada — system_data" on public.system_data;
drop policy if exists "Membros — system_data" on public.system_data;
create policy "Membros — system_data" on public.system_data
  for all to authenticated
  using (public.current_user_is_member())
  with check (public.current_user_is_member());

-- ------------------------------------------------------------- 5. auditoria
drop policy if exists "Leitura admin — audit_log" on public.audit_log;
create policy "Leitura admin — audit_log" on public.audit_log
  for select to authenticated
  using (public.current_user_is_admin());

drop policy if exists "Insert autenticado — audit_log" on public.audit_log;
create policy "Insert autenticado — audit_log" on public.audit_log
  for insert to authenticated
  with check (public.current_user_is_member() and actor_id = auth.uid());

-- ------------------------- 6. biblioteca Python: membro lista, admin altera
drop policy if exists "Leitura autenticada (listing) — python-library" on storage.objects;
create policy "Leitura autenticada (listing) — python-library" on storage.objects
  for select to authenticated
  using (bucket_id = 'python-library' and public.current_user_is_member());

drop policy if exists "Escrita autenticada — python-library" on storage.objects;
create policy "Escrita autenticada — python-library" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'python-library' and public.current_user_is_admin());

drop policy if exists "Update autenticado — python-library" on storage.objects;
create policy "Update autenticado — python-library" on storage.objects
  for update to authenticated
  using (bucket_id = 'python-library' and public.current_user_is_admin());

drop policy if exists "Delete autenticado — python-library" on storage.objects;
create policy "Delete autenticado — python-library" on storage.objects
  for delete to authenticated
  using (bucket_id = 'python-library' and public.current_user_is_admin());

-- ------------------------------------------------ 7. trava: tem que sobrar admin
do $$
begin
  if not exists (select 1 from auth.users where raw_app_meta_data ->> 'control' = 'administrador') then
    raise exception 'Nenhum administrador em app_metadata. Rode antes a migration 20260803120000.';
  end if;
end $$;

commit;
