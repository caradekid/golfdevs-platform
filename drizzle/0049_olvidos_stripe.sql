CREATE TABLE "stripe_leftover" (
	"customer" text PRIMARY KEY NOT NULL,
	"account" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
