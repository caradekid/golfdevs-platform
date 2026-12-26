-- La aplicación solo lee el libro: lo escribe la función, con los permisos de su dueño
grant select on "money_entry" to golf_app;
--> statement-breakpoint
alter table "money_entry" enable row level security;
--> statement-breakpoint
create policy tenant on "money_entry" using (venue_id = nullif(current_setting('app.venue_id', true), '')::uuid);
--> statement-breakpoint
create function money_log() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  charged_before boolean := false;
  refunded_before integer := 0;
begin
  if tg_op = 'UPDATE' then
    charged_before := old.status in ('paid', 'refunded');
    refunded_before := old.refunded_cents;
  end if;
  if new.status in ('paid', 'refunded') and not charged_before and new.amount_cents > 0 then
    insert into money_entry (venue_id, payment_id, kind, cents, method, at)
    values (new.venue_id, new.id, 'charge', new.amount_cents, new.method, coalesce(new.paid_at, now()));
  end if;
  if new.refunded_cents > refunded_before then
    insert into money_entry (venue_id, payment_id, kind, cents, method, at)
    values (new.venue_id, new.id, 'refund', new.refunded_cents - refunded_before, new.method, now());
  end if;
  return new;
end $$;
--> statement-breakpoint
create trigger payment_money after insert or update on "payment" for each row execute function money_log();
--> statement-breakpoint
-- Lo cobrado antes de existir el libro; la fecha de esas devoluciones es aproximada
insert into money_entry (venue_id, payment_id, kind, cents, method, at)
  select venue_id, id, 'charge', amount_cents, method, coalesce(paid_at, created_at) from payment
  where status in ('paid', 'refunded') and amount_cents > 0;
--> statement-breakpoint
insert into money_entry (venue_id, payment_id, kind, cents, method, at)
  select venue_id, id, 'refund', refunded_cents, method, coalesce(paid_at, created_at) from payment where refunded_cents > 0;
