import { once } from "node:events";
import { createServer } from "node:http";
import { test as base } from "@playwright/test";

export { expect } from "@playwright/test";

export const variants = [
  { root: "", lang: "ar", dark: false },
  { root: "/ar/dark", lang: "ar", dark: true },
  { root: "/en", lang: "en", dark: false },
  { root: "/en/dark", lang: "en", dark: true },
] as const;

export function menu() {
  return {
    id: "a7009b91-f413-4ff1-ae83-2493ff511515",
    slug: "samboro",
    name: { ar: "سامبورو رامن", en: "Samboro Ramen" },
    description: { ar: "مطعم ياباني", en: "Japanese restaurant" },
    cover_url: null as string | null,
    sections: [{
      id: "b6ac17ac-a0c3-4f5e-84ca-578709ca178f",
      name: { ar: "الشوربة", en: "Soup" },
      items: [{
        id: "1c517840-ff90-40bb-8531-55827fa7d96e",
        name: { ar: "رامن الدجاج", en: "Chicken Ramen" },
        description: { ar: "مرق الدجاج", en: "Chicken broth" },
        price: { amount: "49.00", currency: "ILS" },
        image_url: null as string | null,
      }],
    }],
  };
}

type Catalog = {
  reply(path: string, body: unknown, status?: number): void;
  calls(path: string): number;
};

// page.route cannot intercept reads from a Next server component.
export const test = base.extend<{ catalog: Catalog }>({
  catalog: async ({}, runTest) => {
    const responses = new Map<string, { body: unknown; status: number }>();
    const calls = new Map<string, number>();
    const server = createServer(async (req, res) => {
      if (!req.url?.startsWith("/api/v1/") || req.method !== "GET" && req.method !== "POST") {
        return res.writeHead(404).end();
      }
      const url = new URL(req.url, "http://127.0.0.1");
      const bare = url.pathname.slice("/api/v1".length);
      const path = bare + url.search;
      calls.set(path, (calls.get(path) ?? 0) + 1);
      if (bare !== path) calls.set(bare, (calls.get(bare) ?? 0) + 1);
      const response = responses.get(path) ?? responses.get(bare);
      if (!response) return res.writeHead(503).end();
      const body = await response.body;
      if (Buffer.isBuffer(body)) {
        return res.writeHead(response.status, { "Content-Type": "image/png" }).end(body);
      }
      const html = typeof body === "string";
      res.writeHead(response.status, {
        "Content-Type": html ? "text/html" : "application/json",
        "Cache-Control": "no-store",
      }).end(html ? body : JSON.stringify(body));
    });
    server.listen(3111, "127.0.0.1");
    await once(server, "listening");
    try {
      await runTest({
        reply: (path, body, status = 200) => responses.set(path, { body, status }),
        calls: (path) => calls.get(path) ?? 0,
      });
    } finally {
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    }
  },
});
