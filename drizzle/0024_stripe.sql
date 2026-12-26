ALTER TABLE "payment" ADD COLUMN "stripe_session" text;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "stripe_intent" text;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "stripe_refunded_cents" integer DEFAULT 0 NOT NULL;