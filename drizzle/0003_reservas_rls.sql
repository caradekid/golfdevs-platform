create extension if not exists btree_gist;
--> statement-breakpoint
-- Dos reservas confirmadas no pueden pisarse en el mismo simulador, pase lo que pase en el código
alter table "booking" add constraint booking_no_overlap
  exclude using gist (resource_id with =, tstzrange(starts_at, ends_at) with &&) where (status = 'confirmed');
--> statement-breakpoint
grant select, insert, update on "booking" to golf_app;
--> statement-breakpoint
grant select on "closure" to golf_app;
--> statement-breakpoint
alter table "booking" enable row level security;
--> statement-breakpoint
alter table "closure" enable row level security;
--> statement-breakpoint
create policy tenant on "booking" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create policy tenant on "closure" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
