# Pact consumer-driven contract tests

Contract tests between a web front end (**quickcart-web**) and the orders API (**quickcart-api**), using [Pact](https://docs.pact.io) V4, TypeScript and Vitest.

End-to-end tests tell you *something* is broken, late and slowly. Contract tests tell the API team, in seconds and before merging, that a change will break a specific consumer, and which field and which call.

## How it works

```
consumer/test/shop.pact.test.ts          provider/test/verify.pact.test.ts
  real ShopClient ──► Pact mock server       real QuickCart API ◄── Pact verifier
          │ records                                    ▲ replays
          ▼                                            │
      pacts/quickcart-web-quickcart-api.json ──────────┘
```

1. **Consumer tests** drive the real [`ShopClient`](consumer/src/ShopClient.ts) against Pact's mock server. Each test states what the client sends and the minimum it needs back. Passing tests write the pact file.
2. **Provider verification** starts the real API ([`provider/app`](provider/app)), sets up each *provider state* ("alex is signed in", "alex has an order"), replays every interaction and compares the real responses with the contract.

## Run it

```bash
npm ci
npm test                 # consumer, then provider
npm run test:consumer    # writes pacts/quickcart-web-quickcart-api.json
npm run test:provider    # verifies it against the running API
```

## What the contract covers (9 interactions)

| Area | Interactions |
|---|---|
| Catalogue | list products · get product · 404 for an unknown product |
| Auth | login success · 401 on a wrong password |
| Orders | place an order · 409 out of stock · 401 with no session · fetch an existing order |

## Design decisions

- **Match on shape, not values.** Ids, prices and timestamps use matchers (`uuid`, `number`, `integer`, a regex for ISO dates). The pact survives data changes and fails only on real breaking changes: a renamed or removed field, a changed type, or a different error code.
- **Error contracts count.** The front end branches on `error.code` (`not_found`, `out_of_stock`, `invalid_credentials`, `unauthorized`), so those codes are pinned exactly. Error paths break consumers just as often as happy paths.
- **Provider-state injection.** Tokens and order ids only exist at verification time, so the pact uses `fromProviderState("Bearer ${token}")` and `/api/orders/${orderId}`. The state handlers return the real values, with no hard-coded secrets and no auth bypass in the provider.
- **Isolation.** `beforeEach` resets the provider data, so interactions can run in any order.
- **Driven through real client code.** The pact records what the front end actually sends, not what someone believes it sends.

## Proof it catches breaking changes

The provider's `inStock` field was renamed to `available` to simulate an innocent-looking refactor. Verification failed on exactly the two interactions that rely on it:

```
1) Given product p1 exists - a request for product p1
   1.1) has a matching body
        $ -> Actual map is missing the following keys: inStock
2) Given products exist - a request for the product list
   2.1) has a matching body
        $.items[0] -> Actual map is missing the following keys: inStock
There were 2 pact failures
```

## CI ([`.github/workflows/contracts.yml`](.github/workflows/contracts.yml))

The consumer job generates the pact, and the provider job verifies it. With a Pact Broker or PactFlow, the commented-out steps publish pacts and verification results and run `can-i-deploy`. A provider release is then blocked when it would break a consumer version that is already in production.

---
Built by Seif Adel, QA Automation Engineer. See also: [Playwright framework](https://github.com/seifeldineadel/playwright-ts-qa-framework), [k6 performance tests](https://github.com/seifeldineadel/k6-performance-tests) and [Go API tests](https://github.com/seifeldineadel/go-api-tests).
