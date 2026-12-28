# Project context

Starting point for picking it up (person or assistant): what has been decided and what is left.

## How we work

- Code and documents are in English. Screens and emails come in English, Spanish, Catalan and Galician: the browser's
  language unless the person picks another, English otherwise. The English sentence is the key (`src/lib/i18n/`); a test
  fails if a sentence has no translation. History entries are stored in English and translated when read (`src/lib/history.ts`). What venues write is
  not translated, nor are exports or alerts.
  Catalan, Galician and the privacy text still need review by a native speaker (the two languages have only had an AI pass).
- One branch and one pull request per change. Each one that changes the app raises the version in `package.json` and adds
  its entry to [CHANGELOG.md](../CHANGELOG.md); merging publishes the release.

## Decisions

- Two invented example venues (Norte Indoor Golf and Canary Swing).
- Simulated payments, or Stripe in test mode if there is a key ([stripe.md](stripe.md)); never live keys in development.
- Real money only on a published site with `PAGOS_REALES=si`, into each venue's own Stripe account; an unconnected venue
  takes payment at the venue. The platform takes no commission.
- No hardware (locks, simulator lock screens): venues have staff.
- A subscriber can change the card charged every month. The owner can disconnect Stripe once nothing is still charging it.
- Saved card only to pay faster, no deposit. Cards live in Stripe, in the account that charges.
- Integrations send each collected sale once, with no personal data; one file per tool
  ([README](../src/integrations/README.md)). MCP stays apart.
- The assistant is off at each venue until its owner turns it on; no feature flag service for it.
- An assistant only proposes changes; a person on the team approves them in management ([mcp.md](mcp.md)).
- Anyone may install it, with an assistant if not a developer ([install.md](install.md)); the line "Bookings by golfdevs"
  is shown by default and may be kept or removed ([TRADEMARKS.md](../TRADEMARKS.md)).
- Design: see [design.md](design.md).

## Rate rules

Each price band is either fixed (per slot, as before) or carries a table by duration (total for the session), by number of players
(per person per hour), or both; with both, the duration one is for someone playing alone.
Outside the table: the cheapest combination of durations, and the last per-person price for larger groups.
A booking spanning two bands takes the proportional share of each. Members, packs and codes apply on top of that price.
Existing bookings do not change. The calculation is in `src/lib/pricing.ts`.

## Where things are

[architecture.md](architecture.md). Running locally: [README](../README.md).

## Technical rules that must not be broken

- All venue data is accessed with `withVenue`; the app uses the `golf_app` role, subject to RLS.
- A new table needs a migration with a `grant` to `golf_app` (`drizzle-kit generate --custom`).
- Money in cents; times in UTC, shown in the venue's time zone.
- No double bookings: the database guarantees it.
- Deleting an account anonymises it (`forget_user`): if new personal data is stored, include it there and in the download.

## Things that have already caused trouble

- `next build` may create `AGENTS.md`: do not commit it.
- drizzle-kit sometimes orders foreign keys wrongly in the migration: review the SQL.
- The MCP protocol and `@better-auth/mcp` change quickly: check the current documentation before touching them.

## What is left

**Before a real venue uses it**
- The first venue takes payment at the venue (Settings, "How players pay"). There, packs are sold at the desk, the
  team uses the credit when collecting, and event sign-ups are owed until collected; gift cards are not sold. The team
  can book someone who phones with just a name (and mobile); such a client cannot sign in, and if they later sign up
  with an email it is a separate account.
- Signing up a venue: [onboarding.md](onboarding.md).
- A production environment separate from the test site, with backups that have been restored ([deploy.md](deploy.md)).
- Real payments are built but not tried with a real charge: follow [stripe.md](stripe.md#taking-real-money) on the real
  site and make one small booking and refund.
- Legal: privacy ([privacy.md](privacy.md)) and terms of use (`/terms`) are drafts for a professional to review. Proposed
  answers are written in and still need that review: 18 to pay, prices include VAT, 14 days to withdraw from online
  subscriptions, packs and gift cards (unused part back), no refund of credit after that, transfers under the Data Privacy
  Framework or standard clauses, 6 years of accounting records. The withdrawal button required from 25 January
  2027 (RDL 44/2026) is built; the review has to confirm how the refund is worked out (packs: by credit unused;
  subscriptions: by days or hours gone, whichever is more) and that bookings already made keep the subscriber price. Each venue writes its own business details in Settings.
  Before a real venue: the owner's `LEGAL_TAX_ID` and `LEGAL_ADDRESS`. Invoices go through the integrations.
- Outage watch: UptimeRobot on `/api/health` is set up ([deploy.md](deploy.md)). DMARC is published for golfdevs.app, and
  the owner's name and email show on `/privacy` and `/terms`.
- Holded has only been tried against a fake: check with a real account whether prices are expected without VAT, the tax
  codes and whether receipts stay as drafts.

**Later**
- Own brand and address per venue; a platform dashboard.
- Retention periods for bookings and accounts (only expired sessions and links are deleted). Two-step verification for the team (passkeys are optional and the email link still works, so they do not replace it), and an external security review.
- Log what each assistant queries.
- Browser failures (as opposed to server ones) raise no alert.
