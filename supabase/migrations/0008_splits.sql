-- Riffscribe — splitting any instrument out of a song on a rented graphics card.
--
-- Run after accounts.sql; works with or without 0003 to 0007. Additive, and the
-- app works without it (the studio then says that this split is not available).
-- Re-running it is safe.

-- One row per split somebody asked for. No song name and nothing about the music
-- itself, only which instrument and how long. Written and read by the server with
-- the service role only: row-level security is on and there are no policies.
create table if not exists public.riffscribe_splits (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references auth.users (id) on delete cascade,
  instrument  text        not null check (char_length(instrument) <= 40),
  seconds     integer     not null check (seconds between 1 and 600),
  -- new: waiting for the song. working: on the graphics card. The rest are final.
  state       text        not null default 'new' check (state in ('new', 'working', 'done', 'failed', 'stopped')),
  job_id      text        check (char_length(job_id) <= 200),
  created_at  timestamptz not null default now(),
  -- When the hourly sweep last made sure both sound files are gone.
  swept_at    timestamptz
);

create index if not exists riffscribe_splits_user_idx on public.riffscribe_splits (user_id, created_at);
create index if not exists riffscribe_splits_created_idx on public.riffscribe_splits (created_at);

alter table public.riffscribe_splits enable row level security;
revoke all on table public.riffscribe_splits from anon, authenticated;
grant select, insert, update, delete on table public.riffscribe_splits to service_role;

-- Splits a month, per plan. Keep in step with src/lib/plans.ts.
create or replace function public.riffscribe_split_limit(plan text)
returns integer language sql immutable set search_path = '' as $$
  select case when plan = 'free' then 10 else 100 end
$$;

-- This month's splits and the limit. A failed or abandoned split is given back;
-- one that never got its song stops counting after 15 minutes.
create or replace function public.riffscribe_split_usage(uid uuid)
returns json language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'used', (select count(*) from public.riffscribe_splits
              where user_id = uid
                and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'
                and (state in ('working', 'done', 'stopped')
                     or (state = 'new' and created_at > now() - interval '15 minutes'))),
    'limit', public.riffscribe_split_limit(public.riffscribe_plan(uid)))
$$;

-- Take one split from the month's allowance: {"id": …}, or {"why": …} when it may not start.
--   busy   this person already has one running
--   limit  their month is used up (or they tried twice as often as that)
--   full   everyone together reached the month's cap, which keeps the bill inside
--          the free allowance; tries that failed cost money too, so they count here
create or replace function public.riffscribe_split_start(uid uuid, p_instrument text, p_seconds integer)
returns json language plpgsql volatile security definer set search_path = '' as $$
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  usage json;
  cap integer;
  new_id uuid;
begin
  -- One at a time for everybody, so two requests cannot both take the last one.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('riffscribe_split_start'));
  if exists (select 1 from public.riffscribe_splits
              where user_id = uid
                and ((state = 'working' and created_at > now() - interval '20 minutes')
                     or (state = 'new' and created_at > now() - interval '3 minutes'))) then
    return json_build_object('why', 'busy');
  end if;
  usage := public.riffscribe_split_usage(uid);
  cap := (usage->>'limit')::integer;
  if (usage->>'used')::integer >= cap
     or (select count(*) from public.riffscribe_splits where user_id = uid and created_at >= month_start) >= cap * 2 then
    return json_build_object('why', 'limit', 'limit', cap);
  end if;
  if (select count(*) from public.riffscribe_splits where created_at >= month_start and job_id is not null) >= 1000 then
    return json_build_object('why', 'full');
  end if;
  insert into public.riffscribe_splits (user_id, instrument, seconds)
       values (uid, p_instrument, p_seconds)
    returning id into new_id;
  return json_build_object('id', new_id);
end $$;

revoke all on function public.riffscribe_split_limit(text) from public, anon, authenticated;
revoke all on function public.riffscribe_split_usage(uuid) from public, anon, authenticated;
revoke all on function public.riffscribe_split_start(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.riffscribe_split_limit(text) to service_role;
grant execute on function public.riffscribe_split_usage(uuid) to service_role;
grant execute on function public.riffscribe_split_start(uuid, text, integer) to service_role;

-- Where the song and the separated part wait for a few minutes. Private, and no
-- policy opens it: only the server's short-lived links reach these files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('riffscribe-splits', 'riffscribe-splits', false, 52428800, array['audio/mpeg', 'audio/flac'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- The rows only matter for this month's count: keep 40 days, when pg_cron is enabled.
-- (The sound files are deleted by the app, /api/split/sweep: SQL cannot delete them.)
do $$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'riffscribe-splits-retention',
      '31 3 * * *',
      $job$delete from public.riffscribe_splits where created_at < now() - interval '40 days'$job$
    );
  else
    raise notice 'pg_cron is not enabled: riffscribe_splits retention is not scheduled (see supabase/README.md).';
  end if;
end;
$$;
