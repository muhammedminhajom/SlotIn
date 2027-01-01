SET search_path TO slotin, pg_catalog;

ALTER TABLE profiles ADD COLUMN admin_username text UNIQUE;
ALTER TABLE profiles ALTER COLUMN email DROP NOT NULL;
ALTER TABLE profiles ADD CONSTRAINT profiles_login_identifier
  CHECK (email IS NOT NULL OR admin_username IS NOT NULL);
ALTER TABLE profiles ADD CONSTRAINT profiles_admin_username_format
  CHECK (admin_username ~ '^[a-z0-9][a-z0-9_.-]{2,39}$');
