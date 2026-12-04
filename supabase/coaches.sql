-- Coach dashboard (Dec 4, 2026): coaches see the progress of students who agreed to share it.
-- Applied as the migrations coach_dashboard, coach_dashboard_invites_tidy, profile_name and coach_codes_only.
-- Safe to run again.
-- Needs public.profiles.name (setup.sql).
--
-- How a coach and a student get connected: the coach's join code (coach_codes) is typed by the student on the
-- Account page. That makes a *pending* link, which the coach approves or declines on the Coach page. (Email invites
-- were tried on Dec 4, 2026 and taken out the same day: coach_invites and the coach-invite Edge Function are gone.)
-- A student must have a name in their profile to connect, so coaches always see who a student is.
-- Either side can end a link at any time. Coaches only read; they can never change a student's progress.
-- Coaches never see the student's custom flashcard sets (fcCats, decks) or unfinished mock settings (mock).
--
-- The tables have row-level security on and no policies: the site reaches them only through the
-- functions below (security definer, each checks auth.uid()), and the Edge Function uses the service role.

create table if not exists public.coach_codes (
  coach_id   uuid primary key references auth.users (id) on delete cascade,
  code       text not null unique check (code ~ '^[A-Z2-9]{3}-[A-Z2-9]{3}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.coach_links (
  coach_id    uuid not null references auth.users (id) on delete cascade,
  student_id  uuid not null references auth.users (id) on delete cascade,
  status      text not null check (status in ('pending', 'active')),
  via         text not null default 'code',   -- how they connected (only 'code' now)
  created_at  timestamptz not null default now(),
  approved_at timestamptz,
  primary key (coach_id, student_id),
  check (coach_id <> student_id)
);
create index if not exists coach_links_student on public.coach_links (student_id);

-- Failed and successful code entries, to slow down guessing (20 an hour per account).
create table if not exists public.coach_code_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists coach_code_tries_user on public.coach_code_tries (user_id, at desc);

alter table public.coach_codes enable row level security;
alter table public.coach_links enable row level security;
alter table public.coach_code_tries enable row level security;
revoke all on public.coach_codes, public.coach_links, public.coach_code_tries from anon, authenticated;

-- ---------------------------------------------------------------- helpers (not callable from the site)
create or replace function public.coach_is_coach(uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.user_id = uid and p.role = 'coach')
$$;

create or replace function public.coach_make_code()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- no I, O, 0, 1
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * 32)::int, 1);
      if i = 3 then c := c || '-'; end if;
    end loop;
    exit when not exists (select 1 from public.coach_codes where code = c);
  end loop;
  return c;
end $$;

revoke all on function public.coach_is_coach(uuid), public.coach_make_code() from public, anon, authenticated;

-- ---------------------------------------------------------------- the Coach page
-- Everything the Coach page shows, in one call: the coach's code and the connected and waiting students
-- (with their saved progress). Errors: 'not_signed_in', 'not_a_coach'.
create or replace function public.coach_dashboard()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  my_code text;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if not public.coach_is_coach(me) then raise exception 'not_a_coach'; end if;
  select code into my_code from public.coach_codes where coach_id = me;
  if my_code is null then
    my_code := public.coach_make_code();
    insert into public.coach_codes (coach_id, code) values (me, my_code)
      on conflict (coach_id) do nothing;
    select code into my_code from public.coach_codes where coach_id = me;
  end if;
  return jsonb_build_object(
    'code', my_code,
    'students', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.student_id, 'email', u.email, 'name', p.name, 'status', l.status, 'via', l.via,
        'since', coalesce(l.approved_at, l.created_at),
        'grad', p.graduation_year, 'school', p.school,
        'updated', pr.updated_at,
        'data', case when l.status = 'active' then coalesce(pr.data, '{}'::jsonb) - 'fcCats' - 'decks' - 'mock' end
      ) order by l.status desc, lower(coalesce(p.name, u.email)))
      from public.coach_links l
      join auth.users u on u.id = l.student_id
      left join public.profiles p on p.user_id = l.student_id
      left join public.progress pr on pr.user_id = l.student_id
      where l.coach_id = me), '[]'::jsonb)
  );
