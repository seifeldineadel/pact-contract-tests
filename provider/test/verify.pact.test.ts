// Provider verification: starts the real QuickCart API, sets up each provider
// state the consumer asked for, replays every interaction in the pact file and
// checks the real responses satisfy the contract.
//
// In a team setup the pact comes from a Pact Broker (or PactFlow) and the result
// is published back, so `can-i-deploy` can block a release that would break a
// consumer. Here the pact file is shared on disk to keep the demo self-contained.
import path from "node:path";
import net from "node:net";
import { spawn, type ChildProcess } from "node:child_process";
import { describe, it, beforeAll, afterAll } from "vitest";
import { Verifier } from "@pact-foundation/pact";

const root = path.resolve(import.meta.dirname, "..");
const pactFile = path.resolve(root, "../pacts/quickcart-web-quickcart-api.json");

let app: ChildProcess;
let baseUrl: string;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });

async function waitForHealth(url: string) {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok && (await res.json()).status === "ok") return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`QuickCart did not start at ${url}`);
}

const post = async (p: string, body?: unknown, token?: string) => {
  const res = await fetch(baseUrl + p, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`state setup: POST ${p} → ${res.status}`);
  return res.json() as Promise<any>;
};

// Provider state shared between handlers in one interaction (token → order).
let session: { token?: string } = {};

beforeAll(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  app = spawn(process.execPath, [path.join(root, "app/server.mjs")], {
    env: { ...process.env, PORT: String(port), ALLOW_RESET: "1" },
    stdio: "ignore",
  });
  await waitForHealth(baseUrl);
});

afterAll(() => {
  app?.kill();
});

describe("quickcart-api honours its consumers' contracts", () => {
  it("verifies the quickcart-web pact", async () => {
    await new Verifier({
      provider: "quickcart-api",
      providerBaseUrl: baseUrl,
      pactUrls: [pactFile],
      logLevel: "warn",
      // Every interaction starts from the seeded catalogue and users.
      beforeEach: async () => {
        session = {};
        await post("/api/test/reset");
      },
      stateHandlers: {
        "products exist": async () => {},
        "product p1 exists": async () => {},
        "product does-not-exist does not exist": async () => {},
        "user alex@quickcart.test exists": async () => {},
        "product p4 is out of stock": async () => {}, // p4 is seeded with stock 0
        "alex is signed in": async () => {
          const res = await post("/api/login", { email: "alex@quickcart.test", password: "Passw0rd!" });
          session.token = res.token;
          return { token: res.token }; // injected into `Bearer ${token}`
        },
        "alex has an order": async () => {
          const order = await post("/api/orders", { items: [{ productId: "p1", quantity: 2 }] }, session.token);
          return { orderId: order.id, token: session.token! };
        },
      },
      // Set PACT_BROKER_* and PUBLISH_VERIFICATION=true in CI to publish results.
      publishVerificationResult: process.env.PUBLISH_VERIFICATION === "true",
      providerVersion: process.env.GIT_SHA ?? "local",
    }).verifyProvider();
  });
});
