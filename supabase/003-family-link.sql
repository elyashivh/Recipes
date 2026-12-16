-- Entering with the family link (no email, no password).
-- Run once in the Supabase dashboard after schema.sql and 002-family-logins.sql: SQL Editor → New query → paste → Run.
-- It changes no family data: it only adds a counter of wrong family codes and replaces join_family so that
-- a wrong code is counted. After 5 wrong codes that browser must get a fresh link, so the code can't be guessed.

begin;

create table if not exists public.join_attempts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  failures int not null default 0,
  last_at timestamptz not null default now()
);
alter table public.join_attempts enable row level security; -- no policies: only join_family below uses it
revoke all on public.join_attempts from public, anon, authenticated;

-- Returns true when the person is in the family (now or already), false for a wrong code.
-- It returns false instead of raising an error, because an error would also undo the counting.
drop function if exists public.join_family(text, text);
create function public.join_family(p_code text, p_display_name text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_failures int;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if public.is_member() then return true; end if;
  if char_length(btrim(coalesce(p_display_name, ''))) not between 1 and 40 then
    raise exception 'כתבו איך לקרוא לך (עד 40 תווים)' using errcode = 'P0001';
  end if;
  select failures into v_failures from public.join_attempts where user_id = auth.uid();
  if coalesce(v_failures, 0) >= 5 then
    raise exception 'יותר מדי ניסיונות עם קוד שגוי. בקשו קישור חדש ממנהל/ת המשפחה.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.family where invite_code = upper(btrim(coalesce(p_code, '')))) then
    insert into public.join_attempts (user_id, failures) values (auth.uid(), 1)
      on conflict (user_id) do update set failures = public.join_attempts.failures + 1, last_at = now();
    return false;
  end if;
  insert into public.members (user_id, display_name, email, role)
    values (auth.uid(), btrim(p_display_name), nullif(auth.jwt() ->> 'email', ''), 'member');
  delete from public.join_attempts where user_id = auth.uid();
  return true;
end $$;

revoke execute on function public.join_family(text, text) from public, anon;
grant execute on function public.join_family(text, text) to authenticated;

commit;
