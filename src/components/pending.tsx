'use client';

import { useLinkStatus } from 'next/link';

/** Goes inside a <Link>: while navigation is in progress, the link pulses (see globals.css). */
export default function Pending() {
  return useLinkStatus().pending ? <span aria-hidden className="pending-dot" /> : null;
}
