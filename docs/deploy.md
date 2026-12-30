# Publishing the site

Prices and terms checked on 25-12-2026; look at them again before signing up.

## What you sign up for

| Piece | Provider | For testing | With a real venue |
| --- | --- | --- | --- |
| Site | [Vercel](https://vercel.com/pricing), Frankfurt | €0 (Hobby, non-commercial use only) | Pro, $20/month + tax |
| Database | [Neon](https://neon.com/pricing), Frankfurt | €0 (only 6 h of point-in-time restore) | Launch, usage-based (up to 7 days) |
| Email | [Resend](https://resend.com/pricing), Ireland | €0 (100 a day, 3,000 a month) | $20/month if exceeded |
| Domain | any | paid, yearly (needed to send email) | the same one |

- Vercel's terms limit Hobby to [personal or non-commercial](https://vercel.com/legal/terms) use.
- Resend stores account and sending data in the United States even if the email is sent from Ireland:
  the privacy notice has to say so.
- Alternative: a single server of your own (site and database). Cheaper on the bill, more work to maintain.

## Steps

The accounts are created by their owner. Keys go in each provider's panel or in `.env.publicada`
(not pushed to GitHub); never through chat.

1. **Domain.** Buy it.
2. **Resend.** Create the account, add the domain (Ireland region), copy the DNS records to where you bought
   the domain and create an API key.
3. **Neon.** Create a project in Frankfurt with **Postgres 16**. Copy the direct connection (owner user)
   and the pooled one (with `-pooler`). The project Neon creates on sign-up is in the United States and
   cannot be moved: create another one.
4. On this computer, create `.env.publicada`:

       DATABASE_URL_ADMIN=<direct connection of the owner user>
       DATABASE_URL=<pooled connection, changing user and password to golf_app and a new one>

   The password: `openssl rand -hex 24`. Then create the app user and the tables:

       set -a; . ./.env.publicada; set +a; npm run db:setup

   Only on a test site, with the two invented venues and you as the owner:

       TEST_SITE=si SEED_OWNER=you@email npm run db:seed

   Close that terminal when you finish: it is still pointing at the published database.
5. **Vercel.** Before copying the variables, check that no example value is left (`TU-DOMINIO`), and close
   any editor that has the file open, or it can save an old version over your changes.
   Import the repository and add these variables:

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | the same `golf_app` one (pooled) |
   | `BETTER_AUTH_URL` | `https://your-domain`, with no trailing slash |
   | `BETTER_AUTH_SECRET` | `openssl rand -base64 32`, a new one |
   | `RESEND_API_KEY` | the Resend key |
   | `MAIL_FROM` | `bookings@your-domain` (the sender name is the venue's) |
   | `PLATFORM_ADMINS` | your email: you will be able to sign up venues at `/new-venue` |
   | `PAGOS_SIMULADOS` | `si` on the test site only |
   | `AVISOS_EMAIL` | optional: who receives error alerts (otherwise `PLATFORM_ADMINS`) |
   | `LEGAL_NAME`, `LEGAL_EMAIL` | who runs the site, shown in `/privacy` and `/terms` |
   | `LEGAL_TAX_ID`, `LEGAL_ADDRESS` | only once it does business: Spanish law then asks for them |
   | `SOURCE_URL` | where your copy of the code is; shows a link on the home page (AGPL) |
   | `CRON_SECRET` | `openssl rand -hex 32`: without it the reminder emails do not go out |

   Vercel then sends the reminders once a day (`vercel.json`, 16:00 UTC): one for each booking of the next day.

   Do not set `DATABASE_URL_ADMIN` in Vercel. Add the domain to the project, without the redirect to `www`
   (it must match `BETTER_AUTH_URL`).
6. **Check:** `https://your-domain/api/health` responds `{"ok":true}`; sign in with your email; make a booking;
   connect an assistant.

If a variable is missing or the app uses the database owner user, the server does not start and the log says why.

## Later changes

Vercel publishes every change to `main`. If it brings migrations, run the `db:setup` from step 4 first.

## Backups

    set -a; . ./.env.publicada; set +a; npm run db:backup
    npm run db:backup:check -- copias/<file>.dump

The first saves a copy in `copias/`; the second restores it into a temporary database on your computer.
They contain personal data: keep them encrypted and delete old ones. These two are by hand; the real site also has a
daily one (below).

## The real site

The published site is a test one: invented venues and pretend payments. A real club needs its own, so that trying
things never touches its data.

| | Test | Real |
| --- | --- | --- |
| Vercel project | the one there is | a new one, same repository, on the Pro plan |
| Publishes | every change to `main` | the branch `real`, moved forward only after seeing the change on test |
| Neon project | the one there is | a new one (Frankfurt, Postgres 16), paid plan for 7 days of restore |
| `PAGOS_SIMULADOS` | `si` | not set |
| `PAGOS_REALES` | not set | `si`, only once [stripe.md](stripe.md#taking-real-money) is done |
| Invented venues | yes | never: do not run `db:seed` |

Keys are new ones, not copies of the test ones: `BETTER_AUTH_SECRET`, `CRON_SECRET`, the Resend key and the
database passwords. The database address goes in its own file, `.env.real` (not pushed to GitHub).

To publish on the real site, with its migrations first:

    (set -a; . ./.env.real; set +a; npm run db:setup)
    git push origin main:real

**Daily backup.** It only runs in a private repository, so that nobody else can download the copies: with a public
clone of the code, keep a private copy for this. In that private repository, on GitHub, under Settings, Secrets and
variables, Actions:

1. Add the secrets `BACKUP_DATABASE_URL` (the direct connection of the real database) and `BACKUP_PASSPHRASE`
   (`openssl rand -hex 32`).
2. Keep the passphrase outside GitHub too, in a password manager: GitHub never shows it again, and without it no copy
   can be opened.
3. Add the variable `COPIAS_ACTIVAS` with the value `si`.

Until that variable exists the "Backup" task shows as skipped. From then on it copies the database every night, checks
that it restores and keeps it encrypted for 30 days; if a secret is missing or no copy is written, it fails and GitHub
emails you. Run it once by hand (Actions, Backup, Run workflow) and check there is a file to download. To open it:

    BACKUP_PASSPHRASE=... openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in golf-....dump.enc -out golf.dump
    npm run db:backup:check -- golf.dump

GitHub then stores personal data (encrypted, in the United States): the privacy notice has to say so.

**After restoring a copy, repeat the account deletions made after it was taken**: the copy brings those people's data
back. Before replacing the damaged database, if it can still be read, list the deleted accounts:

    psql "$DATABASE_URL_ADMIN" -Atc "select id from \"user\" where email like '%@borrado.invalid'" > deleted.txt

Once restored, with `DATABASE_URL_ADMIN` pointing to the restored database, delete them again:

    while read -r id; do echo "select forget_user(:'id')" | psql "$DATABASE_URL_ADMIN" -v id="$id"; done < deleted.txt

If the old database cannot be read, repeat the deletions people asked for by email since the copy. Those made by the
players themselves cannot be known then.

## Before real people come in

- Privacy notice and terms reviewed ([privacy.md](privacy.md)).
- Real payments: each venue pays at the venue until it connects its own Stripe account and the site is set up for real
  money ([stripe.md](stripe.md#taking-real-money)). New venues there start with payment at the venue.
- An external monitor on `/api/health`, set up: UptimeRobot free plan, every 30 minutes, alert by email to the owner.
  It covers the outages in which the error alert cannot get out. Keep the interval: each check wakes the database, and
  checking every 5 minutes would likely use up Neon's free compute hours. The alert carries no customer data; the detail
  stays in the Vercel logs.
- The real venue is signed up at `/new-venue`.

## Payments

To show the Stripe payment page in test mode, follow [stripe.md](stripe.md). Without keys, payment is simulated on the site.
