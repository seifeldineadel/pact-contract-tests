# Pact consumer-driven contract tests

[![contracts](https://github.com/seifeldineadel/pact-contract-tests/actions/workflows/contracts.yml/badge.svg)](https://github.com/seifeldineadel/pact-contract-tests/actions/workflows/contracts.yml)

Contract tests between a web front end (**quickcart-web**) and the orders API (**quickcart-api**), using [Pact](https://docs.pact.io) V4, TypeScript and Vitest.

End-to-end tests tell you *something* is broken, late and slowly. Contract tests tell the API team, in seconds and before merging, that a change will break a specific consumer, and which field and which call.

- [How it works](#how-it-works)
- [Run it](#run-it)
- [What the contract covers](#what-the-contract-covers-9-interactions)
- [Design decisions](#design-decisions)
- [Proof it catches breaking changes](#proof-it-catches-breaking-changes)
- [The app under test](#the-app-under-test)
- [Add an interaction](#add-an-interaction)
- [When to use contract tests](#when-to-use-contract-tests)
- [Troubleshooting](#troubleshooting)
- [Limits](#limits)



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

## The app under test

QuickCart is a small shop with an in-memory store and no dependencies. It is included in the repo, so nothing external is needed.

| Method | Path | What it does |
|---|---|---|
| GET | `/health` | Says the app is ready |
| POST | `/api/login` | Returns a session token |
| GET | `/api/products` | Lists or searches products |
| GET | `/api/products/:id` | One product |
| POST | `/api/orders` | Places an order (needs a session) |
| GET | `/api/orders/:id` | One of your own orders |
| POST | `/api/test/reset` | Resets the data. Only on when `ALLOW_RESET=1` |

The demo accounts and passwords in the code belong to this app only.

## Layout

```text
consumer/src/ShopClient.ts          the web client's API code
consumer/test/shop.pact.test.ts     what the client needs, written as tests
pacts/                              the generated contract
provider/app/                       the real API
provider/test/verify.pact.test.ts   replays the contract against the API
```

You need Node.js 22 or later.

## Add an interaction

1. Add the call to `ShopClient.ts`.
2. In the consumer test, describe the request and the least the client needs back. Use matchers, not fixed values.
3. If it needs data, name a provider state and add a handler with the same name in the provider test.
4. Run `npm test` and commit the updated file in `pacts/`.

## When to use contract tests

| Question | Best test |
|---|---|
| Will this API change break the web app? | Contract test |
| Is the order total right? | API test |
| Can a customer buy something? | End-to-end test |

## Troubleshooting

| Problem | Fix |
|---|---|
| "Missing the following keys" | The API no longer returns a field the client uses. Restore it, or change the client first |
| No handler for a provider state | The name in both tests must match exactly |
| The provider test finds no pact file | Run `npm run test:consumer` first |

## Limits

- One consumer and one provider share a file. Real teams use a Pact Broker, and the workflow has the commented-out steps.
- A contract checks the shape of messages, not whether the business logic is right.

---

Built by Seif Adel, QA automation and AI engineer in Dubai.

Other projects: [test failure triage](https://github.com/seifeldineadel/failure-triage) · [release gate for AI agents](https://github.com/seifeldineadel/agent-release-gate) · [cash-on-delivery reconciliation](https://github.com/seifeldineadel/cod-reconciler) · [agent with human approval](https://github.com/seifeldineadel/fde-agent-example) · [Wakeel](https://github.com/seifeldineadel/wakeel-showcase) · [Mirsal](https://github.com/seifeldineadel/mirsal-showcase) · [Playwright framework](https://github.com/seifeldineadel/playwright-ts-qa-framework) · [k6 performance tests](https://github.com/seifeldineadel/k6-performance-tests) · [Go API tests](https://github.com/seifeldineadel/go-api-tests)
