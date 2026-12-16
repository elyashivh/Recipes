-- Tests the schema's access rules on a plain local PostgreSQL (not run in production).
-- Usage: see scripts/test-db.sh. Fails loudly (ON_ERROR_STOP) on the first broken rule.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null

-- ---- stand-in for Supabase's auth schema and roles ----
create role anon nologin;
create role authenticated nologin;
create schema auth;
create schema extensions;
create extension pgcrypto schema extensions;
create table auth.users (
  id uuid primary key, email text, instance_id uuid, aud text, role text, encrypted_password text,
  email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
  created_at timestamptz, updated_at timestamptz,
  confirmation_token text, email_change text, email_change_token_new text, recovery_token text
);
create table auth.identities (
  id uuid primary key default gen_random_uuid(), provider_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade, identity_data jsonb not null,
  provider text not null, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz
);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select jsonb_build_object('email', current_setting('request.jwt.claim.email', true)) $$;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bob@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'carol@example.com'),
  ('00000000-0000-0000-0000-00000000000d', 'stranger@example.com');

\ir schema.sql
\ir 002-family-logins.sql
\ir 003-family-link.sql
\ir 004-reserved-names.sql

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

-- ---- 2. joining: the admin sets the names in advance ----
select pg_temp.fails($$ select public.reserve_name('אבא', 'member') $$, 'name already in the family refused');
select pg_temp.fails($$ select public.reserve_name('כרמל', 'admin') $$, 'link names join as member or viewer only');
select pg_temp.fails($$ select public.reserve_name('   ', 'member') $$, 'empty name refused');
select public.reserve_name('  בוב  ', 'member');
select public.reserve_name('כרמל', 'member');
select public.reserve_name('Dana', 'viewer');
select pg_temp.fails($$ select public.reserve_name('בוב', 'member') $$, 'reserved names are unique');
select pg_temp.fails($$ select public.reserve_name('DANA', 'member') $$, 'uniqueness ignores English capitals');
select pg_temp.ok((select count(*) from public.reserved_names_list()) = 3, 'admin sees 3 waiting names');
select pg_temp.ok((select name from public.reserved_names_list() where role = 'viewer') = 'Dana', 'name kept as the admin wrote it');
select pg_temp.fails($$ select * from public.reserved_names $$, 'waiting names not readable directly');

select pg_temp.as_user('b');
select pg_temp.fails($$ select public.reserve_name('זר', 'member') $$, 'outsider cannot add names');
select pg_temp.fails($$ select * from public.reserved_names_list() $$, 'outsider cannot list names');
select pg_temp.fails($$ select public.create_family('x', 'y') $$, 'second create_family refused');
select pg_temp.ok((select count(*) from public.recipes) = 0 and (select count(*) from public.categories) = 0, 'outsider sees nothing');
select pg_temp.ok(public.join_family('WRONG1', 'בוב') = false, 'wrong code refused');
select pg_temp.ok(public.join_family_by_name('WRONG1', 'בוב') = 'wrong_code', 'wrong code reported as such');
select pg_temp.ok(public.my_role() is null, 'wrong code does not let you in');
select pg_temp.fails($$ select public.invite_code() $$, 'outsider cannot read code');
reset role;
select set_config('test.code', (select invite_code from public.family), false);
set role authenticated;
select pg_temp.ok(public.join_family_by_name(current_setting('test.code'), 'בובי') = 'wrong_name', 'name not on the list refused');
select pg_temp.ok(public.my_role() is null, 'wrong name does not let you in');
select pg_temp.ok(public.join_family_by_name(lower(current_setting('test.code')), ' בוב ') = 'ok', 'reserved name lets you in');
select pg_temp.ok(public.my_role() = 'member', 'joined as member (code is case-insensitive)');
select pg_temp.ok((select display_name from public.members where user_id = auth.uid()) = 'בוב', 'joined with the name the admin wrote');
select pg_temp.ok((select count(*) from public.categories) = 10, 'member sees 10 default categories');

select pg_temp.as_user('c');
select pg_temp.ok(public.join_family_by_name(current_setting('test.code'), 'בוב') = 'wrong_name', 'a name works only once');
select pg_temp.ok(public.join_family(current_setting('test.code'), 'כרמל'), 'joined with the right code (older call)');
select pg_temp.ok(public.join_family('WRONG1', 'כרמל'), 'already a member: true even with an old code');
select pg_temp.as_user('a');
select pg_temp.ok((select count(*) from public.reserved_names_list()) = 1, 'claimed names leave the list');
select public.unreserve_name((select id from public.reserved_names_list() where name = 'Dana'));
select pg_temp.ok((select count(*) from public.reserved_names_list()) = 0, 'admin takes a name off the list');

-- ---- 2b. guessing the family code is limited ----
select public.reserve_name('זר', 'member');
select pg_temp.as_user('d');
select public.join_family('WRONG' || n, 'זר') from generate_series(1, 3) n;
select public.join_family_by_name(current_setting('test.code'), 'לא ברשימה' || n) from generate_series(1, 2) n;
select pg_temp.fails($$ select public.join_family(current_setting('test.code'), 'זר') $$, 'after 5 wrong codes or names even the right ones are refused');
select pg_temp.ok(public.my_role() is null, 'guesser stays outside');
select pg_temp.fails($$ select * from public.join_attempts $$, 'attempt counter is not readable');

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

