-- UMSA auth trigger is not directly callable. Revoke inherited/default execute
-- privileges; the existing trigger remains enabled and fires without a runtime
-- EXECUTE check (PostgreSQL checks this privilege at CREATE TRIGGER time).
revoke all on function public.umsa_handle_new_user()
  from public, anon, authenticated, service_role;
