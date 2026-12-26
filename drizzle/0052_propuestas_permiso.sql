grant select, insert, delete on "proposal" to golf_app;
--> statement-breakpoint
alter table "proposal" enable row level security;
--> statement-breakpoint
create policy tenant on "proposal" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create or replace function forget_user(uid text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  old_email text;
  pattern text;
begin
  select email into old_email from "user" where id = uid for update;
  if old_email is null then return; end if;
  -- The exact email, not as part of a longer one
  pattern := '(^|[\s(,:])' || regexp_replace(old_email, '([^a-zA-Z0-9@_-])', '\\\1', 'g') || '(?=$|[\s):,;])';
  update audit_log set detail = regexp_replace(detail, pattern, '\1(deleted account)', 'g') where strpos(detail, old_email) > 0;
  update event_signup set partner_name = null where user_id = uid;
  update credit set expires_at = now() where owner_id = uid and expires_at > now();
  delete from verification where strpos(value, '"' || old_email || '"') > 0;
  delete from venue_member where user_id = uid and role = 'player';
  delete from oauth_access_token where user_id = uid;
  delete from oauth_refresh_token where user_id = uid;
  delete from oauth_consent where user_id = uid;
  delete from stripe_customer where user_id = uid;
  delete from waiting where user_id = uid;
  delete from client_note where user_id = uid;
  -- Proposals by this person, or that name them
  delete from proposal where user_id = uid or lower(args->>'customer_email') = lower(old_email)
    or args->>'booking' in (select id::text from booking where user_id = uid);
  delete from "session" where user_id = uid;
  delete from "account" where user_id = uid;
  update "user" set email = 'borrado-' || id || '@borrado.invalid', name = '', image = null, email_verified = false, updated_at = now() where id = uid;
end $$;