-- ---- 5b. name-and-password family logins ----
select pg_temp.as_user('b');
select pg_temp.fails($$ select public.create_family_user('u' || repeat('a', 32) || '@family.invalid', 'סבא', 'סבא', 'secret1', 'member') $$, 'member cannot create logins');
select pg_temp.fails($$ select public._create_login('x@family.invalid', 'secret1') $$, 'internal account function not callable');
select pg_temp.as_user('a');
select pg_temp.fails($$ select public.create_family_user('grandpa@gmail.com', 'סבא', 'סבא', 'secret1', 'member') $$, 'only internal addresses accepted');
select pg_temp.fails($$ select public.create_family_user('u' || repeat('a', 32) || '@family.invalid', 'סבא', 'סבא', '123', 'member') $$, 'password needs 6+ characters');
select set_config('test.grandpa', public.create_family_user('u' || repeat('a', 32) || '@family.invalid', 'סבא', 'סבא יוסף', 'secret1', 'viewer')::text, false);
reset role;
select pg_temp.ok((select encrypted_password = extensions.crypt('secret1', encrypted_password) from auth.users where id = current_setting('test.grandpa')::uuid), 'account created with hashed password');
select pg_temp.ok((select count(*) from auth.identities where user_id = current_setting('test.grandpa')::uuid) = 1, 'sign-in identity created');
set role authenticated;
select pg_temp.ok((select role from public.members where login_name = 'סבא') = 'viewer' and (select display_name from public.members where login_name = 'סבא') = 'סבא יוסף', 'member row with role and names');
select pg_temp.fails($$ select public.create_family_user('u' || repeat('b', 32) || '@family.invalid', 'סבא', 'אחר', 'secret1', 'member') $$, 'login names are unique');
select public.set_family_user_password(current_setting('test.grandpa')::uuid, 'newpass9');
reset role;
select pg_temp.ok((select encrypted_password = extensions.crypt('newpass9', encrypted_password) from auth.users where id = current_setting('test.grandpa')::uuid), 'admin reset the password');
set role authenticated;
select pg_temp.as_user('a');
select pg_temp.fails($$ select public.set_family_user_password('00000000-0000-0000-0000-00000000000b', 'newpass9') $$, 'cannot reset passwords of email accounts');
select pg_temp.fails($$ select public.remove_member(auth.uid()) $$, 'admin cannot remove self');
select public.remove_member(current_setting('test.grandpa')::uuid);
reset role;
select pg_temp.ok(not exists (select 1 from auth.users where id = current_setting('test.grandpa')::uuid), 'removing a name login deletes the account');
set role authenticated;
select pg_temp.as_user('a');

-- ---- 5c. letting a link member back in ----
reset role;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', null), ('00000000-0000-0000-0000-0000000000e2', null);
set role authenticated;
select pg_temp.as_user('a');
select public.reserve_name('דוד משה', 'member');
select set_config('test.code', public.invite_code(), false); -- replaced in section 4
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false), set_config('request.jwt.claim.email', '', false);
select pg_temp.ok(public.join_family_by_name(current_setting('test.code'), 'דוד משה') = 'ok', 'link member joins');
insert into public.recipes (title, category_id, ingredients, steps) values ('המרק של משה', 3, '[{"name":"מים"}]', '[{"text":"מבשלים"}]');
select pg_temp.as_user('b');
select pg_temp.fails($$ select public.let_back_in('00000000-0000-0000-0000-0000000000e1') $$, 'member cannot let people back in');
select pg_temp.as_user('a');
select pg_temp.fails($$ select public.let_back_in('00000000-0000-0000-0000-00000000000b') $$, 'only for people who came in with the link');
select pg_temp.fails($$ select public.let_back_in(auth.uid()) $$, 'not for yourself');
select public.let_back_in('00000000-0000-0000-0000-0000000000e1');
select pg_temp.ok(not exists (select 1 from public.members where user_id = '00000000-0000-0000-0000-0000000000e1'), 'old sign-in is out of the family');
select pg_temp.ok((select previous_user from public.reserved_names_list() where name = 'דוד משה') = '00000000-0000-0000-0000-0000000000e1', 'name back on the list');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', false), set_config('request.jwt.claim.email', '', false);
select pg_temp.ok(public.join_family_by_name(current_setting('test.code'), 'דוד משה') = 'ok', 'comes back with the same name');
select pg_temp.ok((select created_by from public.recipes where title = 'המרק של משה') = '00000000-0000-0000-0000-0000000000e2', 'recipes moved to the new sign-in');
update public.recipes set tips = 'עם הרבה אהבה' where title = 'המרק של משה';
select pg_temp.ok((select tips from public.recipes where title = 'המרק של משה') = 'עם הרבה אהבה', 'can edit own recipe again');
select pg_temp.as_user('a');

-- ---- 6. signed-out visitors ----
reset role;
set role anon;
select pg_temp.ok(public.ping() = 1, 'keep-alive ping works without signing in');
select pg_temp.fails($$ select count(*) from public.recipes $$, 'signed-out visitor cannot read recipes');
select pg_temp.fails($$ select public.family_status() $$, 'signed-out visitor cannot call family actions');
select pg_temp.fails($$ select public.join_family_by_name('ABC234', 'x') $$, 'signed-out visitor cannot join');
reset role;
set role authenticated;
select pg_temp.as_user('a');

-- ---- 7. removal ----
delete from public.members where display_name = 'כרמלה';
select pg_temp.as_user('c');
select pg_temp.ok((select count(*) from public.recipes) = 0, 'removed member loses access');

reset role;
\echo 'All database tests passed.'
