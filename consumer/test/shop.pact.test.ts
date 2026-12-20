// Consumer contract tests. Each test:
//   1. declares what the web front end sends and the minimum it needs back,
//   2. runs the real ShopClient against Pact's mock server,
//   3. records the interaction in pacts/quickcart-web-quickcart-api.json.
// The provider build then replays that file against the real API (see provider/).
//
// Matchers keep the contract loose where the front end doesn't care about exact
// values (ids, prices, timestamps) and strict where it does (field names, types,
// error codes). A contract that pins exact values breaks on every data change.
import path from "node:path";
import { describe, it, expect } from "vitest";
import { PactV4, MatchersV3 } from "@pact-foundation/pact";
import { ShopClient, ApiError } from "../src/ShopClient";

const { like, eachLike, integer, number, boolean, string, uuid, regex, fromProviderState } = MatchersV3;

const pact = new PactV4({
  consumer: "quickcart-web",
  provider: "quickcart-api",
  dir: path.resolve(import.meta.dirname, "../../pacts"),
  logLevel: "warn",
});

const ISO_DATETIME = "^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$";
const EXAMPLE_TOKEN = "6c1b0d4e-2f1a-4b8e-9d3c-0a7e5f2b9c11";
const EXAMPLE_ORDER_ID = "a3f9e2c1-7b4d-4e8a-9f60-1d2c3b4a5e6f";

const productShape = {
  id: string("p1"),
  name: string("Mechanical keyboard"),
  price: number(89),
  stock: integer(25),
  inStock: boolean(true),
};

const orderShape = (productId: string) => ({
  id: uuid(EXAMPLE_ORDER_ID),
  userId: string("u1"),
  items: eachLike({ productId: like(productId), name: string("Mechanical keyboard"), unitPrice: number(89), quantity: integer(2) }),
  total: number(178),
  currency: regex("^[A-Z]{3}$", "USD"),
  status: string("CONFIRMED"),
  createdAt: regex(ISO_DATETIME, "2026-12-20T10:00:00.000Z"),
});

// The token and order id only exist once the provider has set up its state, so
// the pact asks the provider to inject them (fromProviderState) instead of
// hard-coding values that could never match a real run.
const bearer = fromProviderState("Bearer ${token}", `Bearer ${EXAMPLE_TOKEN}`);

