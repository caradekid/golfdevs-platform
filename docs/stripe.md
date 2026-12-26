# Stripe payments in test mode

No real money is charged. The site only accepts test keys (`sk_test_…`); with a live one it does not use it and, when published, it does not start.

Without a key, everything works as before: payment is simulated on the site itself.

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
2. In the venue's **Settings → Card payments**, the owner presses **Connect Stripe** and fills in Stripe's pages. In test mode Stripe offers made-up data.
3. From then on that venue's payments, refunds and subscriptions happen inside its account. A venue that has not connected still charges into the platform's test account; that must not be possible with real money.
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

## What is missing to take real money

- **Changing card:** a player cannot yet replace the saved card from the site.
- **Disconnecting a venue's account** from the site.
- Stripe receives the player's email address: before real payments it must be named in the privacy policy.
