grant select, insert, update on "addon", "booking_item" to golf_app;
--> statement-breakpoint
alter table "addon" enable row level security;
--> statement-breakpoint
alter table "booking_item" enable row level security;
--> statement-breakpoint
create policy tenant on "addon" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "booking_item" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
