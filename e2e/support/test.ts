import { test as base, type ConsoleMessage, expect } from '@playwright/test';

/** Hosts the app may talk to (R-04: local-only). */
const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost']);
const NETWORK_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:']);

export function isExternalUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return NETWORK_PROTOCOLS.has(url.protocol) && !LOCAL_HOSTNAMES.has(url.hostname);
}

interface Fixtures {
  /** Auto: fails the test on any request to a host other than 127.0.0.1/localhost, workers included. */
  noExternalRequests: undefined;
  /** Console errors and uncaught page errors seen in any page of the context. */
  consoleErrors: string[];
}

export const test = base.extend<Fixtures>({
  noExternalRequests: [
    async ({ context }, use) => {
      const external: string[] = [];
      // `context.on('request')` + `context.route` (not `page.*`) so requests from dedicated workers are covered too.
      context.on('request', (request) => {
        if (isExternalUrl(request.url())) external.push(request.url());
      });
      await context.route('**/*', (route) => {
        if (isExternalUrl(route.request().url())) return route.abort('blockedbyclient');
        return route.fallback();
      });
      await use(undefined);
      expect(external, 'R-04: the app must not request external hosts').toEqual([]);
    },
    { auto: true },
  ],

  consoleErrors: async ({ context }, use) => {
    const errors: string[] = [];
    const onConsole = (msg: ConsoleMessage) => {
      if (msg.type() === 'error') errors.push(msg.text());
    };
    const watch = (page: import('@playwright/test').Page) => {
      page.on('console', onConsole);
      page.on('pageerror', (err) => errors.push(err.message));
    };
    for (const page of context.pages()) watch(page);
    context.on('page', watch);
    await use(errors);
  },
});

export { expect };
