-- ספר המתכונים המשפחתי — Supabase schema
-- Run once in the Supabase dashboard: SQL Editor → New query → paste this file → Run.
-- Everything is private to family members (row level security); nothing is public.

-- ---------- types ----------
create type public.member_role as enum ('admin', 'member', 'viewer');
create type public.recipe_difficulty as enum ('easy', 'medium', 'hard');

-- ---------- family (exactly one row) ----------
create or replace function public.gen_invite_code() returns text
language sql volatile as $$
  -- 6 characters, no look-alikes (0/O, 1/I/L)
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 6);
$$;

create table public.family (
  id int primary key default 1 check (id = 1),
  name text not null default 'המשפחה שלנו' check (char_length(btrim(name)) between 1 and 60),
  invite_code text not null default public.gen_invite_code(),
  created_at timestamptz not null default now()
);
insert into public.family default values;

-- ---------- members ----------
create table public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  email text,
  role public.member_role not null default 'member',
  joined_at timestamptz not null default now()
);

-- Helpers used by the access rules. SECURITY DEFINER so they can read members without recursion.
create or replace function public.my_role() returns public.member_role
language sql stable security definer set search_path = public as $$
  select role from public.members where user_id = auth.uid();
$$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where user_id = auth.uid());
$$;

create or replace function public.can_write() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('admin', 'member'), false);
$$;

-- The family must always keep at least one admin.
create or replace function public.keep_an_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.members) and not exists (select 1 from public.members where role = 'admin') then
    raise exception 'המשפחה חייבת להישאר עם מנהל אחד לפחות' using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger members_keep_admin after update or delete on public.members
  for each statement execute function public.keep_an_admin();

-- ---------- categories ----------
create table public.categories (
  id bigint generated always as identity primary key,
  name text not null unique check (char_length(btrim(name)) between 1 and 40),
  icon text not null default '🍽️' check (char_length(icon) between 1 and 16),
  color text not null default '#b4532a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort int not null default 0,
  hidden boolean not null default false
);

insert into public.categories (name, icon, color, sort) values
  ('עוף ובשר', '🍗', '#c0392b', 1),
  ('דגים', '🐟', '#2e86c1', 2),
  ('מרקים', '🍲', '#d35400', 3),
  ('סלטים', '🥗', '#27ae60', 4),
  ('תוספות', '🍚', '#b7950b', 5),
  ('קינוחים', '🍮', '#8e44ad', 6),
  ('אפייה', '🥐', '#a0522d', 7),
  ('מנות פתיחה וממרחים', '🥙', '#16a085', 8),
  ('מנות חלביות וצמחוניות', '🧀', '#d4ac0d', 9),
  ('משקאות', '🍹', '#e74c8b', 10);

-- ---------- recipes ----------
-- Ingredients and steps are ordered JSON arrays inside the recipe, so a recipe is saved in one step.
--   ingredients: [{"group":"לבצק"} | {"qty":2,"unit":"כוס","name":"קמח","note":"מנופה"}]
--   steps:       [{"text":"...","timer":40}]
create table public.recipes (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  category_id bigint not null references public.categories (id),
  secondary_category_id bigint references public.categories (id),
  description text check (char_length(description) <= 1000),
  source text check (char_length(source) <= 80),
  prep_minutes int check (prep_minutes between 0 and 100000),
  cook_minutes int check (cook_minutes between 0 and 100000),
  servings int check (servings between 1 and 1000),
  difficulty public.recipe_difficulty,
  tags text[] not null default '{}' check (cardinality(tags) <= 20),
  ingredients jsonb not null check (jsonb_typeof(ingredients) = 'array' and jsonb_array_length(ingredients) between 1 and 200),
  steps jsonb not null check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) between 1 and 100),
  tips text check (char_length(tips) <= 4000),
  view_count int not null default 0,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (secondary_category_id is null or secondary_category_id <> category_id)
);
create index recipes_category_idx on public.recipes (category_id);
create index recipes_created_idx on public.recipes (created_at desc);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger recipes_touch before update on public.recipes
  for each row execute function public.touch_updated_at();

-- ---------- access rules ----------
alter table public.family enable row level security;
alter table public.members enable row level security;
alter table public.categories enable row level security;
alter table public.recipes enable row level security;

revoke all on public.family, public.members, public.categories, public.recipes from anon, authenticated;

-- family: members read the name; only admins rename. The invite code is never readable directly.
grant select (id, name, created_at) on public.family to authenticated;
grant update (name) on public.family to authenticated;
create policy family_read on public.family for select to authenticated using (public.is_member());
create policy family_rename on public.family for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- members: everyone in the family sees everyone; you rename yourself; admins change roles and remove people.
grant select on public.members to authenticated;
grant update (display_name, role) on public.members to authenticated;
grant delete on public.members to authenticated;
create policy members_read on public.members for select to authenticated using (public.is_member());
create policy members_update_self on public.members for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and role = public.my_role());
create policy members_update_admin on public.members for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
create policy members_remove on public.members for delete to authenticated
  using (public.my_role() = 'admin' and user_id <> auth.uid());

