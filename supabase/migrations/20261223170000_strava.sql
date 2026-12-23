-- Runs from Strava. Only adds: existing data is untouched.

-- Tokens are readable only with the service role; the person sees the rest of their own row.
create table public.strava_connections (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  athlete_id bigint not null unique,
  athlete_name text,
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  import_since timestamptz not null,
  synced_at timestamptz,
  refreshed_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
alter table public.strava_connections enable row level security;
revoke all on public.strava_connections from anon, authenticated;
grant select, insert, update, delete on public.strava_connections to service_role;
grant select (user_id, athlete_name, synced_at, last_error) on public.strava_connections to authenticated;
create policy "strava_connections_select_own" on public.strava_connections
  for select to authenticated using (user_id = (select auth.uid()));

-- Strava data may only be shown to the person it belongs to, so it never counts for a partner.
create or replace function public.partner_activity(week_start date)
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
    where external_source is distinct from 'strava'
  )
  select p.id, p.name, coalesce(array_agg(d.day order by d.day) filter (where d.day is not null), '{}')
  from partners p left join days d on d.user_id = p.id and d.day >= week_start and d.day < week_start + 7
  group by p.id, p.name order by p.name;
$$;
