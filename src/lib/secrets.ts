/** Keys of other services that a venue gives us, encrypted in the database with a key derived from the server's secret. */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const master = () => {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret && process.env.NODE_ENV === 'production') throw new Error('BETTER_AUTH_SECRET is missing');
  return createHash('sha256').update(`integrations:${secret ?? 'local'}`).digest();
};

export function seal(text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', master(), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function open(sealed: string) {
  const all = Buffer.from(sealed, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', master(), all.subarray(0, 12));
  decipher.setAuthTag(all.subarray(12, 28));
  return Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]).toString('utf8');
}
