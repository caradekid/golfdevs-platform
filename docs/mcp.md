# Connecting an assistant (MCP)

Address: `<BETTER_AUTH_URL>/api/mcp` (locally, `http://localhost:3000/api/mcp`).

The address is also in management, under "More" → "Connect assistant".

With Claude Code:

    claude mcp add --transport http golf http://localhost:3000/api/mcp
    claude mcp login golf

The assistant opens the browser, the person signs in with their email and chooses **Read only** or **Read and
change**. No keys are copied. An earlier connection can only read; to make changes it has to be connected again.

Locally, only programs on the same computer can connect. Web applications (claude.ai, ChatGPT)
need the site published with HTTPS, and they have not been tried.

## What it can read

| Tool | Who | What it returns |
| --- | --- | --- |
| `my_venues` | owner and staff | their venues |
| `calendar` | owner and staff | a day's bookings, with the player's name and payment status |
| `free_slots` | owner and staff | free periods per simulator |
| `month_summary` | owner only | revenue, occupancy, members and players (as numbers) |

Queries do not return email addresses.

## What it can change

Only with the change permission (`mcp:write`), and with the person's permissions and rules at that venue.

| Tool | What it does | Limits |
| --- | --- | --- |
| `book` | books for a player and notifies them | left unpaid |
| `move` | another time, day or simulator | the site's rules |
| `cancel` | cancels and notifies | never if it would refund money or credit |
| `close_day` | closes a day | not if there are bookings |
| `reopen_day` | removes a closure | |

Each change takes two calls: the first returns a summary and a code; the second, with that code,
makes it. The code is valid for that exact change for between 5 and 10 minutes. Prices, opening hours, team,
members and payments cannot be touched. The management history records which assistant made each change.

## How it is protected

- OAuth 2.1 (`@better-auth/mcp`). The token expires after 10 minutes and renews itself.
- Permissions are the person's at each venue, checked on every query.
- Disconnecting at `/account` cuts access at once. Deleting the account withdraws the permissions.
- 300 queries every 10 minutes per person, and 30 changes.
- The change permission is checked both in the token and in what is granted today.

## Known risks

- Any program can register (that is how MCP clients work); it reaches nothing without the
  person accepting. The name shown on the permission screen is chosen by the program: check where
  it will "return to". Before publishing, confirm that the rate limit on access requests is active.
- Player and event names are written by people and could contain instructions for the model.
  The server warns that they are data.
- The summary with a code forces two steps, but does not guarantee that a person says yes: a model
  could chain them. The real approval is the one the assistant program asks for before each
  tool; it is best not to turn it off for these.
- Repeating a call with the same code on a shared-seat simulator would create another booking.
