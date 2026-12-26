import { mcp } from '@better-auth/mcp';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { eq } from 'drizzle-orm';
import { nextCookies } from 'better-auth/next-js';
import { jwt, magicLink } from 'better-auth/plugins';
import { db } from '@/db/client';
import * as schema from '@/db/schema';
import { translator } from './i18n';
import { localeOfHeaders } from './i18n/server';
import { sendMail } from './mail';
import { MCP_RESOURCE, MCP_SCOPE, MCP_WRITE_SCOPE } from './mcp-config';
import { allowSignInLink } from './throttle';

// A passkey only works on the address it was created for
const site = new URL(process.env.BETTER_AUTH_URL ?? 'http://localhost:3000');

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  disabledPaths: ['/token'], // app permissions are only issued through OAuth
  // Emails sent later, without a browser at hand, use the language of the last sign-in
  databaseHooks: {
    // A sign-in link gives no name, and the calendar needs something to show
    user: { create: { before: async (user) => ({ data: { ...user, name: user.name || user.email } }) } },
    session: {
      create: {
        after: async (session, ctx) => {
          await db.update(schema.user).set({ locale: localeOfHeaders(ctx?.headers) }).where(eq(schema.user.id, session.userId));
        },
      },
    },
  },
  plugins: [
    jwt({ disableSettingJwtHeader: true }),
    // Lets a manager's LLM connect with their account; the person decides read only or changes too
    mcp({
      loginPage: '/sign-in',
      consentPage: '/consent',
      resource: MCP_RESOURCE,
      scopes: [MCP_SCOPE, MCP_WRITE_SCOPE, 'offline_access'],
      accessTokenExpiresIn: 600,
      // MCP clients register themselves; without the person's permission they can do nothing
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultScopes: [MCP_SCOPE, MCP_WRITE_SCOPE, 'offline_access'],
      clientRegistrationDefaultApplicationType: 'infer', // desktop apps return to http://localhost
    }),
    magicLink({
      storeToken: 'hashed', // reading the database does not let you sign in with pending links
      sendMagicLink: async ({ email, url }, ctx) => {
        // Both routes (form and API) pass here, so nobody can flood an inbox by requesting links
        if (!(await allowSignInLink(email, ctx?.headers?.get('x-forwarded-for')?.split(',')[0].trim()))) return;
        const t = translator(localeOfHeaders(ctx?.headers));
        // Coming from a venue's page, the email is theirs
        const slug = new URL(url).searchParams.get('callbackURL')?.match(/\/v\/([a-z0-9-]+)/)?.[1];
        const [from] = slug ? await db.select({ name: schema.venue.name }).from(schema.venue).where(eq(schema.venue.slug, slug)) : [];
        await sendMail(email, t('Your sign-in link'), {
          venue: from?.name, title: t('Sign in'), text: [t('Use this button to sign in. No password needed.')], button: { label: t('Sign in'), url },
          note: t('The link works once and expires in 5 minutes. If you didn’t ask for it, ignore this email.'),
        }, t.locale);
      },
    }),
    // An optional quicker way in; the email link always works
    passkey({ rpName: 'GolfDevs', rpID: site.hostname, origin: site.origin }),
    nextCookies(),
  ],
});
