-- Secure tournament review foundation.
-- Browser clients cannot read admin membership/audit tables or publish events directly.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.admin_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('super_admin', 'tournament_moderator', 'support_agent', 'trust_safety_reviewer')),
  status text not null default 'active' check (status in ('active', 'revoked')),
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  constraint admin_membership_revocation_state check (
    (status = 'active' and revoked_at is null) or
    (status = 'revoked' and revoked_at is not null)
  )
);

create table if not exists private.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id text,
  reason text not null,
  request_id text,
  outcome text not null check (outcome in ('success', 'denied', 'failed')),
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_logs_target_idx
  on private.admin_audit_logs (target_type, target_id, created_at desc);
create index if not exists admin_audit_logs_actor_idx
  on private.admin_audit_logs (actor_user_id, created_at desc);

alter table private.admin_memberships enable row level security;
alter table private.admin_audit_logs enable row level security;
revoke all on table private.admin_memberships, private.admin_audit_logs from public, anon, authenticated;
grant all on table private.admin_memberships, private.admin_audit_logs to service_role;

-- Drafts remain visible only to their creator. Admin review reads go through the
-- server-side edge function, which checks active membership and AAL2.
drop policy if exists "Public can view published public tournaments" on public.tournaments;
create policy "Public can view published public tournaments"
  on public.tournaments
  for select
  to anon, authenticated
  using (
    (status = 'published' and visibility = 'public')
    or created_by = (select auth.uid())
  );

create or replace function public.admin_list_tournament_drafts(p_actor_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
begin
  if p_actor_id is null or not exists (
    select 1
    from private.admin_memberships m
    where m.user_id = p_actor_id
      and m.status = 'active'
      and m.role in ('super_admin', 'tournament_moderator')
  ) then
    raise exception 'Admin permission required' using errcode = '42501';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', t.id,
        'title', t.title,
        'game_code', t.game_code,
        'format', t.format,
        'description', t.description,
        'rules', t.rules,
        'region', t.region,
        'timezone', t.timezone,
        'registration_opens_at', t.registration_opens_at,
        'registration_closes_at', t.registration_closes_at,
        'starts_at', t.starts_at,
        'status', t.status,
        'visibility', t.visibility,
        'created_by', t.created_by,
        'created_at', t.created_at
      ) order by t.created_at asc
    ),
    '[]'::jsonb
  )
  into v_result
  from public.tournaments t
  where t.status = 'draft';

  return v_result;
end;
$function$;

create or replace function public.admin_publish_tournament(
  p_actor_id uuid,
  p_tournament_id uuid,
  p_reason text,
  p_request_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tournament public.tournaments%rowtype;
begin
  if p_actor_id is null or not exists (
    select 1
    from private.admin_memberships m
    where m.user_id = p_actor_id
      and m.status = 'active'
      and m.role in ('super_admin', 'tournament_moderator')
  ) then
    raise exception 'Admin permission required' using errcode = '42501';
  end if;

  if p_reason is null or char_length(btrim(p_reason)) < 5 or char_length(p_reason) > 500 then
    raise exception 'A review reason between 5 and 500 characters is required'
      using errcode = '22023';
  end if;

  select *
  into v_tournament
  from public.tournaments
  where id = p_tournament_id
  for update;

  if not found then
    raise exception 'Tournament draft not found' using errcode = 'P0002';
  end if;

  if v_tournament.status <> 'draft' then
    raise exception 'Only a draft can be published' using errcode = '55000';
  end if;

  if v_tournament.registration_opens_at >= v_tournament.registration_closes_at
     or v_tournament.registration_closes_at > v_tournament.starts_at then
    raise exception 'Registration and event dates are not in a valid order'
      using errcode = '22023';
  end if;

  if char_length(btrim(coalesce(v_tournament.rules, ''))) < 10 then
    raise exception 'Tournament rules must be provided before publishing'
      using errcode = '22023';
  end if;

  update public.tournaments
  set status = 'published'
  where id = p_tournament_id;

  insert into private.admin_audit_logs (
    actor_user_id, action, target_type, target_id, reason, request_id, outcome
  ) values (
    p_actor_id, 'tournament.publish', 'tournament', p_tournament_id::text,
    btrim(p_reason), nullif(btrim(coalesce(p_request_id, '')), ''), 'success'
  );

  return jsonb_build_object(
    'id', p_tournament_id,
    'status', 'published',
    'published_at', now()
  );
end;
$function$;

revoke all on function public.admin_list_tournament_drafts(uuid) from public, anon, authenticated;
revoke all on function public.admin_publish_tournament(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_list_tournament_drafts(uuid) to service_role;
grant execute on function public.admin_publish_tournament(uuid, uuid, text, text) to service_role;