-- categories: everyone reads; admins add and edit (deleting goes through delete_category below).
grant select on public.categories to authenticated;
grant insert (name, icon, color, sort, hidden), update (name, icon, color, sort, hidden) on public.categories to authenticated;
create policy categories_read on public.categories for select to authenticated using (public.is_member());
create policy categories_add on public.categories for insert to authenticated with check (public.my_role() = 'admin');
create policy categories_edit on public.categories for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- recipes: everyone reads; members and admins add; each person edits and deletes only their own.
grant select on public.recipes to authenticated;
grant insert (title, category_id, secondary_category_id, description, source, prep_minutes, cook_minutes,
              servings, difficulty, tags, ingredients, steps, tips)
  on public.recipes to authenticated;
grant update (title, category_id, secondary_category_id, description, source, prep_minutes, cook_minutes,
              servings, difficulty, tags, ingredients, steps, tips)
  on public.recipes to authenticated;
grant delete on public.recipes to authenticated;
create policy recipes_read on public.recipes for select to authenticated using (public.is_member());
create policy recipes_add on public.recipes for insert to authenticated
  with check (public.can_write() and created_by = auth.uid());
create policy recipes_edit on public.recipes for update to authenticated
  using (public.can_write() and created_by = auth.uid())
  with check (public.can_write() and created_by = auth.uid());
create policy recipes_delete on public.recipes for delete to authenticated
  using (public.can_write() and created_by = auth.uid());

-- ---------- actions the app calls ----------
-- Where the signed-in person stands: does a family exist yet, and are they in it?
create or replace function public.family_status() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'family_exists', exists (select 1 from public.members),
    'role', public.my_role()
  );
$$;

-- First person ever: creates the family and becomes its admin.
create or replace function public.create_family(p_display_name text, p_family_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform pg_advisory_xact_lock(42);
  if exists (select 1 from public.members) then
    raise exception 'המשפחה כבר קיימת. בקשו קוד הצטרפות ממנהל המשפחה.' using errcode = 'P0001';
  end if;
  insert into public.members (user_id, display_name, email, role)
    values (auth.uid(), btrim(p_display_name), auth.jwt() ->> 'email', 'admin');
  update public.family set name = coalesce(nullif(btrim(p_family_name), ''), name) where id = 1;
end $$;

-- Everyone else: joins with the family code (from the invite link or typed in).
create or replace function public.join_family(p_code text, p_display_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if public.is_member() then return; end if;
  if not exists (select 1 from public.family where invite_code = upper(btrim(p_code))) then
    raise exception 'קוד המשפחה שגוי' using errcode = 'P0001';
  end if;
  insert into public.members (user_id, display_name, email, role)
    values (auth.uid(), btrim(p_display_name), auth.jwt() ->> 'email', 'member');
end $$;

create or replace function public.invite_code() returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול לראות את קוד ההזמנה'; end if;
  return (select invite_code from public.family);
end $$;

-- Makes old invite links stop working.
create or replace function public.new_invite_code() returns text
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול להחליף את קוד ההזמנה'; end if;
  update public.family set invite_code = public.gen_invite_code() where id = 1 returning invite_code into v;
  return v;
end $$;

-- Deleting a category moves its recipes to another one first; recipes are never deleted with it.
create or replace function public.delete_category(p_id bigint, p_replacement bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול למחוק קטגוריות'; end if;
  if p_replacement is null or p_replacement = p_id or not exists (select 1 from public.categories where id = p_replacement) then
    raise exception 'צריך לבחור קטגוריה אחרת למתכונים' using errcode = 'P0001';
  end if;
  update public.recipes set secondary_category_id = null
    where secondary_category_id = p_id or (category_id = p_id and secondary_category_id = p_replacement);
  update public.recipes set category_id = p_replacement where category_id = p_id;
  delete from public.categories where id = p_id;
end $$;

-- Counts opens for the "popular" sort.
create or replace function public.bump_view(p_recipe uuid) returns void
language sql security definer set search_path = public as $$
  update public.recipes set view_count = view_count + 1 where id = p_recipe and public.is_member();
$$;

-- Called every few days by .github/workflows/keepalive.yml so the free project isn't paused for inactivity.
-- Returns nothing about the family.
create or replace function public.ping() returns int
language sql stable as $$ select 1 $$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.ping() to anon, authenticated;
grant execute on function public.family_status(), public.create_family(text, text), public.join_family(text, text),
  public.invite_code(), public.new_invite_code(), public.delete_category(bigint, bigint), public.bump_view(uuid),
  public.my_role(), public.is_member(), public.can_write()
  to authenticated;

-- ---------- live updates ----------
-- Lets open apps hear about new and edited recipes within seconds.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.recipes, public.categories, public.members;
  end if;
end $$;
