# Design

Follow these rules in every change to what people see. When a rule and a screen disagree, change the screen, or change the rule here first.

"Simplicity comes down to stripping away noise so what actually matters can breathe."

## Principles

- **Progressive disclosure.** Each screen shows only what the current step needs; the rest appears when asked for or when it becomes relevant.
- **Write less.** If someone can act without it, delete it. A secondary explanation goes in a tooltip.
- **Design less.** No decoration. Every mark on screen means something.
- **One key element per view.**
- **Easy to use.** What can be touched looks touchable before the pointer is over it.
- **Consistent.** Sibling screens are built from the same pieces.

## Writing

- Straightforward and literal. No cute headers, no jargon, nothing from inside the code.
- One concept, one word, the same everywhere ("Subscriptions", not also "Memberships").
- A button names its action ("Create event", not "Submit"; "Buy pack", not "Buy").
- No "·" between data and no zero-padded numbers ("01"). One line per fact, or a comma.
- Monospace only for text a machine reads: codes and IDs.

## Actions

- One filled button per view. When several cards offer the same action, all are outlined.
- The main action sits with the title; on a phone, beside it.
- The most likely next step comes first in a side sheet (book, in a client's file; collect, when something is owed).
- A control sits next to what it controls.

## Taste

What a designer checks after the rules are met.

- A zero is silence: a box, a part of a sum or a line worth €0.00 is not shown.
- One fact per line. A list of amounts is a column, never a run of commas.
- Links that add something read the same everywhere: "Add plan", "Add pack", without "+".
- On a phone the header gives way to the content: the first thing to act on is in view without scrolling.
- A field explains itself in its tooltip, not in a paragraph above the form.
- A long address or name ends in an ellipsis in a list; it never breaks mid-word. In an email it wraps.

## What shows and what folds

- Colour and badges only for meaning or an exception. The normal state has no label: if every row has a badge, nobody reads them.
- Withdrawn or inactive things fold under "Withdrawn (n)" or "Inactive (n)", at the end.
- A column or a figure appears only when it has something to say. A large figure earns its box by leading to a decision.
- A setting lives in one place. Order settings by how often they are used.
- Long lists end in "Show more".

## Layout

- Related things close together, clear space between groups.
- Minimal borders, never nested. No coloured left border, gradient, glow or pulsing dot.
- The whole row is clickable and shows it (an arrow).
- The layout does not move on hover.
- Tabs and filters live in the address, so a view can be shared. Names and emails never do.
- No modal on top of a modal.

## Before opening a pull request

- Look at the screen on a phone and on a desktop, with real data and with none.
- Count the filled buttons.
- Try to delete each sentence.
- Check that nothing is misaligned or wraps into a half-empty row.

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
- Subscriptions and packs: what is bought and its price in view; terms, fees, cancellation, gifts and redeeming folded away.
- Sign-in and home page: a single field and a single button; account and "Sign out" behind the icon.
- Your account: one screen (`src/app/account/settings.tsx`), shown on its own and inside management; name and language in view, the rest folded, "Sign out" last.
- Emails: one template (`src/lib/email-template.ts`): venue name (or wordmark), title, short text, details block, one button, links written as words (never a bare address), plain-text version. A confirmed booking's button is "Add to calendar" (`.ics`, `src/lib/calendar.ts`).

## Venue pages (player)

- A low header (photo, round logo, name, today's hours, then address and folded "About the club" on one line) and tabs stay on every section.
- Everything lines up in one column, `max-w-5xl`. Cards sit in a grid inside it.
- The day strip shows occupancy as a line per day; the chosen day is summed up in words under it, without counting slots.
- When every free slot of the day costs the same, the price is said once above the grid and the free slots are blank.
- On a phone the header is low and up to four simulators fit without scrolling sideways.
- At the foot, one quiet line credits golfdevs (`components/credit.tsx`), on the home page too; management has none.
- A card's whole top opens its details (`components/card.tsx`). A paid fee says nothing.

## Management

Every screen is made of the pieces in `manage/ui.tsx`:

- One header (`PageHead`): the title on the left; on the right what changes the view (day or month) and at most one filled button.
- Panels (`Panel`), one subject each, never one inside another. Only the figures that matter get their own box (`Stat`), on the dashboard and the till.
- Lists of rows (`Line`) where the whole row opens a side sheet (`Sheet`, at the bottom on a phone), kept in the address. No stack of folded "Edit" rows.
- Side column on desktop, drawer on mobile (`manage/nav.tsx`), every section in view and grouped: daily work, what is sold, how the venue is run.
- Calendar: "New booking" in the header, opens at the current time, "+" only under the pointer. Group and weekly bookings start from the same sheet.
- Clients: the whole row opens the person's file in the side sheet. The search stays in the page (names and emails never go in the address); the filter does go in it.
- Dashboard: three figures (charged minus refunded, occupancy, bookings); subscribers are under "More about money". Then the running total as a line (this month in blue, the previous one in grey), where the money comes from with its share, and when and which simulators fill up. One hue per chart.

## Common base (`src/app/globals.css`)

- Every secondary screen uses `Shell` (`src/components/shell.tsx`): back, title and content. In management, `Back` and the tabs.
- Controls: 44 px fields and 16 px text on mobile (so it does not zoom while typing), 40 px on desktop; 12 px radius.
- Several checkboxes together: `.chips`, with the question above. Row with a button on the right: `.item`. Changing day or month: `.date`.
- Motion: short and only to explain where something comes from (`.fade-in` when changing section, `.rise` on the booking bar, sheets and dropdowns). It is turned off if the system asks for reduced motion.
- What opens with animation closes with animation: sheets with `CloseLink` (also with Escape) and the booking bar with `leave` (`src/lib/motion.ts`).
- Waiting: the submit button shows a spinner; a venue's screens show a skeleton while loading. A link that changes something within the screen (day, month, slot) pulses until it arrives (`Pending`).
