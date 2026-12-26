CREATE TABLE "event" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"price_cents" integer NOT NULL,
	"capacity" smallint NOT NULL,
	"per_signup" smallint DEFAULT 1 NOT NULL,
	"members_only" boolean DEFAULT false NOT NULL,
	"location" text,
	"start_day" date NOT NULL,
	"start_min" smallint NOT NULL,
	"end_min" smallint NOT NULL,
	"weeks" smallint DEFAULT 1 NOT NULL,
	"resource_ids" uuid[],
	"status" text DEFAULT 'active' NOT NULL,
	CONSTRAINT "event_venue_id_id" UNIQUE("venue_id","id"),
	CONSTRAINT "event_values" CHECK ("event"."price_cents" >= 0 and "event"."capacity" > 0 and "event"."per_signup" in (1, 2) and "event"."start_min" < "event"."end_min" and "event"."weeks" > 0 and "event"."status" in ('active', 'cancelled'))
);--> statement-breakpoint
CREATE TABLE "event_signup" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"partner_name" text,
	"status" text NOT NULL,
	"hold_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_signup_venue_id_id" UNIQUE("venue_id","id")
);--> statement-breakpoint
ALTER TABLE "payment" DROP CONSTRAINT "payment_target";--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "event_id" uuid;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "signup_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "event_signup_one" ON "event_signup" USING btree ("event_id","user_id") WHERE "event_signup"."status" <> 'cancelled';--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_signup_id_unique" UNIQUE("signup_id");--> statement-breakpoint
ALTER TABLE "event" ADD CONSTRAINT "event_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_signup" ADD CONSTRAINT "event_signup_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_signup" ADD CONSTRAINT "event_signup_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_signup" ADD CONSTRAINT "event_signup_venue_id_event_id_event_venue_id_id_fk" FOREIGN KEY ("venue_id","event_id") REFERENCES "public"."event"("venue_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking" ADD CONSTRAINT "booking_venue_id_event_id_event_venue_id_id_fk" FOREIGN KEY ("venue_id","event_id") REFERENCES "public"."event"("venue_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_venue_id_signup_id_event_signup_venue_id_id_fk" FOREIGN KEY ("venue_id","signup_id") REFERENCES "public"."event_signup"("venue_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_target" CHECK (num_nonnulls("payment"."booking_id", "payment"."credit_id", "payment"."membership_id", "payment"."signup_id") = 1);