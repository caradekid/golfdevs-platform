-- Un hueco retenido ocupa igual que uno confirmado
alter table "booking" drop constraint booking_no_overlap;
--> statement-breakpoint
alter table "booking" add constraint booking_no_overlap
  exclude using gist (resource_id with =, tstzrange(starts_at, ends_at) with &&) where (status <> 'cancelled');
--> statement-breakpoint
grant select, insert, update on "payment" to golf_app;
--> statement-breakpoint
alter table "payment" enable row level security;
--> statement-breakpoint
create policy tenant on "payment" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
