import type { Instrumentation } from 'next';

/** Runs when the server starts: better not to start than to start misconfigured. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV !== 'production') return;
  (await import('./lib/logs')).scrubLogs();
  const { startupProblems } = await import('./lib/startup');
  const problems = await startupProblems();
  if (problems.length) throw new Error(`Incomplete configuration:\n- ${problems.join('\n- ')}`);
}

/** Next calls this for every unhandled error in a page, action or route. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { alert } = await import('./lib/alerts');
  // `routePath` is the unfilled route (/v/[slug]/…): it holds nobody's data
  await alert(`${request.method} ${context.routePath}`, error);
};
