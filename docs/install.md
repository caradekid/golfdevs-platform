# Install with an assistant

For someone who is not a developer, together with an AI assistant that can run commands, such as Claude Code. Open it
in an empty folder and paste:

    Help me install golfdevs on my computer. Get it from https://github.com/caradekid/golfdevs-platform
    and follow docs/install.md.

The result is a copy running on your computer only, to try it: nobody else can reach it and no money is taken.
Putting it online for a venue is a second step ([deploy.md](deploy.md)).

## For the assistant

You are guiding a person who may never have used a terminal.

- Speak their language, without jargon. One step at a time: say what it does, run it, check that it worked.
- Ask before installing anything on their computer.
- Never ask for a password or a key in the chat, and never print one. If one is needed, open the file and let them paste it.
- Do not change the code to get past an error. Read the message; if it is a fault in the project, help them open an issue.
- Stop only the programs you started. Do not delete databases that already exist.

### 1. Get the code and the tools

You need Git, Node in the version of [.nvmrc](../.nvmrc) and Postgres 16.

    git clone https://github.com/caradekid/golfdevs-platform.git
    cd golfdevs-platform

- **macOS:** with [Homebrew](https://brew.sh), `brew install git nvm postgresql@16` (follow what `nvm` and `postgresql@16`
  print about the shell), then `brew services start postgresql@16`.
- **Ubuntu or Debian:** install Git and Postgres with `apt`, Node with [nvm](https://github.com/nvm-sh/nvm). Create a
  Postgres user that can create databases and roles: `sudo -u postgres createuser --superuser "$USER"`, give it a
  password with `\password` in `psql`, and use `postgres://user:password@localhost:5432/...` as `DATABASE_URL_ADMIN`.
- **Windows:** use WSL with Ubuntu (`wsl --install`) and follow the line above inside it.

Then `nvm install`, `nvm use` and `npm install`.

### 2. Configure

    cp .env.example .env

In `.env`:

- `BETTER_AUTH_SECRET`: a random value. This writes it without showing it:
  `node -e "const f=require('fs');f.writeFileSync('.env',f.readFileSync('.env','utf8').replace(/^BETTER_AUTH_SECRET=.*$/m,'BETTER_AUTH_SECRET='+require('crypto').randomBytes(32).toString('base64')))"`
- `PLATFORM_ADMINS`: the person's email, so they can add their venue.
- If port 3000 is busy, use another one and put it in `BETTER_AUTH_URL`.

### 3. Start

    npm run db:setup
    npm run db:seed
    npm run dev

`db:seed` adds two invented venues to look around. Skip it if they want only their own.

Check that `http://localhost:3000/api/health` answers `{"ok":true}`, then open `http://localhost:3000`.

### 4. Sign in and add their venue

No email is sent on a local copy: after they ask for a sign-in link, it appears where `npm run dev` is running. Read it
there and give it to them.

- To see management with sample data: sign in as `owner@norte.test`.
- To add their own venue: sign in with their email and open `/new-venue`. [onboarding.md](onboarding.md) lists what to
  have at hand.

### 5. Leave them able to come back

Tell them how to start it another day (Postgres running, then `nvm use && npm run dev` in the folder) and how to stop it.

To update: `git pull`, `npm install`, `npm run db:setup`. What changed is in [CHANGELOG.md](../CHANGELOG.md).

## Before using it with a real venue

On your computer payments are simulated or Stripe test mode: no real money. Publishing needs accounts, keys, backups and
legal texts ([deploy.md](deploy.md)), and someone who looks after it.
