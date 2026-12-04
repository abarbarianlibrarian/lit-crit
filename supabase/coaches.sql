-- Coach dashboard (Dec 4, 2026): coaches see the progress of students who agreed to share it.
-- Applied as the migration "coach_dashboard". Safe to run again.
--
-- How a coach and a student get connected:
--   * Join code: the coach's code (coach_codes) is typed by the student on the Account page. That makes a
--     *pending* link, which the coach approves or declines on the Coach page.
--   * Email invite: the coach enters a student's email on the Coach page; the Edge Function coach-invite
--     saves it in coach_invites and emails the student. The student accepts or declines on the Account page
--     (the invite shows for the account whose email matches). Accepting makes an *active* link at once.
-- Either side can end a link at any time. Coaches only read; they can never change a student's progress.
-- Coaches never see the student's custom flashcard sets (fcCats, decks) or unfinished mock settings (mock).
--
-- The three tables have row-level security on and no policies: the site reaches them only through the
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
  via         text not null check (via in ('code', 'invite')),
  created_at  timestamptz not null default now(),
  approved_at timestamptz,
  primary key (coach_id, student_id),
  check (coach_id <> student_id)
);
create index if not exists coach_links_student on public.coach_links (student_id);

create table if not exists public.coach_invites (
  id           uuid primary key default gen_random_uuid(),
  coach_id     uuid not null references auth.users (id) on delete cascade,
  email        text not null check (email = lower(email) and char_length(email) <= 254),
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz,
  send_count   int not null default 0,
  expires_at   timestamptz not null default now() + interval '14 days',
  unique (coach_id, email)
);
create index if not exists coach_invites_email on public.coach_invites (email);

-- Failed and successful code entries, to slow down guessing (20 an hour per account).
create table if not exists public.coach_code_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists coach_code_tries_user on public.coach_code_tries (user_id, at desc);

alter table public.coach_codes enable row level security;
alter table public.coach_links enable row level security;
alter table public.coach_invites enable row level security;
alter table public.coach_code_tries enable row level security;
revoke all on public.coach_codes, public.coach_links, public.coach_invites, public.coach_code_tries from anon, authenticated;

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

create or replace function public.coach_my_email()
returns text language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid()
$$;

revoke all on function public.coach_is_coach(uuid), public.coach_make_code(), public.coach_my_email() from public, anon, authenticated;

-- ---------------------------------------------------------------- the Coach page
-- Everything the Coach page shows, in one call: the coach's code, connected and waiting students
-- (with their saved progress), and unanswered invites. Errors: 'not_signed_in', 'not_a_coach'.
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
        'id', l.student_id, 'email', u.email, 'status', l.status, 'via', l.via,
        'since', coalesce(l.approved_at, l.created_at),
        'grad', p.graduation_year, 'school', p.school,
        'updated', pr.updated_at,
        'data', case when l.status = 'active' then coalesce(pr.data, '{}'::jsonb) - 'fcCats' - 'decks' - 'mock' end
      ) order by l.status desc, lower(u.email))
      from public.coach_links l
      join auth.users u on u.id = l.student_id
      left join public.profiles p on p.user_id = l.student_id
      left join public.progress pr on pr.user_id = l.student_id
      where l.coach_id = me), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'sent', i.last_sent_at, 'expires', i.expires_at)
             order by i.created_at desc)
      from public.coach_invites i where i.coach_id = me and i.expires_at > now()
        and not exists (select 1 from public.coach_links l join auth.users x on x.id = l.student_id
                        where l.coach_id = me and l.status = 'active' and lower(x.email) = i.email)), '[]'::jsonb)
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

create or replace function public.coach_cancel_invite(p_invite uuid)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.coach_invites where id = p_invite and coach_id = auth.uid()
$$;

-- ---------------------------------------------------------------- the student's Account page
-- The student's coaches (connected or waiting for approval) and the invites sent to their email.
create or replace function public.my_coaches()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid(); my_email text := public.coach_my_email();
begin
  if me is null then raise exception 'not_signed_in'; end if;
  return jsonb_build_object(
    'coaches', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.coach_id, 'email', u.email, 'school', p.school,
                                          'status', l.status, 'since', coalesce(l.approved_at, l.created_at))
             order by l.created_at)
      from public.coach_links l join auth.users u on u.id = l.coach_id
      left join public.profiles p on p.user_id = l.coach_id
      where l.student_id = me), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'email', u.email, 'school', p.school, 'sent', i.last_sent_at)
             order by i.created_at)
      from public.coach_invites i join auth.users u on u.id = i.coach_id
      left join public.profiles p on p.user_id = i.coach_id
      where i.email = my_email and i.expires_at > now() and i.coach_id <> me
        and not exists (select 1 from public.coach_links l where l.coach_id = i.coach_id and l.student_id = me and l.status = 'active')),
      '[]'::jsonb)
  );
end $$;

-- Type a coach's code. Returns the coach's email. Errors: 'bad_code', 'too_many_tries', 'own_code'.
create or replace function public.join_coach(p_code text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); c uuid; c_email text; clean text;
begin
  if me is null then raise exception 'not_signed_in'; end if;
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
  select email into c_email from auth.users where id = c;
  return c_email;
end $$;

create or replace function public.accept_coach_invite(p_invite uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); inv public.coach_invites;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  select * into inv from public.coach_invites
   where id = p_invite and email = public.coach_my_email() and expires_at > now();
  if inv.id is null then raise exception 'no_invite'; end if;
  if inv.coach_id = me then raise exception 'own_invite'; end if;
  insert into public.coach_links (coach_id, student_id, status, via, approved_at)
    values (inv.coach_id, me, 'active', 'invite', now())
    on conflict (coach_id, student_id) do update set status = 'active', approved_at = now();
  delete from public.coach_invites where id = inv.id;
end $$;

create or replace function public.decline_coach_invite(p_invite uuid)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.coach_invites where id = p_invite and email = public.coach_my_email()
$$;

-- Stop sharing with a coach (or withdraw a code request that's still waiting).
create or replace function public.remove_coach(p_coach uuid)
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.coach_links where student_id = auth.uid() and coach_id = p_coach
$$;

revoke all on function public.coach_dashboard(), public.coach_new_code(), public.coach_approve(uuid),
  public.coach_remove(uuid), public.coach_cancel_invite(uuid), public.my_coaches(), public.join_coach(text),
  public.accept_coach_invite(uuid), public.decline_coach_invite(uuid), public.remove_coach(uuid) from public, anon;
grant execute on function public.coach_dashboard(), public.coach_new_code(), public.coach_approve(uuid),
  public.coach_remove(uuid), public.coach_cancel_invite(uuid), public.my_coaches(), public.join_coach(text),
  public.accept_coach_invite(uuid), public.decline_coach_invite(uuid), public.remove_coach(uuid) to authenticated;
