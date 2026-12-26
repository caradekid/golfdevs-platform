grant select, insert, update on "membership_plan", "membership" to golf_app;
--> statement-breakpoint
alter table "membership_plan" enable row level security;
--> statement-breakpoint
alter table "membership" enable row level security;
--> statement-breakpoint
create policy tenant on "membership_plan" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "membership" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
