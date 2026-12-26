ALTER TABLE "price_rule" ALTER COLUMN "cents_per_slot" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "price_rule" ADD COLUMN "durations" jsonb;--> statement-breakpoint
ALTER TABLE "price_rule" ADD COLUMN "group_prices" jsonb;--> statement-breakpoint
ALTER TABLE "price_rule" ADD CONSTRAINT "price_rule_kind" CHECK (("price_rule"."cents_per_slot" is null) = ("price_rule"."durations" is not null or "price_rule"."group_prices" is not null));