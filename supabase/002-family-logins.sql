-- 002: family logins — the admin creates accounts with a name and password, so relatives don't need email sign-in.
-- Run after schema.sql (SQL Editor → New query → paste → Run). Safe to run again.
--
-- Supabase accounts need an email address, so each login name gets a made-up internal address
-- u<hash>@family.invalid (computed by the app from the name; ".invalid" can never receive mail).

alter table public.members add column if not exists login_name text
  check (login_name is null or char_length(btrim(login_name)) between 1 and 30);
create unique index if not exists members_login_name_key on public.members (lower(login_name));

-- Internal: creates the sign-in account itself. Not callable from the app.
create or replace function public._create_login(p_email text, p_password text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', p_email,
    extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now(),
    '{"provider":"email","providers":["email"]}', '{}', now(), now(),
    '', '', '', ''
  );
  insert into auth.identities (user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v_id, v_id::text, jsonb_build_object('sub', v_id::text, 'email', p_email, 'email_verified', true), 'email', now(), now(), now());
  return v_id;
end $$;

-- Admin: add a family member who signs in with a name and password.
create or replace function public.create_family_user(
  p_login_email text, p_login_name text, p_display_name text, p_password text, p_role public.member_role
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id uuid;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול להוסיף בני משפחה'; end if;
  if p_login_email !~ '^u[0-9a-f]{32}@family\.invalid$' then raise exception 'שם הכניסה לא תקין' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_login_name, ''))) not between 1 and 30 then raise exception 'שם הכניסה צריך להיות עד 30 תווים' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_display_name, ''))) not between 1 and 40 then raise exception 'השם צריך להיות עד 40 תווים' using errcode = 'P0001'; end if;
  if char_length(coalesce(p_password, '')) not between 6 and 72 then raise exception 'הסיסמה צריכה להיות לפחות 6 תווים' using errcode = 'P0001'; end if;
  if exists (select 1 from auth.users where email = p_login_email)
     or exists (select 1 from public.members where lower(login_name) = lower(btrim(p_login_name))) then
    raise exception 'כבר יש בן משפחה עם שם הכניסה הזה' using errcode = 'P0001';
  end if;
  v_id := public._create_login(p_login_email, p_password);
  insert into public.members (user_id, display_name, login_name, role)
    values (v_id, btrim(p_display_name), btrim(p_login_name), coalesce(p_role, 'member'));
  return v_id;
end $$;

-- Admin: give a name-and-password member a new password.
create or replace function public.set_family_user_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול לאפס סיסמאות'; end if;
  if char_length(coalesce(p_password, '')) not between 6 and 72 then raise exception 'הסיסמה צריכה להיות לפחות 6 תווים' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.members where user_id = p_user and login_name is not null) then
    raise exception 'אפשר לאפס סיסמה רק למי שנכנס עם שם וסיסמה' using errcode = 'P0001';
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf', 10)), updated_at = now()
    where id = p_user;
end $$;

-- Admin: remove someone from the family. Name-and-password accounts are deleted entirely; their recipes stay.
create or replace function public.remove_member(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'רק מנהל יכול להסיר בני משפחה'; end if;
  if p_user = auth.uid() then raise exception 'אי אפשר להסיר את עצמך' using errcode = 'P0001'; end if;
  if exists (select 1 from public.members where user_id = p_user and login_name is not null) then
    delete from auth.users where id = p_user;            -- membership goes with it (on delete cascade)
  else
    delete from public.members where user_id = p_user;
  end if;
end $$;

revoke execute on function public._create_login(text, text) from public, anon, authenticated;
revoke execute on function public.create_family_user(text, text, text, text, public.member_role),
  public.set_family_user_password(uuid, text), public.remove_member(uuid) from public, anon;
grant execute on function public.create_family_user(text, text, text, text, public.member_role),
  public.set_family_user_password(uuid, text), public.remove_member(uuid) to authenticated;
