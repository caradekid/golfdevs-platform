grant insert, delete on "closure" to golf_app;
--> statement-breakpoint
grant select, insert on "audit_log" to golf_app;
--> statement-breakpoint
alter table "audit_log" enable row level security;
--> statement-breakpoint
create policy tenant on "audit_log" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
-- El listado de locales es público; cada uno solo se puede modificar desde dentro
grant update (name, max_advance_days, max_active_bookings, cancel_notice_hours) on "venue" to golf_app;
--> statement-breakpoint
alter table "venue" enable row level security;
--> statement-breakpoint
create policy public_read on "venue" for select using (true);
--> statement-breakpoint
create policy tenant_update on "venue" for update using (id = nullif(current_setting('app.venue_id', true), '')::uuid);