describe("quickcart-web → quickcart-api contract", () => {
  describe("catalogue", () => {
    it("lists products", () =>
      pact
        .addInteraction()
        .given("products exist")
        .uponReceiving("a request for the product list")
        .withRequest("GET", "/api/products", (b) => b.headers({ Accept: "application/json" }))
        .willRespondWith(200, (b) =>
          b.headers({ "Content-Type": regex("application/json.*", "application/json") }).jsonBody({
            items: eachLike(productShape),
            total: integer(4),
          }),
        )
        .executeTest(async (mock) => {
          const res = await new ShopClient(mock.url).listProducts();
          expect(res.items[0]).toMatchObject({ id: "p1", inStock: true });
          expect(res.total).toBe(4);
        }));

    it("gets one product by id", () =>
      pact
        .addInteraction()
        .given("product p1 exists")
        .uponReceiving("a request for product p1")
        .withRequest("GET", "/api/products/p1")
        .willRespondWith(200, (b) => b.jsonBody(productShape))
        .executeTest(async (mock) => {
          const p = await new ShopClient(mock.url).getProduct("p1");
          expect(p.name).toBe("Mechanical keyboard");
        }));

    it("gets a clear error for an unknown product", () =>
      pact
        .addInteraction()
        .given("product does-not-exist does not exist")
        .uponReceiving("a request for a product that does not exist")
        .withRequest("GET", "/api/products/does-not-exist")
        .willRespondWith(404, (b) => b.jsonBody({ error: { code: "not_found", message: string("Product not found") } }))
        .executeTest(async (mock) => {
          const err = await new ShopClient(mock.url).getProduct("does-not-exist").catch((e) => e);
          expect(err).toBeInstanceOf(ApiError);
          expect(err).toMatchObject({ status: 404, code: "not_found" });
        }));
  });

  describe("auth", () => {
    it("logs in with valid credentials", () =>
      pact
        .addInteraction()
        .given("user alex@quickcart.test exists")
        .uponReceiving("a login with valid credentials")
        .withRequest("POST", "/api/login", (b) =>
          b.jsonBody({ email: "alex@quickcart.test", password: "Passw0rd!" }),
        )
        .willRespondWith(200, (b) =>
          b.jsonBody({
            token: uuid(EXAMPLE_TOKEN),
            user: { id: string("u1"), email: "alex@quickcart.test", name: string("Alex Doe") },
          }),
        )
        .executeTest(async (mock) => {
          const s = await new ShopClient(mock.url).login("alex@quickcart.test", "Passw0rd!");
          expect(s.user.email).toBe("alex@quickcart.test");
          expect(s.token).toMatch(/^[0-9a-f-]{36}$/);
        }));

    it("is told when credentials are wrong", () =>
      pact
        .addInteraction()
        .given("user alex@quickcart.test exists")
        .uponReceiving("a login with a wrong password")
        .withRequest("POST", "/api/login", (b) => b.jsonBody({ email: "alex@quickcart.test", password: "wrong" }))
        .willRespondWith(401, (b) => b.jsonBody({ error: { code: "invalid_credentials", message: string() } }))
        .executeTest(async (mock) => {
          const err = await new ShopClient(mock.url).login("alex@quickcart.test", "wrong").catch((e) => e);
          expect(err).toMatchObject({ status: 401, code: "invalid_credentials" });
        }));
  });

  describe("orders", () => {
    it("places an order", () =>
      pact
        .addInteraction()
        .given("alex is signed in")
        .uponReceiving("a request to order 2 keyboards")
        .withRequest("POST", "/api/orders", (b) =>
          b
            .headers({ Authorization: bearer })
            .jsonBody({ items: [{ productId: "p1", quantity: 2 }] }),
        )
        .willRespondWith(201, (b) => b.jsonBody(orderShape("p1")))
        .executeTest(async (mock) => {
          const order = await new ShopClient(mock.url, EXAMPLE_TOKEN).placeOrder([{ productId: "p1", quantity: 2 }]);
          expect(order.status).toBe("CONFIRMED");
          expect(order.items[0]?.productId).toBe("p1");
        }));

    it("is told when a product is out of stock", () =>
      pact
        .addInteraction()
        .given("alex is signed in")
        .given("product p4 is out of stock")
        .uponReceiving("a request to order an out-of-stock product")
        .withRequest("POST", "/api/orders", (b) =>
          b.headers({ Authorization: bearer }).jsonBody({ items: [{ productId: "p4", quantity: 1 }] }),
        )
        .willRespondWith(409, (b) => b.jsonBody({ error: { code: "out_of_stock", message: string() } }))
        .executeTest(async (mock) => {
          const err = await new ShopClient(mock.url, EXAMPLE_TOKEN).placeOrder([{ productId: "p4", quantity: 1 }]).catch((e) => e);
          expect(err).toMatchObject({ status: 409, code: "out_of_stock" });
        }));

    it("is rejected without a session", () =>
      pact
        .addInteraction()
        .uponReceiving("an order request with no token")
        .withRequest("POST", "/api/orders", (b) => b.jsonBody({ items: [{ productId: "p1", quantity: 1 }] }))
        .willRespondWith(401, (b) => b.jsonBody({ error: { code: "unauthorized", message: string() } }))
        .executeTest(async (mock) => {
          const err = await new ShopClient(mock.url).placeOrder([{ productId: "p1", quantity: 1 }]).catch((e) => e);
          expect(err).toMatchObject({ status: 401, code: "unauthorized" });
        }));

    it("fetches an existing order", () =>
      pact
        .addInteraction()
        .given("alex is signed in")
        .given("alex has an order")
        .uponReceiving("a request for one of alex's orders")
        .withRequest("GET", fromProviderState("/api/orders/${orderId}", `/api/orders/${EXAMPLE_ORDER_ID}`), (b) =>
          b.headers({ Authorization: bearer }),
        )
        .willRespondWith(200, (b) => b.jsonBody(orderShape("p1")))
        .executeTest(async (mock) => {
          const order = await new ShopClient(mock.url, EXAMPLE_TOKEN).getOrder(EXAMPLE_ORDER_ID);
          expect(order.id).toBe(EXAMPLE_ORDER_ID);
        }));
  });
});
