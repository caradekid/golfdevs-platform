grant select, insert, update, delete on "venue_logo" to golf_app;
--> statement-breakpoint
alter table "venue_logo" enable row level security;
--> statement-breakpoint
create policy tenant on "venue_logo" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
