-- Warm-up sets, changing exercises during a workout, personal records, optional
-- sharing of training days, and rest alerts. Only adds: existing data is untouched.

alter table public.strength_sets add column is_warmup boolean not null default false;

create function public.add_session_exercise(target_session_id uuid, new_exercise_id uuid, sets integer default 3)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  new_log_id uuid;
begin
  if not exists (select 1 from public.strength_sessions where id = target_session_id and user_id = me and status = 'in_progress')
  then raise exception 'Strength session is not active'; end if;
  insert into public.strength_exercise_logs (user_id, strength_session_id, exercise_id, position, target_sets, target_reps_min, target_reps_max, rest_seconds)
  select me, target_session_id, new_exercise_id, coalesce(max(position), 0) + 1, sets, 8, 12, 120
  from public.strength_exercise_logs where strength_session_id = target_session_id and user_id = me
  returning id into new_log_id;
  insert into public.strength_sets (user_id, exercise_log_id, set_number)
  select me, new_log_id, n from generate_series(1, sets) as n;
  return new_log_id;
end;
$$;

-- Sets already done stay with the exercise they were done with.
create function public.swap_session_exercise(target_log_id uuid, new_exercise_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  log public.strength_exercise_logs%rowtype;
  pending integer;
  new_log_id uuid;
begin
  select l.* into log from public.strength_exercise_logs l
  join public.strength_sessions s on s.id = l.strength_session_id
  where l.id = target_log_id and l.user_id = me and s.status = 'in_progress' for update of l;
  if not found then raise exception 'Exercise is not in an active session'; end if;

  if not exists (select 1 from public.strength_sets where exercise_log_id = log.id and completed) then
    update public.strength_exercise_logs
    set exercise_id = new_exercise_id, notes = null, feeling = null, has_pain = false, completed = false
    where id = log.id;
    update public.strength_sets set weight_kg = null, reps = null, duration_seconds = null, rir = null where exercise_log_id = log.id;
    return log.id;
  end if;

  delete from public.strength_sets where exercise_log_id = log.id and not completed;
  get diagnostics pending = row_count;
  update public.strength_exercise_logs set completed = true where id = log.id;
  insert into public.strength_exercise_logs (user_id, strength_session_id, exercise_id, position, target_sets, target_reps_min,
    target_reps_max, target_duration_min_seconds, target_duration_max_seconds, target_rir, target_rir_min, target_rir_max, rest_seconds)
  select me, log.strength_session_id, new_exercise_id, max(position) + 1, greatest(pending, 1), log.target_reps_min, log.target_reps_max,
    log.target_duration_min_seconds, log.target_duration_max_seconds, log.target_rir, log.target_rir_min, log.target_rir_max, log.rest_seconds
  from public.strength_exercise_logs where strength_session_id = log.strength_session_id
  returning id into new_log_id;
  insert into public.strength_sets (user_id, exercise_log_id, set_number)
  select me, new_log_id, n from generate_series(1, greatest(pending, 1)) as n;
  return new_log_id;
end;
$$;

-- With sets done, only the pending ones are dropped. The last exercise cannot be removed.
create function public.remove_session_exercise(target_log_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  session_id uuid;
begin
  select l.strength_session_id into session_id from public.strength_exercise_logs l
  join public.strength_sessions s on s.id = l.strength_session_id
  where l.id = target_log_id and l.user_id = me and s.status = 'in_progress';
  if session_id is null then raise exception 'Exercise is not in an active session'; end if;
  if exists (select 1 from public.strength_sets where exercise_log_id = target_log_id and completed) then
    delete from public.strength_sets where exercise_log_id = target_log_id and not completed;
    update public.strength_exercise_logs set completed = true where id = target_log_id;
  elsif (select count(*) from public.strength_exercise_logs where strength_session_id = session_id) > 1 then
    delete from public.strength_exercise_logs where id = target_log_id;
  else
    raise exception 'A session needs at least one exercise';
  end if;
end;
$$;

-- Best estimated maximum (Epley, up to 12 reps, as in src/lib/training.ts) and heaviest set per exercise.
create function public.exercise_records()
returns table (exercise_id uuid, name text, muscle_group text, best_max numeric, best_weight numeric, best_reps smallint,
  best_on timestamptz, top_weight numeric, top_reps smallint, top_on timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with done as (
    select l.exercise_id, st.weight_kg, st.reps, s.started_at,
      case when st.reps > 12 then null when st.reps = 1 then st.weight_kg else st.weight_kg * (1 + st.reps / 30.0) end as estimate
    from public.strength_sets st
    join public.strength_exercise_logs l on l.id = st.exercise_log_id
    join public.strength_sessions s on s.id = l.strength_session_id
    where st.user_id = (select auth.uid()) and s.status = 'completed' and st.completed and not st.is_warmup
      and st.weight_kg > 0 and st.reps > 0
  ), best as (
    select distinct on (d.exercise_id) d.* from done d where d.estimate is not null order by d.exercise_id, d.estimate desc, d.started_at
  ), top as (
    select distinct on (d.exercise_id) d.* from done d order by d.exercise_id, d.weight_kg desc, d.reps desc, d.started_at
  )
  select e.id, e.name, e.muscle_group, best.estimate, best.weight_kg, best.reps, best.started_at, top.weight_kg, top.reps, top.started_at
  from top join public.exercises e on e.id = top.exercise_id left join best on best.exercise_id = top.exercise_id
  order by e.name;
$$;

-- Training days are visible only while both people agree. Never weights or results.
alter table public.plan_follows
  add column leader_shares boolean not null default false,
  add column follower_shares boolean not null default false;

create function public.set_activity_sharing(target_follower_id uuid, share boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.plan_follows
  set leader_shares = case when leader_id = auth.uid() then share else leader_shares end,
      follower_shares = case when follower_id = auth.uid() then share else follower_shares end
  where follower_id = target_follower_id and auth.uid() in (leader_id, follower_id);
$$;

create function public.partner_activity(week_start date)
returns table (partner_id uuid, partner_name text, trained_on date[])
language sql
stable
security definer
set search_path = ''
as $$
  with partners as (
    select case when leader_id = auth.uid() then follower_id else leader_id end as id,
      case when leader_id = auth.uid() then follower_name else leader_name end as name
    from public.plan_follows
    where auth.uid() in (leader_id, follower_id) and leader_shares and follower_shares
  ), days as (
    select user_id, (started_at at time zone 'Europe/Madrid')::date as day from public.strength_sessions where status = 'completed'
    union
    select user_id, (performed_at at time zone 'Europe/Madrid')::date from public.cardio_sessions
  )
  select p.id, p.name, coalesce(array_agg(d.day order by d.day) filter (where d.day is not null), '{}')
  from partners p left join days d on d.user_id = p.id and d.day >= week_start and d.day < week_start + 7
  group by p.id, p.name order by p.name;
$$;

-- Rest alerts. The signing key is created by the server and readable only with the service role.
create table public.push_keys (
  id boolean primary key default true check (id),
  public_key text not null,
  private_key text not null
);
create table public.push_subscriptions (
  endpoint text primary key check (char_length(endpoint) <= 1000),
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions(user_id);
create table public.rest_timers (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  ends_at timestamptz not null
);
alter table public.push_keys enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.rest_timers enable row level security;
revoke all on public.push_keys, public.push_subscriptions, public.rest_timers from anon, authenticated;
grant select, insert, update, delete on public.push_keys, public.push_subscriptions, public.rest_timers to service_role;

revoke execute on function public.add_session_exercise(uuid, uuid, integer), public.swap_session_exercise(uuid, uuid),
  public.remove_session_exercise(uuid), public.exercise_records(), public.set_activity_sharing(uuid, boolean),
  public.partner_activity(date) from public, anon;
grant execute on function public.add_session_exercise(uuid, uuid, integer), public.swap_session_exercise(uuid, uuid),
  public.remove_session_exercise(uuid), public.exercise_records(), public.set_activity_sharing(uuid, boolean),
  public.partner_activity(date) to authenticated;