end $$;

create or replace function public.coach_new_code()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); c text;
begin
  if me is null or not public.coach_is_coach(me) then raise exception 'not_a_coach'; end if;
  c := public.coach_make_code();
  insert into public.coach_codes (coach_id, code) values (me, c)
    on conflict (coach_id) do update set code = excluded.code, created_at = now();
  return c;
end $$;

-- Approve a student who joined with the code.
create or replace function public.coach_approve(p_student uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  update public.coach_links set status = 'active', approved_at = now()
   where coach_id = auth.uid() and student_id = p_student and status = 'pending';
end $$;

-- Decline a waiting student, or remove a connected one.
create or replace function public.coach_remove(p_student uuid)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.coach_links where coach_id = auth.uid() and student_id = p_student
$$;

-- ---------------------------------------------------------------- the student's Account page
-- The student's coaches (connected or waiting for approval), and whether the student has a name yet.
create or replace function public.my_coaches()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object(
    'has_name', exists (select 1 from public.profiles where user_id = me and name is not null),
    'coaches', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.coach_id, 'email', u.email, 'name', p.name, 'school', p.school,
                                          'status', l.status, 'since', coalesce(l.approved_at, l.created_at))
             order by l.created_at)
      from public.coach_links l join auth.users u on u.id = l.coach_id
      left join public.profiles p on p.user_id = l.coach_id
      where l.student_id = me), '[]'::jsonb)
  );
end $$;

-- Type a coach's code. Returns the coach's name and email. Errors: 'need_name' (add your name first), 'bad_code',
-- 'too_many_tries', 'own_code'. A name is needed so coaches always see who a student is.
create or replace function public.join_coach(p_code text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); c uuid; c_email text; clean text;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if not exists (select 1 from public.profiles where user_id = me and name is not null) then raise exception 'need_name'; end if;
  if (select count(*) from public.coach_code_tries where user_id = me and at > now() - interval '1 hour') >= 20 then
    raise exception 'too_many_tries';
  end if;
  insert into public.coach_code_tries (user_id) values (me);
  clean := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if char_length(clean) <> 6 then raise exception 'bad_code'; end if;
  clean := substr(clean, 1, 3) || '-' || substr(clean, 4, 3);
  select coach_id into c from public.coach_codes where code = clean;
  if c is null then raise exception 'bad_code'; end if;
  if c = me then raise exception 'own_code'; end if;
  insert into public.coach_links (coach_id, student_id, status, via) values (c, me, 'pending', 'code')
    on conflict (coach_id, student_id) do nothing;
  select coalesce(p.name || ' (' || u.email || ')', u.email) into c_email
    from auth.users u left join public.profiles p on p.user_id = u.id where u.id = c;
  return c_email;
end $$;

-- Stop sharing with a coach (or withdraw a code request that's still waiting).
create or replace function public.remove_coach(p_coach uuid)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.coach_links where student_id = auth.uid() and coach_id = p_coach
$$;

revoke all on function public.coach_dashboard(), public.coach_new_code(), public.coach_approve(uuid),
  public.coach_remove(uuid), public.my_coaches(), public.join_coach(text), public.remove_coach(uuid) from public, anon;
grant execute on function public.coach_dashboard(), public.coach_new_code(), public.coach_approve(uuid),
  public.coach_remove(uuid), public.my_coaches(), public.join_coach(text), public.remove_coach(uuid) to authenticated;

-- Dec 4, 2026: email invites taken out (codes only).
drop function if exists public.coach_cancel_invite(uuid);
drop function if exists public.accept_coach_invite(uuid);
drop function if exists public.decline_coach_invite(uuid);
drop function if exists public.coach_my_email();
drop table if exists public.coach_invites;
alter table public.coach_links drop constraint if exists coach_links_via_check;
alter table public.coach_links alter column via set default 'code';
alter table public.coach_links add constraint coach_links_via_check check (via = 'code');
