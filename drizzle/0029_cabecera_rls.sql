grant select, insert, update, delete on "venue_photo" to golf_app;
--> statement-breakpoint
alter table "venue_photo" enable row level security;
--> statement-breakpoint
create policy tenant on "venue_photo" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
