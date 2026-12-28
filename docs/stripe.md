# Stripe payments

Without a key, payment is simulated on the site itself. With a test key, Stripe's pages are shown and no money moves.
Real money needs a published site set up as in [Taking real money](#taking-real-money).

## Trying it on your computer

1. Create an account at <https://dashboard.stripe.com/register>. Test mode does not require activating it or giving bank details.
2. With the **Test mode** (or *sandbox*) switch on, go to **Developers → API keys** and copy the *Secret key*, the one starting with `sk_test_`.
3. In the project folder create the file `.env.local` with one line:

   ```
   STRIPE_SECRET_KEY=sk_test_...
   ```

   Do not paste it into any chat. The file is not pushed to GitHub.
4. Restart the site and book a slot. Pressing pay opens the Stripe page. Card `4242 4242 4242 4242`, a future date and any CVC. With `4000 0000 0000 0002` it is declined.
5. Cancel the booking and check in Stripe, under **Payments**, that the refund appears.

On your computer the payment is confirmed when you return from Stripe to the site. If you close the tab before returning, it is not confirmed: Stripe cannot notify a home computer.

## On the published site

In addition to `PAGOS_SIMULADOS=si`:

1. In Stripe, **Developers → Webhooks**, add the destination `https://YOUR-DOMAIN/api/stripe` with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed` and `customer.subscription.deleted`.
2. In the hosting panel set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (the *Signing secret*, `whsec_…`).

## Each venue's own account (Stripe Connect)

1. In the platform's Stripe dashboard, open **Connect** and turn it on (it asks you to accept Stripe's terms).
2. In the venue's **Integrations → Stripe**, the owner presses **Connect Stripe** and fills in Stripe's pages. In test mode Stripe offers made-up data.
3. From then on that venue's payments, refunds and subscriptions happen inside its account. In test mode a venue that has not connected still charges into the platform's test account; with real money it takes payment at the venue.
4. On a published site, add a second webhook destination for events from **Connected accounts**, with the same address and events, and put its signing secret in `STRIPE_CONNECT_WEBHOOK_SECRET`.

## How it works

- The card is typed on the Stripe page; the site never sees it.
- The server calculates the amount. A payment is only accepted after asking Stripe.
- The slot is held for 31 minutes while paying (Stripe does not allow less than 30), and at most during the first hour of the booking.
- If by the time the payment arrives it can no longer be delivered (slot lost, total changed), it is refunded in full.
- Cancelling or changing to something cheaper returns the money in Stripe. If Stripe fails, an alert arrives by email and it is retried with the next cancellation or change at that venue.
- The minimum by card is €0.50.
- A signed-in player can tick on Stripe's page to save the card, and remove it there. Anyone else with the payment link sees no saved cards. Deleting an account deletes the Stripe customer.
- Subscriptions: the first month is paid on the Stripe page, which keeps the card and charges it every month. A later month appears on the site when Stripe says it has charged it (`invoice.paid`), so on your own computer it does not appear.
- If a monthly charge fails, the player gets an email with a link to pay it and the team is told. When Stripe gives up and ends the subscription, the benefits stop. How often it retries is set in Stripe (**Billing → Revenue recovery**): choose to cancel the subscription when retries run out.
- Cancelling on the site stops the charges at the end of the paid month.
- A subscriber changes the card from **Subscriptions → Payment card**, on a Stripe page. Later charges and retries use it.
- The owner can disconnect the account in **Integrations → Stripe**, once no subscription is still charging it, or has a charge Stripe is retrying. The account
  stays in Stripe and what was charged there can still be refunded. Connecting again creates a new account.

## Taking real money

Only on a published site of its own, **with an empty database** (test accounts and cards stored there do not work with
live keys). Each venue is paid into its own Stripe account; a venue that has not connected one takes payment at the
venue, and nothing is ever charged into the platform's account. The platform takes no commission.

1. In the platform's Stripe account, activate it and turn on **Connect** for live mode.
2. Add the two webhook destinations described above, in live mode.
3. In the hosting panel, for the production environment only, set `PAGOS_REALES=si`, `STRIPE_SECRET_KEY` (`sk_live_…`),
   `STRIPE_WEBHOOK_SECRET` and `STRIPE_CONNECT_WEBHOOK_SECRET`. Do **not** set `PAGOS_SIMULADOS`. Never paste keys into
   a chat or a file in the repository.
4. Each venue's owner presses **Integrations → Stripe → Connect Stripe**, finishes Stripe's pages and then sets
   **Settings → How players pay** to **Online**.
5. Make one small real booking, check it in the venue's Stripe account, cancel it and check the refund.

The site does not start if the live key, `PAGOS_REALES` and the webhook secrets do not match. A live key is never used
on your own computer or on a preview deployment.

## Still missing

- The privacy notice and terms are drafts for a professional to review.
