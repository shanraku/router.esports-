-- Run with a database owner after the tournament-admin migration.
-- These assertions are read-only and do not create users or tournament records.

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'private.admin_memberships'::regclass) then
    raise exception 'admin_memberships must have RLS enabled';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'private.admin_audit_logs'::regclass) then
    raise exception 'admin_audit_logs must have RLS enabled';
  end if;
  if has_schema_privilege('anon', 'private', 'USAGE')
     or has_schema_privilege('authenticated', 'private', 'USAGE')
     or has_schema_privilege('service_role', 'private', 'USAGE') then
    raise exception 'API roles must not have direct private schema access';
  end if;
  if has_function_privilege('anon', 'public.admin_list_tournament_drafts(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.admin_list_tournament_drafts(uuid)', 'EXECUTE') then
    raise exception 'Browser roles must not execute the admin draft RPC';
  end if;
  if has_function_privilege('anon', 'public.admin_publish_tournament(uuid,uuid,text,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.admin_publish_tournament(uuid,uuid,text,text)', 'EXECUTE') then
    raise exception 'Browser roles must not execute the admin publish RPC';
  end if;
  if not has_function_privilege('service_role', 'public.admin_list_tournament_drafts(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.admin_publish_tournament(uuid,uuid,text,text)', 'EXECUTE') then
    raise exception 'Edge Function service role must be able to invoke the protected RPCs';
  end if;
end;
$$;

do $$
begin
  begin
    perform public.admin_list_tournament_drafts('00000000-0000-4000-8000-000000000001'::uuid);
    raise exception 'Unauthorised actor unexpectedly listed tournament drafts';
  exception
    when insufficient_privilege then
      null;
  end;

  begin
    perform public.admin_publish_tournament(
      '00000000-0000-4000-8000-000000000001'::uuid,
      '00000000-0000-4000-8000-000000000002'::uuid,
      'Security test',
      'security-test'
    );
    raise exception 'Unauthorised actor unexpectedly published a tournament';
  exception
    when insufficient_privilege then
      null;
  end;
end;
$$;
