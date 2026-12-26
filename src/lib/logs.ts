/** Server logs are kept by the hosting provider: no email addresses or query values in them. */
import { inspect } from 'node:util';

export const scrub = (value: unknown) => (typeof value === 'string' ? value : inspect(value, { depth: 4, breakLength: Infinity }))
  .replace(/params:[^\n]*/g, 'params: ‹…›')
  .replace(/[^\s@"'(<=]+(@|%40)[^\s@"')>,]+\.[a-z]{2,}/gi, '‹email›');

export function scrubLogs() {
  for (const method of ['log', 'warn', 'error'] as const) {
    const write = console[method].bind(console);
    console[method] = (...args: unknown[]) => write(...args.map(scrub));
  }
}
