-- Aislamiento entre locales. El rol golf_app lo crea scripts/setup.ts; no es dueño de las tablas.
grant usage on schema public to golf_app;
--> statement-breakpoint
grant select, insert, update, delete on "user", "session", "account", "verification" to golf_app;
--> statement-breakpoint
grant select on "venue" to golf_app;
--> statement-breakpoint
grant select, insert, update, delete on "venue_member", "resource", "opening_hours", "price_rule" to golf_app;
--> statement-breakpoint
alter table "venue_member" enable row level security;
--> statement-breakpoint
alter table "resource" enable row level security;
--> statement-breakpoint
alter table "opening_hours" enable row level security;
--> statement-breakpoint
alter table "price_rule" enable row level security;
--> statement-breakpoint
create policy tenant on "venue_member" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "resource" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "opening_hours" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "price_rule" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
