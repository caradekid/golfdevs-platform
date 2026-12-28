# golfdevs

Open-source booking platform for indoor golf venues with simulators. One installation serves several venues, each with its
own calendar, prices and team.

- **Players:** book a simulator, pay, cancel, add it to their calendar, join events, buy credit and subscribe.
- **Venues:** calendar, till, clients, prices by time, duration and players, subscriptions, packs, gift cards, discount
  codes, events and a dashboard. Sales can be sent to accounting tools ([add yours](src/integrations/README.md)).
- **Four languages:** English, Spanish, Catalan and Galician.
- **Assistants:** a venue's team can connect one through MCP ([docs/mcp.md](docs/mcp.md)).

Status: early (0.x). Payments are simulated or Stripe test mode unless a published site is set up for real money
([docs/stripe.md](docs/stripe.md#taking-real-money)), which has not yet been tried with a real charge.

## Install with an assistant

Not a developer? Open an AI assistant that can run commands, such as Claude Code, and paste:

    Help me install golfdevs on my computer. Get it from https://github.com/caradekid/golfdevs-platform
    and follow docs/install.md.

It sets up a copy on your computer to try it ([docs/install.md](docs/install.md)).

## Running locally

Requirements: Node 22 and a running Postgres 16.

    nvm use
    npm install
    cp .env.example .env   # and fill in BETTER_AUTH_SECRET
    npm run db:setup
    npm run db:seed
    npm run dev

No email is sent locally: the sign-in link is printed in the server console.
Example users: owner@norte.test and owner@canary.test. Tests: `npm test`, and `npm run test:browser` (needs Google Chrome).

To publish it: [docs/deploy.md](docs/deploy.md).

## Isolation between venues

Every query on a venue's data goes through `withVenue` (src/db/tenant.ts).
The application uses the `golf_app` role, which does not own the tables and therefore cannot bypass RLS.

## Developer guides

How it is built, how to add an integration, how to publish it: [docs/](docs/README.md).

## Contributing

Found a problem or have an idea? Open an issue. To send code, see [CONTRIBUTING.md](CONTRIBUTING.md); for a security
problem, [SECURITY.md](SECURITY.md). Versions and what changed in each: [CHANGELOG.md](CHANGELOG.md).

## Licence

[GNU AGPL-3.0](LICENSE), Copyright (C) 2026 Eloy RS. If you run a modified version for others over a network, you must offer
them its source code: set `SOURCE_URL` to where yours is.

The GolfDevs name and logo are not covered by the licence: see [TRADEMARKS.md](TRADEMARKS.md).
