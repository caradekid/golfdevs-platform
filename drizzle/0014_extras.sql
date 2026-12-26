CREATE TABLE "addon" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price_cents" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "addon_venue_id_id" UNIQUE("venue_id","id"),
	CONSTRAINT "addon_price" CHECK ("addon"."price_cents" > 0)
);--> statement-breakpoint
CREATE TABLE "booking_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"booking_id" uuid NOT NULL,
	"addon_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price_cents" integer NOT NULL
);--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "event" ADD COLUMN "instructor" text;--> statement-breakpoint
ALTER TABLE "addon" ADD CONSTRAINT "addon_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_item" ADD CONSTRAINT "booking_item_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_item" ADD CONSTRAINT "booking_item_venue_id_booking_id_booking_venue_id_id_fk" FOREIGN KEY ("venue_id","booking_id") REFERENCES "public"."booking"("venue_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_item" ADD CONSTRAINT "booking_item_venue_id_addon_id_addon_venue_id_id_fk" FOREIGN KEY ("venue_id","addon_id") REFERENCES "public"."addon"("venue_id","id") ON DELETE no action ON UPDATE no action;