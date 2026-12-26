grant select, insert, update on "credit_pack", "credit", "discount_code" to golf_app;
--> statement-breakpoint
-- El libro de movimientos solo se puede leer y ampliar
grant select, insert on "credit_entry" to golf_app;
--> statement-breakpoint
alter table "credit_pack" enable row level security;
--> statement-breakpoint
alter table "credit" enable row level security;
--> statement-breakpoint
alter table "credit_entry" enable row level security;
--> statement-breakpoint
alter table "discount_code" enable row level security;
--> statement-breakpoint
create policy tenant on "credit_pack" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "credit" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "credit_entry" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "discount_code" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
