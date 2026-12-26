import '../scripts/env';
import { createHash, createHmac, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '@/db/client';
import { passkey, session, user } from '@/db/schema';
import { deleteAccount, exportData } from '@/lib/account';
import { auth } from '@/lib/auth';

const admin = new Client({ connectionString: process.env.DATABASE_URL_ADMIN });
const a = () => drizzle(admin);
const id = 'pk-ana';
const site = new URL(process.env.BETTER_AUTH_URL ?? 'http://localhost:3000');

beforeAll(async () => {
  await admin.connect();
  await a().delete(user).where(eq(user.id, id));
  await a().insert(user).values({ id, name: 'Ana', email: 'ana@passkey.test' });
});
afterAll(async () => {
  await a().delete(user).where(eq(user.id, id));
  await admin.end();
  await pool.end();
});

// A minimal device: the same messages a phone or laptop sends, made here
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest();
const head = (major: number, n: number) => Buffer.from(n < 24 ? [(major << 5) | n] : n < 256 ? [(major << 5) | 24, n] : [(major << 5) | 25, n >> 8, n & 255]);
const cbor = (value: unknown): Buffer => {
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  const map = value as Map<unknown, unknown>;
  return Buffer.concat([head(5, map.size), ...[...map].flatMap(([k, v]) => [cbor(k), cbor(v)])]);
};
const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const credential = randomBytes(16);
const authData = (flags: number, counter: number, extra = Buffer.alloc(0)) =>
  Buffer.concat([sha(site.hostname), Buffer.from([flags, 0, 0, 0, counter]), extra]);
const clientData = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin: site.origin }));
const b64 = (data: Buffer) => data.toString('base64url');

async function call(path: string, cookie: string, body?: unknown) {
  const res = await auth.handler(new Request(`${site.origin}/api/auth${path}`, {
    method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
    headers: { cookie, origin: site.origin, 'content-type': 'application/json' },
  }));
  const cookies = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return { status: res.status, data: await res.json(), cookies };
}

async function signedIn() {
  const token = randomBytes(24).toString('hex');
  await a().insert(session).values({ id: `s-${token}`, userId: id, token, expiresAt: new Date(Date.now() + 3600_000) });
  const { secret, authCookies } = await auth.$context;
  return `${authCookies.sessionToken.name}=${encodeURIComponent(`${token}.${createHmac('sha256', secret).update(token).digest('base64')}`)}`;
}

describe('passkeys', () => {
  it('is created when signed in, then signs in on its own, and goes with the account', async () => {
    // Nobody can add one without being signed in
    expect((await call('/passkey/generate-register-options', '')).status).toBe(401);

    const me = await signedIn();
    const create = await call('/passkey/generate-register-options', me);
    const jwk = keys.publicKey.export({ format: 'jwk' });
    const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, 'base64url')], [-3, Buffer.from(jwk.y!, 'base64url')]]));
    const attested = Buffer.concat([Buffer.alloc(16), Buffer.from([0, credential.length]), credential, cose]);
    const added = await call('/passkey/verify-registration', `${me}; ${create.cookies}`, {
      name: 'Mac',
      response: {
        id: b64(credential), rawId: b64(credential), type: 'public-key', clientExtensionResults: {},
        response: {
          clientDataJSON: b64(clientData('webauthn.create', create.data.challenge)),
          attestationObject: b64(cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData(0x45, 0, attested)]]))),
        },
      },
    });
    expect(added.status).toBe(200);
    expect((await exportData(id)).passkeys.map((k) => k.device)).toEqual(['Mac']);

    const ask = await call('/passkey/generate-authenticate-options', '');
    const data = clientData('webauthn.get', ask.data.challenge);
    const auth1 = authData(0x05, 1);
    const entered = await call('/passkey/verify-authentication', ask.cookies, {
      response: {
        id: b64(credential), rawId: b64(credential), type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: b64(data), authenticatorData: b64(auth1), signature: b64(sign('sha256', Buffer.concat([auth1, sha(data)]), keys.privateKey)) },
      },
    });
    expect(entered.status).toBe(200);
    expect(entered.data.user.email).toBe('ana@passkey.test');

    await deleteAccount(id, false);
    expect(await a().select().from(passkey).where(eq(passkey.userId, id))).toHaveLength(0);
  });
});
