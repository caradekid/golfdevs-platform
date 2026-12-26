ALTER TABLE "membership" ADD COLUMN "stripe_account" text;--> statement-breakpoint
ALTER TABLE "payment" ADD COLUMN "stripe_account" text;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "stripe_account" text;--> statement-breakpoint
ALTER TABLE "venue" ADD COLUMN "stripe_ready" boolean DEFAULT false NOT NULL;