-- Keep the private admin schema inaccessible even to API service roles.
-- SECURITY DEFINER RPCs execute with their owner privileges and remain the only access path.
revoke all on schema private from public, anon, authenticated, service_role;
revoke all on table private.admin_memberships, private.admin_audit_logs
  from public, anon, authenticated, service_role;
