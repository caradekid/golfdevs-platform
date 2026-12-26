CREATE TABLE "booking" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"resource_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"players" smallint NOT NULL,
	"price_cents" integer NOT NULL,
	"status" text DEFAULT 'confirmed' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "booking_range" CHECK ("booking"."starts_at" < "booking"."ends_at"),
	CONSTRAINT "booking_values" CHECK ("booking"."players" > 0 and "booking"."price_cents" >= 0 and "booking"."status" in ('confirmed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "closure" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"day" date NOT NULL,
	"reason" text NOT NULL,
	CONSTRAINT "closure_venue_id_day_unique" UNIQUE("venue_id","day")
);
--> statement-breakpoint
ALTER TABLE "price_rule" ADD COLUMN "weekdays" smallint[];--> statement-breakpoint
ALTER TABLE "resource" ADD COLUMN "price_mode" text DEFAULT 'per_resource' NOT NULL;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "max_advance_days" smallint DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "max_active_bookings" smallint DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "cancel_notice_hours" smallint DEFAULT 24 NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_venue_id_resource_id_resource_venue_id_id_fk" FOREIGN KEY ("venue_id","resource_id") REFERENCES "public"."resource"("venue_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closure" ADD CONSTRAINT "closure_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource" ADD CONSTRAINT "resource_price_mode" CHECK ("resource"."price_mode" in ('per_resource', 'per_player'));