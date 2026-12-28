# Changelog

Versions follow `0.MINOR.PATCH` until the first real venue uses it: MINOR for something new, PATCH for a fix.

## 0.14.1

- Disconnecting Stripe waits while a charge for a cancelled subscription is still being retried.
- Going back to an earlier card-change link no longer brings the old card back.

## 0.14.0

- Subscribers can change the card their subscription is charged to.
- The owner can disconnect the venue’s Stripe account, once no subscription is still charging it.

## 0.13.0

- “Withdraw from contract here”, at the foot of the venue page and in the receipt: a subscription, pack or gift card bought online can be withdrawn from within 14 days, and what has not been used is refunded (required from 25 January 2027).

## 0.12.0

- A published site can take real money (`PAGOS_REALES=si` and a live Stripe key). Each venue is paid into its own Stripe account; until it connects one, players pay at the venue. Test sites work as before. See [docs/stripe.md](docs/stripe.md#taking-real-money).

## 0.11.0

- The AI assistant connection is off at every venue until its owner turns it on. While it is off, nothing from that venue reaches an assistant. Venues that had one connected have to turn it on again.

## 0.10.0

- A guide to install golfdevs on your computer with an AI assistant ([docs/install.md](docs/install.md)).
- The venue and home pages say "Bookings by golfdevs" at the foot, linked to golfdevs.com, like the emails.

## 0.9.2

- History is shown in the reader’s language, with its dates and amounts, including what was already recorded.

## 0.9.1

- Emails fit a phone: a long address or code wraps, and the venue's name and the footer line up with the text.
- On a phone the main button no longer touches the date under it, the venue's four tabs fit, and long addresses end in an ellipsis in Subscriptions.
- Occupancy under one percent reads "<1%", and hours use the reader's decimal mark.

## 0.9.0

- The team can book someone without an email, with a name and optionally a mobile. Nothing is sent to them.
- A booking taken at the desk can be left to pay at the venue.
- Emails come from the venue by name, also the sign-in link asked from its page.
- A new player without a name shows with their email in the calendar, not blank.
- Tests that book and collect in a real browser (`npm run test:browser`).

## 0.8.1

- Terms and privacy: the open points are filled in (age, VAT, 14-day withdrawal, unused credit, transfers outside the EU, retention). Still a draft until a professional reviews it.

## 0.8.0

- Design: a lower venue header, no €0.00 boxes, one fact per line, and the same wording for every "Add" link.
- At venues that take payment there: players sign up to paid events and the team collects them at the till; packs are bought at the desk.
- When collecting a booking, the team can use the player’s credit.
- Fixed: the calendar had lost "Mark as paid at venue" at those venues.

## 0.7.0

- Each venue chooses how players pay. At the venue: players book without a card and pay when they arrive; nothing is sold online.

## 0.6.0

- "Your account": name, language, passkeys, other devices, connected apps, your data and account deletion in one place, also inside management.
- Signing out takes you to the sign-in page.

## 0.5.0

- Passkeys: create one under "Your data" and sign in with your fingerprint, face or screen lock. The email link keeps working.
- Catalan and Galician: one word for a pack, a venue, a payment and redeeming; buttons worded the same way.
- Spanish: "local" and "correo" everywhere; "Copiado" after copying a link or a code.

## 0.4.4

- Booking: a single price is said once, free slots are blank, and four simulators fit on a phone.
- Venue pages have a lower header on phones; packs, credit and subscriptions share one width.

## 0.4.3

- Withdrawn plans, packs, extras and codes, and inactive simulators, are folded away.
- Stripe is connected from "Integrations"; "Settings" starts with opening hours.
- The dashboard shows three figures, and "Owes" only appears among clients when somebody owes.

## 0.4.2

- The calendar has a "New booking" button, opens at the current time and shows "+" only under the pointer.
- Group and weekly bookings are made from the calendar; "Groups & series" leaves the menu.
- A client's file starts with "Book for this client", and the till names each way of paying once.

## 0.4.1

- Management screens share one width and one header: the title matches the menu, and the main action is top right.
- "Team" lists people and opens each one in a side panel; "Import clients" opens from the header.

## 0.4.0

- Each venue writes its business details, which players see under "Legal details".
- A "Set up" list for a new venue, and its booking link with a QR code and a button to paste into its website.
- Owners import their clients by pasting rows from a spreadsheet.

## 0.3.0

- An assistant no longer changes anything by itself: what it asks for waits under "Approvals" in management until someone
  on the team approves it, for up to 24 hours.

## 0.2.1

- Security and privacy fixes: payment checks, sign-in limits, what a payment link shows, fewer personal details in logs.
- Expired sessions and links are deleted each day; the data download is more complete.
- Emails link to the privacy notice, which now lists all providers and cookies.

## 0.2.0

- Terms of use at `/terms` and an updated privacy notice, both drafts awaiting a professional review.
- Who runs the site is read from `LEGAL_NAME`, `LEGAL_EMAIL` and, optionally, `LEGAL_TAX_ID` and `LEGAL_ADDRESS`.

## 0.1.0

First public version: booking for players in four languages; management with calendar, till, clients, groups, events,
subscriptions, offers, team, history and dashboard; Stripe in test mode; reminders; assistants through MCP; and
integrations, starting with Holded.
