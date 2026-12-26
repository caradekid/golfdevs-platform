# Design

## Principles

- **Progressive disclosure.** Each screen shows only what the current step needs; the rest appears when the user asks for it or when it becomes relevant. The goal is a simple, minimal experience, without unnecessary cognitive load.

## Decisions

- Reference for the player: Airbnb's structure, without copying its brand.
- Components: shadcn/ui.
- Primary colour: dark blue (`--primary` in `src/app/globals.css`).

## How it is applied

- Booking: under each simulator only what changes the decision; the month only when it changes; players and price once a slot is chosen.
- Payment: breakdown only if the total differs from the price; extras, code and cancellation folded away; credit appears only if there is any.
- My bookings: day, time and simulator in view (and payment if outstanding); the rest under "Details and changes".
- Component for folding away: `src/components/more.tsx`.
- Events: name, when, price and action; details and withdrawal folded away; places only when few are left.
- Members and packs: what is bought and its price in view; terms, fees, cancellation, gifts and redeeming folded away.
- Sign-in and home page: a single field and a single button; account and "Sign out" behind the icon.
- Management: the everyday items in the bar (calendar, events, members, dashboard) and the rest under "More". A booking opens in a side sheet (at the bottom on mobile); move, cancel and create expand.
- Emails: one template (`src/lib/email-template.ts`): venue name (or wordmark), title, short text, details block, one button, links written as words (never a bare address), plain-text version. A confirmed booking's button is "Add to calendar" (`.ics`, `src/lib/calendar.ts`).

## Venue pages (player)

- A low header (photo, round logo, name, today's hours, then address and folded "About the club" on one line) and tabs stay on every section.
- Everything lines up in one column, `max-w-5xl`. Cards sit in a grid inside it.
- The day strip shows occupancy as a line per day; the chosen day is summed up in words under it.

## Writing and actions (player)

- No "·" between data: one line per fact, or a comma.
- One filled button per view. When several cards offer the same action, all are outlined.
- A card's whole top opens its details (`components/card.tsx`); long lists end in "Show more".
- A button names its action ("Buy pack", not "Buy"). The normal state gets no label (a paid fee says nothing).

## Management

Every screen is made of the pieces in `manage/ui.tsx`:

- One header (`PageHead`): the title on the left; on the right what changes the view (day or month) and at most one filled button.
- Panels (`Panel`), one subject each, never one inside another. Only the figures that matter get their own box (`Stat`), on the dashboard and the till.
- Lists of rows (`Line`) where the whole row opens a side sheet (`Sheet`), kept in the address. No stack of folded "Edit" rows.
- Dashboard: four figures (charged minus refunded, occupancy, bookings, subscribers), the running total as a line (this month in blue, the previous one in grey), where the money comes from with its share, when and which simulators fill up. One hue per chart.
- Side column on desktop, drawer on mobile (`manage/nav.tsx`), every section in view and grouped: daily work, what is sold, how the venue is run.
- Clients: the whole row opens the person's file in the side sheet. The search stays in the page (names and emails never go in the address); the filter does go in it.

## Common base (`src/app/globals.css`)

- Every secondary screen uses `Shell` (`src/components/shell.tsx`): back, title and content. In management, `Back` and the tabs.
- Controls: 44 px fields and 16 px text on mobile (so it does not zoom while typing), 40 px on desktop; 12 px radius.
- Several checkboxes together: `.chips`, with the question above. Row with a button on the right: `.item`. Changing day or month: `.date`.
- Motion: short and only to explain where something comes from (`.fade-in` when changing section, `.rise` on the booking bar, sheets and dropdowns). It is turned off if the system asks for reduced motion.
- What opens with animation closes with animation: sheets with `CloseLink` (also with Escape) and the booking bar with `leave` (`src/lib/motion.ts`).
- Waiting: the submit button shows a spinner; a venue's screens show a skeleton while loading. A link that changes something within the screen (day, month, slot) pulses until it arrives (`Pending`).
