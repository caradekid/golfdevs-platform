CREATE TABLE "membership" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"plan_id" uuid NOT NULL,
	"method" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"started_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	CONSTRAINT "membership_venue_id_id" UNIQUE("venue_id","id")
);--> statement-breakpoint
CREATE TABLE "membership_plan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price_cents" integer NOT NULL,
	"included_minutes" integer DEFAULT 0 NOT NULL,
	"resource_ids" uuid[],
	"discount_percent" smallint DEFAULT 0 NOT NULL,
	"guest_cents_per_hour" integer DEFAULT 0 NOT NULL,
	"weekdays" smallint[],
	"from_min" smallint DEFAULT 0 NOT NULL,
	"to_min" smallint DEFAULT 1440 NOT NULL,
	"visibility" text DEFAULT 'public' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "membership_plan_venue_id_id" UNIQUE("venue_id","id"),
	CONSTRAINT "membership_plan_values" CHECK ("membership_plan"."price_cents" > 0 and "membership_plan"."included_minutes" >= 0 and "membership_plan"."discount_percent" between 0 and 100 and "membership_plan"."guest_cents_per_hour" >= 0 and "membership_plan"."from_min" < "membership_plan"."to_min" and "membership_plan"."visibility" in ('public', 'link', 'staff'))
);--> statement-breakpoint
ALTER TABLE "payment" DROP CONSTRAINT "payment_target";--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "membership_id" uuid;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "included_minutes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "membership_id" uuid;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "period_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_membership_id_period_start_unique" UNIQUE("membership_id","period_start");--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership" ADD CONSTRAINT "membership_venue_id_plan_id_membership_plan_venue_id_id_fk" FOREIGN KEY ("venue_id","plan_id") REFERENCES "public"."membership_plan"("venue_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "membership_plan" ADD CONSTRAINT "membership_plan_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_venue_id_membership_id_membership_venue_id_id_fk" FOREIGN KEY ("venue_id","membership_id") REFERENCES "public"."membership"("venue_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_target" CHECK (num_nonnulls("payment"."booking_id", "payment"."credit_id", "payment"."membership_id") = 1);