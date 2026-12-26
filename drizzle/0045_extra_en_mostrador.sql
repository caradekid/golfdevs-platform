ALTER TABLE "payment" DROP CONSTRAINT "payment_target";--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "item_id" uuid;--> statement-breakpoint
ALTER TABLE "booking_item" ADD CONSTRAINT "booking_item_venue_id_id" UNIQUE("venue_id","id");--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_venue_id_item_id_booking_item_venue_id_id_fk" FOREIGN KEY ("venue_id","item_id") REFERENCES "public"."booking_item"("venue_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_item_id_unique" UNIQUE("item_id");--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_target" CHECK (num_nonnulls("payment"."booking_id", "payment"."credit_id", "payment"."membership_id", "payment"."signup_id", "payment"."item_id") = 1);