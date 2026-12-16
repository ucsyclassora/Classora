/** Next.js server start hook: runs once per server instance. Node runtime only (the edge bundle must not see server code). */
export async function register(): Promise<void> {
  if (process.env['NEXT_RUNTIME'] === 'nodejs') {
    const { registerEventWiring } = await import('./composition/event-wiring');
    registerEventWiring();
  }
}
