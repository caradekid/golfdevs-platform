CREATE TABLE "payment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"method" text NOT NULL,
	"status" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"refunded_cents" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone,
	CONSTRAINT "payment_booking_id_unique" UNIQUE("booking_id"),
	CONSTRAINT "payment_values" CHECK ("payment"."method" in ('online', 'venue') and "payment"."status" in ('pending', 'paid', 'refunded', 'void') and "payment"."amount_cents" >= 0 and "payment"."refunded_cents" between 0 and "payment"."amount_cents")
);
--> statement-breakpoint
ALTER TABLE "booking" DROP CONSTRAINT "booking_values";--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "hold_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_venue_id_id" UNIQUE("venue_id","id");--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_venue_id_booking_id_booking_venue_id_id_fk" FOREIGN KEY ("venue_id","booking_id") REFERENCES "public"."booking"("venue_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_values" CHECK ("booking"."players" > 0 and "booking"."price_cents" >= 0 and "booking"."status" in ('pending', 'confirmed', 'cancelled'));