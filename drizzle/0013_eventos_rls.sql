grant select, insert, update on "event", "event_signup" to golf_app;
--> statement-breakpoint
alter table "event" enable row level security;
--> statement-breakpoint
alter table "event_signup" enable row level security;
--> statement-breakpoint
create policy tenant on "event" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "event_signup" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
