import { passkeyClient } from '@better-auth/passkey/client';
import { createAuthClient } from 'better-auth/client';

export const passkeys = createAuthClient({ plugins: [passkeyClient()] });

/** The person closed the device's prompt: nothing to report. */
export const dismissed = (code?: string) =>
  ['AUTH_CANCELLED', 'ERROR_CEREMONY_ABORTED', 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY'].includes(code ?? '');
