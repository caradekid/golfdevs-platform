# Integrations

Each collected sale of a venue can be sent to another tool (billing, accounting). The platform decides what to
send, when, and never twice; an integration only knows how to talk to its tool.

## Add one

1. Copy `holded.ts` to `<tool>.ts` and implement the `Integration` type from `types.ts`: `check` a key and `send` a
   sale. Throw `SendError` with the matching reason. When in doubt about whether a sale arrived, use `no_answer`:
   nobody retries it without looking first.
2. Add it to the list in `index.ts`.
3. Put its logo (square PNG) in `public/integrations/`.
4. Add a test like `tests/integrations.test.ts`, with a fake `fetch`. Never a real key in the code or the tests.

The screens, the storage and the retries need no changes. Today an integration authenticates with a single key and
receives sales; anything else (OAuth, calendars) means extending the type first.

A sale carries no personal data. Keep it that way unless the privacy notice is updated.
