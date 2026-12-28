# Connecting an assistant (MCP)

Address: `<BETTER_AUTH_URL>/api/mcp` (locally, `http://localhost:3000/api/mcp`).

It is **off at every venue** until its owner turns it on, under "Integrations" → "Claude and other assistants". While it is
off the venue is not listed, every query and proposal about it is refused, and turning it off discards what was waiting.
The history shows who turned it on or off, and when.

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

## What it can ask to change

Only with the change permission (`mcp:write`), and with the person's permissions and rules at that venue. The
assistant never changes anything: it leaves a proposal.

| Tool | What it proposes | Limits |
| --- | --- | --- |
| `book` | a booking for a player, who is notified | left unpaid |
| `move` | another time, day or simulator | the site's rules |
| `cancel` | cancelling and notifying | never if it would refund money or credit |
| `close_day` | closing a day | not if there are bookings |
| `reopen_day` | removing a closure | |

The proposal appears in management under "Approvals", where anyone on the team approves or discards it. The same
request made twice is one proposal. It lapses after 24 hours, and there can be 20 waiting per person. On approval
everything is checked again, under the permissions of whoever approves; the history records them and the assistant that
asked. Prices, opening hours, team, members and payments cannot be touched.

## How it is protected

- OAuth 2.1 (`@better-auth/mcp`). The token expires after 10 minutes and renews itself.
- Permissions are the person's at each venue, checked on every query.
- Disconnecting at `/account` cuts access at once. Deleting the account withdraws the permissions.
- 300 queries every 10 minutes per person, and 30 proposals.
- The change permission is checked both in the token and in what is granted today.

## Known risks

- Any program can register (that is how MCP clients work); it reaches nothing without the
  person accepting. The name shown on the permission screen is chosen by the program: check where
  it will "return to". Before publishing, confirm that the rate limit on access requests is active.
- Player and event names are written by people and could contain instructions for the model.
  The server warns that they are data.
- Approving is done on the website, signed in. A program that controls the person's browser could press the button.
- A proposal keeps the player's email until it is answered or lapses; deleting that account deletes it.
