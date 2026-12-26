# Architecture

One Next.js application and one Postgres database serve every venue.

## Pieces

| Piece | Used for |
| --- | --- |
| Next.js (App Router, server actions) | screens and server, in one project |
| Postgres 16 with drizzle | data and migrations |
| better-auth | sign-in by email link or passkey, and OAuth for assistants |
| Resend | email; without a key, locally, it is printed in the console |
| Stripe | payments, test mode only; without a key they are simulated |
| Vercel | hosting and the daily reminder job (`vercel.json`) |

## Where things are

| Path | What is there |
| --- | --- |
| `src/app/v/[slug]/` | player screens; `manage/` holds the team's |
| `src/app/api/` | sign-in, calendar files, Stripe notices, reminders, assistants, health check |
| `src/lib/` | business rules: bookings, pricing, payments, members, figures |
| `src/lib/i18n/` | translations; the English sentence is the key |
| `src/integrations/` | one file per accounting or billing tool |
| `src/db/`, `drizzle/` | schema and migrations |
| `tests/`, `e2e/` | tests of the rules, and journeys clicked through in a browser |

## Venues are isolated in the database

Data that belongs to a venue is protected with Postgres row level security (RLS).

- The application connects as `golf_app`, which does not own the tables and cannot bypass RLS. In production it refuses to start
  otherwise (`src/lib/startup.ts`).
- Venue data is read and written inside `withVenue(venueId, work)` (`src/db/tenant.ts`), which sets the venue for
  the transaction.
- The team's operations check the person's role (`src/lib/staff.ts`).

## Rules the code keeps

- Money is in cents. Times are stored in UTC and shown in the venue's time zone.
- The database itself rejects two confirmed bookings that overlap on a simulator.
- Deleting an account anonymises it (`forget_user`). New personal data has to be added there and to the download.

## Changing the database

1. Edit `src/db/schema.ts` and run `npm run db:generate`. Review the SQL: foreign keys can come out in the wrong order.
2. A new table needs a second migration with its policies and its `grant` to `golf_app`
   (`npx drizzle-kit generate --custom`).
3. Run `npm run db:setup`.

## Tests

`npm test` runs against the local database. Test files run in parallel and share it, so a test that moves the clock
forward needs its own venue. `npm run test:browser` needs Google Chrome.
