grant select, insert, update, delete on "jwks", "oauth_client", "oauth_resource", "oauth_client_resource", "oauth_refresh_token", "oauth_access_token", "oauth_consent", "oauth_client_assertion" to golf_app;
--> statement-breakpoint
-- Borrar la cuenta también retira los permisos dados a aplicaciones
create or replace function forget_user(uid text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  old_email text;
  pattern text;
begin
  select email into old_email from "user" where id = uid for update;
  if old_email is null then return; end if;
  -- El correo exacto, no como parte de otro más largo
  pattern := '(^|[\s(,:])' || regexp_replace(old_email, '([^a-zA-Z0-9@_-])', '\\\1', 'g') || '(?=$|[\s):,;])';
  update audit_log set detail = regexp_replace(detail, pattern, '\1(cuenta borrada)', 'g') where strpos(detail, old_email) > 0;
  update event_signup set partner_name = null where user_id = uid;
  update credit set expires_at = now() where owner_id = uid and expires_at > now();
  delete from verification where strpos(value, '"' || old_email || '"') > 0;
  delete from venue_member where user_id = uid and role = 'player';
  delete from oauth_access_token where user_id = uid;
  delete from oauth_refresh_token where user_id = uid;
  delete from oauth_consent where user_id = uid;
  delete from "session" where user_id = uid;
  delete from "account" where user_id = uid;
  update "user" set email = 'borrado-' || id || '@borrado.invalid', name = '', image = null, email_verified = false, updated_at = now() where id = uid;
end $$;
