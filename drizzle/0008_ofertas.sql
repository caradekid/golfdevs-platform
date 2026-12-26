CREATE TABLE "credit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"buyer_id" text NOT NULL,
	"owner_id" text,
	"code" text,
	"value_cents" integer NOT NULL,
	"resource_ids" uuid[],
	"valid_days" smallint NOT NULL,
	"activated_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_venue_id_code_unique" UNIQUE("venue_id","code"),
	CONSTRAINT "credit_venue_id_id" UNIQUE("venue_id","id")
);--> statement-breakpoint
CREATE TABLE "credit_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"credit_id" uuid NOT NULL,
	"booking_id" uuid,
	"delta_cents" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "credit_pack" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" text NOT NULL,
	"price_cents" integer NOT NULL,
	"credit_cents" integer NOT NULL,
	"valid_days" smallint NOT NULL,
	"resource_ids" uuid[],
	"active" boolean DEFAULT true NOT NULL
);--> statement-breakpoint
CREATE TABLE "discount_code" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"code" text NOT NULL,
	"percent" smallint,
	"amount_cents" integer,
	"expires_on" date,
	"max_uses" integer,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "discount_code_venue_id_code_unique" UNIQUE("venue_id","code"),
	CONSTRAINT "discount_code_value" CHECK (num_nonnulls("discount_code"."percent", "discount_code"."amount_cents") = 1 and coalesce("discount_code"."percent", 1) between 1 and 100 and coalesce("discount_code"."amount_cents", 1) > 0)
);--> statement-breakpoint
ALTER TABLE "payment" ALTER COLUMN "booking_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "discount_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "discount_code_id" uuid;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "credit_id" uuid;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_credit_id_unique" UNIQUE("credit_id");--> statement-breakpoint
ALTER TABLE "credit" ADD CONSTRAINT "credit_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit" ADD CONSTRAINT "credit_buyer_id_user_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit" ADD CONSTRAINT "credit_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entry" ADD CONSTRAINT "credit_entry_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entry" ADD CONSTRAINT "credit_entry_venue_id_credit_id_credit_venue_id_id_fk" FOREIGN KEY ("venue_id","credit_id") REFERENCES "public"."credit"("venue_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_pack" ADD CONSTRAINT "credit_pack_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_code" ADD CONSTRAINT "discount_code_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_venue_id_credit_id_credit_venue_id_id_fk" FOREIGN KEY ("venue_id","credit_id") REFERENCES "public"."credit"("venue_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment" ADD CONSTRAINT "payment_target" CHECK (num_nonnulls("payment"."booking_id", "payment"."credit_id") = 1);