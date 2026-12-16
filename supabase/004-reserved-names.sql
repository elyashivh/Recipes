-- 004: names the admin sets in advance for the family link.
-- Run once in the Supabase dashboard after 003-family-link.sql: SQL Editor → New query → paste → Run.
-- It changes no recipes and no members: it adds a list of names waiting for their first sign-in, and from now on
-- the family link lets someone in only with one of those names, typed as the admin wrote it.
--
-- How it works:
--   * The admin adds a name (and member/viewer) under פרופיל → הוספת בן/בת משפחה, and sends the family link.
--   * Opening the link, the person types that exact name (spaces at the ends, repeated spaces and English capitals
--     don't matter). They join with that name and role, and the name leaves the list, so it works only once.
--   * A name not on the list counts as a wrong try, like a wrong code: after 5, that browser needs a fresh link.
--   * "כניסה מחדש": for someone who entered with the link and lost it (cleared the browser, new phone), the admin
--     puts their name back on the list. When they type it again, their recipes move to the new sign-in.
-- People already in the family (link, name and password, or email) are not affected.

begin;

-- "  סבתא   רחל " and "סבתא רחל" are the same name; so are "Dana" and "dana".
create or replace function public.name_key(p_name text) returns text
language sql immutable as $$
  select lower(regexp_replace(btrim(normalize(coalesce(p_name, ''), NFC)), '\s+', ' ', 'g'));
$$;

create table if not exists public.reserved_names (
  id bigint generated always as identity primary key,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  role public.member_role not null default 'member' check (role in ('member', 'viewer')),
  previous_user uuid,  -- set by "כניסה מחדש": that person's recipes move to whoever claims the name
  created_at timestamptz not null default now()
);
create unique index if not exists reserved_names_name_key on public.reserved_names (public.name_key(name));
alter table public.reserved_names enable row level security; -- no policies: only the functions below use it
revoke all on public.reserved_names from public, anon, authenticated;

-- Is this name already someone's (in the family, or waiting)? Used to keep names unique.
create or replace function public._name_taken(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.reserved_names where public.name_key(name) = public.name_key(p_name))
      or exists (select 1 from public.members
                 where public.name_key(display_name) = public.name_key(p_name)
                    or public.name_key(login_name) = public.name_key(p_name));
$$;

-- Admin: add a name that can enter with the family link.
create or replace function public.reserve_name(p_name text, p_role public.member_role) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול להוסיף בני משפחה'; end if;
  if char_length(v_name) not between 1 and 40 then raise exception 'השם צריך להיות עד 40 תווים' using errcode = 'P0001'; end if;
  if coalesce(p_role, 'member') not in ('member', 'viewer') then
    raise exception 'מי שנכנס עם הקישור מצטרף כחבר/ת משפחה או כצופה. אפשר להפוך אותו למנהל אחרי שנכנס.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(4004);
  if public._name_taken(v_name) then raise exception 'כבר יש בן משפחה עם השם הזה' using errcode = 'P0001'; end if;
  insert into public.reserved_names (name, role) values (v_name, coalesce(p_role, 'member')) returning id into v_id;
  return v_id;
end $$;

-- Admin: the names still waiting for their first sign-in.
create or replace function public.reserved_names_list()
returns table (id bigint, name text, role public.member_role, previous_user uuid, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול לראות את הרשימה'; end if;
  return query select r.id, r.name, r.role, r.previous_user, r.created_at from public.reserved_names r order by r.created_at;
end $$;

-- Admin: take a waiting name off the list.
create or replace function public.unreserve_name(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול לשנות את הרשימה'; end if;
  delete from public.reserved_names where id = p_id;
end $$;

-- Admin: someone who entered with the link lost their sign-in. Their name goes back on the list, their old
-- sign-in stops working, and when they type the name again their recipes move to the new sign-in.
create or replace function public.let_back_in(p_user uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare m public.members; v_id bigint;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול לעשות את זה'; end if;
  if p_user = auth.uid() then raise exception 'אי אפשר לעשות את זה לעצמך' using errcode = 'P0001'; end if;
  select * into m from public.members where user_id = p_user;
  if not found then raise exception 'בן המשפחה לא נמצא' using errcode = 'P0001'; end if;
  if m.login_name is not null or m.email is not null then
    raise exception 'כניסה מחדש מתאימה רק למי שנכנס עם קישור המשפחה' using errcode = 'P0001';
  end if;
  if m.role not in ('member', 'viewer') then
    raise exception 'קודם משנים את התפקיד שלו/ה מ"מנהל"' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(4004);
  delete from public.members where user_id = p_user;
  insert into public.reserved_names (name, role, previous_user) values (m.display_name, m.role, p_user)
    returning id into v_id;
  return v_id;
end $$;

-- Entering with the family link: the code from the link, and one of the waiting names.
-- Returns 'ok', 'wrong_code' or 'wrong_name' (an error would also undo the counting of wrong tries).
create or replace function public.join_family_by_name(p_code text, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare v_failures int; r public.reserved_names;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if public.is_member() then return 'ok'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 40 then
    raise exception 'כתבו את השם שקיבלתם ממנהל/ת המשפחה' using errcode = 'P0001';
  end if;
  select failures into v_failures from public.join_attempts where user_id = auth.uid();
  if coalesce(v_failures, 0) >= 5 then
    raise exception 'יותר מדי ניסיונות שגויים. בקשו קישור חדש ממנהל/ת המשפחה.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.family where invite_code = upper(btrim(coalesce(p_code, '')))) then
    insert into public.join_attempts (user_id, failures) values (auth.uid(), 1)
      on conflict (user_id) do update set failures = public.join_attempts.failures + 1, last_at = now();
    return 'wrong_code';
  end if;
  select * into r from public.reserved_names where public.name_key(name) = public.name_key(p_name) for update;
  if not found then
    insert into public.join_attempts (user_id, failures) values (auth.uid(), 1)
      on conflict (user_id) do update set failures = public.join_attempts.failures + 1, last_at = now();
    return 'wrong_name';
  end if;
  insert into public.members (user_id, display_name, email, role)
    values (auth.uid(), r.name, nullif(auth.jwt() ->> 'email', ''), r.role);
  if r.previous_user is not null then
    update public.recipes set created_by = auth.uid() where created_by = r.previous_user;
  end if;
  delete from public.reserved_names where id = r.id;
  delete from public.join_attempts where user_id = auth.uid();
  return 'ok';
end $$;

-- The older call (used by the app before this change) follows the same rule: no free names any more.
create or replace function public.join_family(p_code text, p_display_name text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  return public.join_family_by_name(p_code, p_display_name) = 'ok';
end $$;

revoke execute on function public._name_taken(text) from public, anon, authenticated;
revoke execute on function public.reserve_name(text, public.member_role), public.reserved_names_list(),
  public.unreserve_name(bigint), public.let_back_in(uuid), public.join_family_by_name(text, text),
  public.join_family(text, text) from public, anon;
grant execute on function public.reserve_name(text, public.member_role), public.reserved_names_list(),
  public.unreserve_name(bigint), public.let_back_in(uuid), public.join_family_by_name(text, text),
  public.join_family(text, text), public.name_key(text) to authenticated;

commit;
