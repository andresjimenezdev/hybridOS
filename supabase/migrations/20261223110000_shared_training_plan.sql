-- One person can invite another to follow their training plan. Rows stay private
-- to their owner: these functions copy the prescription (never results, notes,
-- paces or heart rates) into the follower's own plan.

create table public.plan_invites (
  id uuid primary key default gen_random_uuid(),
  leader_id uuid not null unique references public.profiles(id) on delete cascade,
  leader_name text not null check (char_length(leader_name) between 1 and 60),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now()
);

create table public.plan_follows (
  follower_id uuid primary key references public.profiles(id) on delete cascade,
  leader_id uuid not null references public.profiles(id) on delete cascade,
  leader_name text not null check (char_length(leader_name) between 1 and 60),
  follower_name text not null check (char_length(follower_name) between 1 and 60),
  include_cardio boolean not null default true,
  created_at timestamptz not null default now(),
  check (follower_id <> leader_id)
);
create index plan_follows_leader_idx on public.plan_follows(leader_id);

-- What was last copied, to tell apart a change in the plan from the follower's own edits.
create table public.plan_copies (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  source_session_id uuid not null,
  planned_session_id uuid not null references public.planned_sessions(id) on delete cascade,
  source_title text not null,
  source_date date not null,
  fingerprint text not null,
  primary key (follower_id, source_session_id)
);
create index plan_copies_planned_idx on public.plan_copies(planned_session_id);

alter table public.plan_invites enable row level security;
alter table public.plan_follows enable row level security;
alter table public.plan_copies enable row level security;

create policy "plan_invites_select_own" on public.plan_invites
  for select to authenticated using ((select auth.uid()) = leader_id);
create policy "plan_invites_delete_own" on public.plan_invites
  for delete to authenticated using ((select auth.uid()) = leader_id);
create policy "plan_follows_select_both" on public.plan_follows
  for select to authenticated using ((select auth.uid()) in (follower_id, leader_id));
create policy "plan_follows_delete_both" on public.plan_follows
  for delete to authenticated using ((select auth.uid()) in (follower_id, leader_id));
create policy "plan_follows_update_follower" on public.plan_follows
  for update to authenticated using ((select auth.uid()) = follower_id)
  with check ((select auth.uid()) = follower_id);

-- Following only starts through accept_plan_invite, and only the cardio choice can change.
revoke all on public.plan_invites, public.plan_follows, public.plan_copies from anon, authenticated;
grant select, delete on public.plan_invites, public.plan_follows to authenticated;
grant update (include_cardio) on public.plan_follows to authenticated;

