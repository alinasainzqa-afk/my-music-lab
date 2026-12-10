import { createServer } from 'vite';

/**
 * Starts the Vite dev server in-process for the e2e run and closes it afterwards.
 * (Playwright's `webServer` option could not stop the Vite process on Windows, so runs never exited.)
 */
export default async function globalSetup() {
  const server = await createServer({ server: { port: 5179, strictPort: true }, logLevel: 'warn' });
  await server.listen();
  return async () => {
    await server.close();
  };
}
