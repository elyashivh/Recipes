-- Tests the schema's access rules on a plain local PostgreSQL (not run in production).
-- Usage: see scripts/test-db.sh. Fails loudly (ON_ERROR_STOP) on the first broken rule.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null

-- ---- stand-in for Supabase's auth schema and roles ----
create role anon nologin;
create role authenticated nologin;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select jsonb_build_object('email', current_setting('request.jwt.claim.email', true)) $$;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'admin@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carol@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'stranger@example.com');

\ir schema.sql

-- helper: act as a user
create function pg_temp.as_user(u text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || u, false),
         set_config('request.jwt.claim.email', u || '@example.com', false);
$$;
-- helper: assert
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', what; end if;
  raise notice 'ok: %', what;
end $$;
-- helper: expect an error
create function pg_temp.fails(stmt text, what text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    raise notice 'ok: % (refused: %)', what, sqlerrm;
    return;
  end;
  raise exception 'FAILED (was allowed): %', what;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;

-- ---- 1. first sign-in creates the family ----
select pg_temp.as_user('a');
select pg_temp.ok((public.family_status() ->> 'family_exists')::boolean = false, 'no family before setup');
select public.create_family('אבא', 'משפחת כהן');
select pg_temp.ok(public.my_role() = 'admin', 'first person becomes admin');
select pg_temp.ok((select name from public.family) = 'משפחת כהן', 'family name set');
select pg_temp.fails($$ select invite_code from public.family $$, 'invite code not readable directly');

-- ---- 2. joining ----
select pg_temp.as_user('b');
select pg_temp.fails($$ select public.create_family('x', 'y') $$, 'second create_family refused');
select pg_temp.ok((select count(*) from public.recipes) = 0 and (select count(*) from public.categories) = 0, 'outsider sees nothing');
select pg_temp.fails($$ select public.join_family('WRONG1', 'בוב') $$, 'wrong code refused');
select pg_temp.fails($$ select public.invite_code() $$, 'outsider cannot read code');
reset role;
select set_config('test.code', (select invite_code from public.family), false);
set role authenticated;
select public.join_family(lower(current_setting('test.code')), 'בוב');
select pg_temp.ok(public.my_role() = 'member', 'joined as member (code is case-insensitive)');
select pg_temp.ok((select count(*) from public.categories) = 10, 'member sees 10 default categories');

select pg_temp.as_user('c');
select public.join_family(current_setting('test.code'), 'כרמל');

-- ---- 3. recipes ----
select pg_temp.as_user('b');
insert into public.recipes (title, category_id, ingredients, steps)
  values ('עוגה של בוב', 7, '[{"qty":2,"unit":"כוס","name":"קמח"}]', '[{"text":"לאפות"}]');
select pg_temp.ok((select created_by from public.recipes where title = 'עוגה של בוב') = auth.uid(), 'recipe author is set automatically');
select pg_temp.fails($$ insert into public.recipes (title, category_id, ingredients, steps, created_by)
  values ('x', 1, '[{"name":"a"}]', '[{"text":"b"}]', '00000000-0000-0000-0000-00000000000a') $$, 'cannot add a recipe in someone else''s name');
select pg_temp.fails($$ update public.recipes set view_count = 999 $$, 'cannot fake view counts');
select pg_temp.fails($$ insert into public.recipes (title, category_id, ingredients, steps) values ('x', 1, '[]', '[{"text":"b"}]') $$, 'recipe needs an ingredient');
select pg_temp.fails($$ insert into public.recipes (title, category_id, ingredients, steps) values (repeat('א', 81), 1, '[{"name":"a"}]', '[{"text":"b"}]') $$, 'title limited to 80 characters');

select pg_temp.as_user('c');
update public.recipes set title = 'נפרץ' where title = 'עוגה של בוב';
delete from public.recipes where title = 'עוגה של בוב';
select pg_temp.ok((select count(*) from public.recipes where title = 'עוגה של בוב') = 1, 'others cannot edit or delete my recipe');
select public.bump_view((select id from public.recipes limit 1));
select pg_temp.ok((select view_count from public.recipes limit 1) = 1, 'opening counts a view');

select pg_temp.as_user('a');
update public.recipes set title = 'נפרץ' where title = 'עוגה של בוב';
select pg_temp.ok((select count(*) from public.recipes where title = 'נפרץ') = 0, 'admin also cannot edit others'' recipes');

select pg_temp.as_user('b');
update public.recipes set title = 'עוגה מעודכנת' where title = 'עוגה של בוב';
select pg_temp.ok((select count(*) from public.recipes where title = 'עוגה מעודכנת') = 1, 'author edits own recipe');

-- ---- 4. roles ----
select pg_temp.fails($$ update public.members set role = 'admin' where user_id = auth.uid() $$, 'member cannot promote self');
update public.members set role = 'viewer' where display_name = 'כרמל';
select pg_temp.as_user('c');
select pg_temp.ok(public.my_role() = 'member', 'member cannot change others'' roles');
update public.members set display_name = 'כרמלה' where user_id = auth.uid();
select pg_temp.ok((select display_name from public.members where user_id = auth.uid()) = 'כרמלה', 'rename self');

select pg_temp.as_user('a');
update public.members set role = 'viewer' where display_name = 'כרמלה';
select pg_temp.as_user('c');
select pg_temp.ok(public.my_role() = 'viewer', 'admin made carol a viewer');
select pg_temp.fails($$ insert into public.recipes (title, category_id, ingredients, steps) values ('x', 1, '[{"name":"a"}]', '[{"text":"b"}]') $$, 'viewer cannot add recipes');
select pg_temp.ok((select count(*) from public.recipes) = 1, 'viewer can read recipes');

select pg_temp.as_user('a');
select pg_temp.fails($$ update public.members set role = 'member' where user_id = auth.uid() $$, 'last admin cannot step down');
select pg_temp.ok(public.new_invite_code() <> current_setting('test.code'), 'admin can replace the invite code');

-- ---- 5. categories ----
select pg_temp.as_user('b');
select pg_temp.fails($$ insert into public.categories (name) values ('חדש') $$, 'member cannot add categories');
select pg_temp.fails($$ select public.delete_category(7, 6) $$, 'member cannot delete categories');
select pg_temp.as_user('a');
insert into public.categories (name, icon, sort) values ('לשבת', '🕯️', 11);
select pg_temp.fails($$ select public.delete_category(7, 7) $$, 'delete needs a different replacement');
select public.delete_category(7, 6);
select pg_temp.ok((select category_id from public.recipes limit 1) = 6, 'recipes moved to replacement category');
select pg_temp.ok((select count(*) from public.categories where id = 7) = 0, 'category deleted');

-- ---- 6. signed-out visitors ----
reset role;
set role anon;
select pg_temp.ok(public.ping() = 1, 'keep-alive ping works without signing in');
select pg_temp.fails($$ select count(*) from public.recipes $$, 'signed-out visitor cannot read recipes');
select pg_temp.fails($$ select public.family_status() $$, 'signed-out visitor cannot call family actions');
reset role;
set role authenticated;
select pg_temp.as_user('a');

-- ---- 7. removal ----
delete from public.members where display_name = 'כרמלה';
select pg_temp.as_user('c');
select pg_temp.ok((select count(*) from public.recipes) = 0, 'removed member loses access');

reset role;
\echo 'All database tests passed.'
