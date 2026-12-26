grant select, insert, update, delete on "integration_link" to golf_app;
--> statement-breakpoint
alter table "integration_link" enable row level security;
--> statement-breakpoint
create policy tenant on "integration_link" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
grant select, insert, update, delete on "integration_sale" to golf_app;
--> statement-breakpoint
alter table "integration_sale" enable row level security;
--> statement-breakpoint
create policy tenant on "integration_sale" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
