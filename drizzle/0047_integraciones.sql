CREATE TABLE "integration_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"secret" text NOT NULL,
	"vat_percent" smallint NOT NULL,
	"connected_at" timestamp with time zone NOT NULL,
	CONSTRAINT "integration_link_once" UNIQUE("venue_id","provider")
);
--> statement-breakpoint
CREATE TABLE "integration_sale" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"venue_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"payment_id" uuid NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"sent_cents" integer NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "integration_sale_once" UNIQUE("venue_id","provider","payment_id")
);
--> statement-breakpoint
ALTER TABLE "integration_link" ADD CONSTRAINT "integration_link_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_sale" ADD CONSTRAINT "integration_sale_venue_id_venue_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venue"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integration_sale" ADD CONSTRAINT "integration_sale_payment_id_payment_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payment"("id") ON DELETE cascade ON UPDATE no action;