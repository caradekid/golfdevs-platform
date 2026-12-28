# Privacy and security

## Done
- Download your own data and delete your account (`/account`). Deleting anonymises: the figures stay, the person does not.
- Privacy notice (`/privacy`), in draft.
- Security headers (`next.config.ts`).
- Sign-in links: stored hashed; at most 30 per IP, 5 per email address from one IP and 20 per email address, every 10 minutes.
- There is only one cookie, the session one: no cookie banner is needed.
- Assistant connection (MCP): off at each venue until its owner turns it on; then, with the person's permission, read-only unless they also allow changes, no email addresses, revocable at `/account`. See [mcp.md](mcp.md).

## Still needed before publishing
- [ ] Data controller details (company name, tax ID, contact) and legal review of the notice.
- [ ] Data processing agreement between the site and each venue; and with hosting, email and payments.
- [ ] Record of processing activities and a breach plan (72 hours to notify).
- [ ] Retention periods: confirm them and delete only what has expired (expired sessions, sign-in links and attempts are deleted daily; the rest is kept).
- [ ] Terms of use and cancellation (draft at `/terms`, to be reviewed).
- [ ] State in the notice that the email provider (Resend) stores data in the United States.
- [ ] Hosting in the EU, HTTPS, tested backups and new keys.
- [ ] Confirm that the server receives the real IP (`x-forwarded-for`): the per-IP limit depends on it.
- [ ] CSP without `unsafe-inline` for scripts.
- [ ] Two-step verification for the team.
- [ ] The providers of the assistants a venue connects: cover them in the data processing agreement.
- [ ] Log what each assistant queries (today there is no record).
- [ ] Let the venue handle a deletion request from management.