create function public.create_plan_invite(display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  new_token text;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  delete from public.plan_invites where leader_id = current_user_id;
  insert into public.plan_invites (leader_id, leader_name)
  values (current_user_id, btrim(display_name))
  returning token into new_token;
  return new_token;
end;
$$;

-- Readable before signing up, so the invited person knows who is asking.
create function public.plan_invite_leader(invite_token text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select leader_name from public.plan_invites where token = invite_token and expires_at > now();
$$;

create function public.sync_followed_plan()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  follow public.plan_follows%rowtype;
  today date := (now() at time zone 'Europe/Madrid')::date;
  first_day date;
  last_day date;
  original record;
  item record;
  copied record;
  items jsonb;
  new_fingerprint text;
  target_date date;
  plan_id uuid;
  target_id uuid;
  target_exercise_id uuid;
  changes integer := 0;
begin
  if me is null then raise exception 'Authentication required'; end if;
  -- Two open tabs must not copy the same session twice.
  perform pg_advisory_xact_lock(hashtextextended('sync_followed_plan:' || me::text, 0));
  select * into follow from public.plan_follows where follower_id = me;
  if not found then return 0; end if;

  -- This week and the next; nothing from before they started following.
  first_day := greatest(date_trunc('week', today)::date, (follow.created_at at time zone 'Europe/Madrid')::date);
  last_day := date_trunc('week', today)::date + 13;

  for original in
    select s.* from public.planned_sessions s
    left join public.plan_copies c on c.follower_id = me and c.source_session_id = s.id
    where s.user_id = follow.leader_id
      and s.source <> 'shared_plan' -- never a copy of a copy
      and s.import_status <> 'needs_review'
      and (c.source_session_id is not null
        or (s.status <> 'cancelled' and s.scheduled_date between first_day and last_day
          and (s.kind = 'strength' or follow.include_cardio)))
    order by s.scheduled_date, s.created_at
  loop
    select c.*, p.status, p.title, p.scheduled_date into copied
    from public.plan_copies c join public.planned_sessions p on p.id = c.planned_session_id
    where c.follower_id = me and c.source_session_id = original.id;
    target_id := copied.planned_session_id;
    -- Started, done or discarded by the follower: it is theirs now. A session the
    -- leader cancels also stays, since the follower may still want to do it.
    if target_id is not null and (copied.status <> 'planned' or original.status = 'cancelled') then continue; end if;

    items := '[]'::jsonb;
    if original.kind = 'strength' then
      select coalesce(jsonb_agg(to_jsonb(e) order by e.position), '[]'::jsonb) into items from (
        select exercise_id, position, target_sets, target_reps_min, target_reps_max, target_duration_min_seconds,
          target_duration_max_seconds, target_rir_min, target_rir_max, rest_seconds
        from public.planned_session_exercises where planned_session_id = original.id
      ) e;
      if items = '[]'::jsonb then
        select coalesce(jsonb_agg(to_jsonb(e) order by e.position), '[]'::jsonb) into items from (
          select exercise_id, position, target_sets, target_reps_min, target_reps_max, target_duration_min_seconds,
            target_duration_max_seconds, coalesce(target_rir_min, target_rir) as target_rir_min,
            coalesce(target_rir_max, target_rir) as target_rir_max, rest_seconds
          from public.workout_template_exercises where workout_template_id = original.workout_template_id
        ) e;
      end if;
      if items = '[]'::jsonb then continue; end if;
    end if;

    new_fingerprint := md5(jsonb_build_array(original.title, original.scheduled_date, original.kind, original.target_duration_minutes,
      original.target_distance_km, original.target_rpe_min, original.target_rpe_max, original.target_talk_test, items)::text);
    if copied.fingerprint = new_fingerprint then continue; end if;

    -- A date or title the follower changed is kept.
    target_date := case when target_id is null or copied.scheduled_date = copied.source_date then original.scheduled_date else copied.scheduled_date end;
    insert into public.weekly_plans (user_id, week_start) values (me, date_trunc('week', target_date)::date)
    on conflict (user_id, week_start) do update set week_start = excluded.week_start
    returning id into plan_id;

    if target_id is null then
      insert into public.planned_sessions (user_id, weekly_plan_id, kind, title, scheduled_date, source, session_key)
      values (me, plan_id, original.kind, original.title, target_date, 'shared_plan', original.id::text)
      on conflict (user_id, source, session_key) do nothing
      returning id into target_id;
      if target_id is null then continue; end if;
    end if;
    update public.planned_sessions set
      weekly_plan_id = plan_id, scheduled_date = target_date, kind = original.kind,
      title = case when copied.source_title is null or title = copied.source_title then original.title else title end,
      target_duration_minutes = coalesce(original.target_duration_minutes,
        (select estimated_duration_minutes from public.workout_templates where id = original.workout_template_id)),
      target_distance_km = original.target_distance_km, target_rpe_min = original.target_rpe_min,
      target_rpe_max = original.target_rpe_max, target_talk_test = original.target_talk_test
    where id = target_id;

    delete from public.planned_session_exercises where planned_session_id = target_id;
    for item in
      select i.*, e.name, e.muscle_group, e.movement_pattern, e.equipment, e.external_key, e.external_source
      from jsonb_to_recordset(items) as i(exercise_id uuid, position smallint, target_sets smallint, target_reps_min smallint,
        target_reps_max smallint, target_duration_min_seconds integer, target_duration_max_seconds integer,
        target_rir_min numeric, target_rir_max numeric, rest_seconds smallint)
      join public.exercises e on e.id = i.exercise_id
      order by i.position
    loop
      -- The follower's own exercise keeps their history and weights together.
      select id into target_exercise_id from public.exercises
      where user_id = me and (external_key = item.external_key or lower(name) = lower(item.name))
      order by (external_key = item.external_key) desc nulls last, is_active desc limit 1;
      if target_exercise_id is null then
        insert into public.exercises (user_id, name, muscle_group, movement_pattern, equipment, external_key, external_source)
        values (me, item.name, item.muscle_group, item.movement_pattern, item.equipment, item.external_key, item.external_source)
        returning id into target_exercise_id;
      end if;
      insert into public.planned_session_exercises (user_id, planned_session_id, exercise_id, position, target_sets, target_reps_min,
        target_reps_max, target_duration_min_seconds, target_duration_max_seconds, target_rir_min, target_rir_max, rest_seconds)
      values (me, target_id, target_exercise_id, item.position, item.target_sets, item.target_reps_min, item.target_reps_max,
        item.target_duration_min_seconds, item.target_duration_max_seconds, item.target_rir_min, item.target_rir_max, item.rest_seconds)
      on conflict do nothing;
    end loop;

    insert into public.plan_copies (follower_id, source_session_id, planned_session_id, source_title, source_date, fingerprint)
    values (me, original.id, target_id, original.title, original.scheduled_date, new_fingerprint)
    on conflict (follower_id, source_session_id) do update
      set source_title = excluded.source_title, source_date = excluded.source_date, fingerprint = excluded.fingerprint;
    changes := changes + 1;
  end loop;
  return changes;
end;
$$;

create function public.accept_plan_invite(invite_token text, display_name text, with_cardio boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  invite public.plan_invites%rowtype;
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  -- Deleting it makes the link single-use, also when two people open it at once.
  delete from public.plan_invites
  where token = invite_token and expires_at > now() and leader_id <> current_user_id
  returning * into invite;
  if not found then raise exception 'Invite not valid'; end if;
  insert into public.plan_follows (follower_id, leader_id, leader_name, follower_name, include_cardio)
  values (current_user_id, invite.leader_id, invite.leader_name, btrim(display_name), with_cardio)
  on conflict (follower_id) do update set leader_id = excluded.leader_id, leader_name = excluded.leader_name,
    follower_name = excluded.follower_name, include_cardio = excluded.include_cardio, created_at = now();
  perform public.sync_followed_plan();
end;
$$;

revoke execute on function public.create_plan_invite(text), public.plan_invite_leader(text),
  public.sync_followed_plan(), public.accept_plan_invite(text, text, boolean) from public, anon;
grant execute on function public.create_plan_invite(text), public.sync_followed_plan(),
  public.accept_plan_invite(text, text, boolean) to authenticated;
grant execute on function public.plan_invite_leader(text) to anon, authenticated;
