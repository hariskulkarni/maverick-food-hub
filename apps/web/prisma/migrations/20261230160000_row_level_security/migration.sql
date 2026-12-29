-- Row level security with no policies: a database role that is not the owner reads and writes nothing.
-- The app, the migrations and the backups all connect as the table owner, which RLS does not restrict.
-- Do NOT add FORCE ROW LEVEL SECURITY: it would hide every row from the app and make pg_dump fail.
-- A table is left alone when this role does not own it, or when another role was granted access to it,
-- because RLS would then silently return no rows to a role somebody relies on.
-- One statement, committed per table, so the running app never waits on more than one lock.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.oid::regclass AS name,
           c.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
             AND NOT EXISTS (SELECT 1 FROM aclexplode(c.relacl) a WHERE a.grantee <> c.relowner) AS safe
    FROM pg_class c
    WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
  LOOP
    IF t.safe THEN
      EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t.name);
    ELSE
      RAISE WARNING 'row level security not enabled on %: other owner or extra grants', t.name;
    END IF;
    COMMIT;
  END LOOP;
END $$;
