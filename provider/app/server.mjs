// QuickCart: a tiny, dependency-free demo shop (web UI + REST API) used as the
// system under test. In-memory data; restart or POST /api/test/reset to clear.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { extname, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT || 3000);
const LATENCY_MS = Number(process.env.LATENCY_MS || 0); // simulate slow backends in perf tests
const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "public");

const USERS = [
  { id: "u1", email: "alex@quickcart.test", password: "Passw0rd!", name: "Alex Doe" },
  { id: "u2", email: "sam@quickcart.test", password: "Passw0rd!", name: "Sam Lee" },
];
const PRODUCTS = [
  { id: "p1", name: "Mechanical keyboard", price: 89.0, stock: 25 },
  { id: "p2", name: "USB-C hub", price: 34.5, stock: 40 },
  { id: "p3", name: "27-inch monitor", price: 249.99, stock: 8 },
  { id: "p4", name: "Noise-cancelling headphones", price: 179.0, stock: 0 },
];

let state;
function reset() {
  state = {
    sessions: new Map(), // token -> userId
    orders: new Map(), // id -> order
    // STOCK_SCALE multiplies starting stock (perf tests use a big catalogue so they don't sell out).
    stock: new Map(PRODUCTS.map((p) => [p.id, p.stock * Number(process.env.STOCK_SCALE || 1)])),
  };
}
reset();

const json = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const error = (res, status, code, message) => json(res, status, { error: { code, message } });

async function body(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function auth(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  const userId = state.sessions.get(token);
  return userId ? USERS.find((u) => u.id === userId) : null;
}

const product = (p) => ({ ...p, stock: state.stock.get(p.id), inStock: state.stock.get(p.id) > 0 });

async function api(req, res, url) {
  const { pathname } = url;
  const m = req.method;

  if (m === "GET" && pathname === "/health") return json(res, 200, { status: "ok" });

  if (m === "POST" && pathname === "/api/test/reset") {
    if (process.env.ALLOW_RESET !== "1") return error(res, 404, "not_found", "Not found");
    reset();
    return json(res, 200, { reset: true });
  }

  if (m === "POST" && pathname === "/api/login") {
    const b = await body(req);
    if (!b || typeof b.email !== "string" || typeof b.password !== "string")
      return error(res, 400, "invalid_body", "email and password are required");
    const user = USERS.find((u) => u.email === b.email.toLowerCase() && u.password === b.password);
    if (!user) return error(res, 401, "invalid_credentials", "Email or password is incorrect");
    const token = randomUUID();
    state.sessions.set(token, user.id);
    return json(res, 200, { token, user: { id: user.id, email: user.email, name: user.name } });
  }

  if (m === "GET" && pathname === "/api/products") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const items = PRODUCTS.filter((p) => p.name.toLowerCase().includes(q)).map(product);
    return json(res, 200, { items, total: items.length });
  }

  const pm = pathname.match(/^\/api\/products\/([\w-]+)$/);
  if (m === "GET" && pm) {
    const p = PRODUCTS.find((x) => x.id === pm[1]);
    return p ? json(res, 200, product(p)) : error(res, 404, "not_found", "Product not found");
  }

  if (pathname === "/api/orders" && m === "POST") {
    const user = auth(req);
    if (!user) return error(res, 401, "unauthorized", "Missing or invalid token");
    const b = await body(req);
    if (!b || !Array.isArray(b.items) || b.items.length === 0)
      return error(res, 400, "invalid_body", "items must be a non-empty array");
    const lines = [];
    for (const it of b.items) {
      const p = PRODUCTS.find((x) => x.id === it?.productId);
      if (!p) return error(res, 400, "unknown_product", `Unknown product ${it?.productId}`);
      if (!Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 10)
        return error(res, 400, "invalid_quantity", "quantity must be an integer from 1 to 10");
      if (state.stock.get(p.id) < it.quantity)
        return error(res, 409, "out_of_stock", `${p.name} does not have enough stock`);
      lines.push({ productId: p.id, name: p.name, unitPrice: p.price, quantity: it.quantity });
    }
    for (const l of lines) state.stock.set(l.productId, state.stock.get(l.productId) - l.quantity);
    const total = Math.round(lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0) * 100) / 100;
    const order = { id: randomUUID(), userId: user.id, items: lines, total, currency: "USD", status: "CONFIRMED", createdAt: new Date().toISOString() };
    state.orders.set(order.id, order);
    return json(res, 201, order);
  }

  const om = pathname.match(/^\/api\/orders\/([\w-]+)$/);
  if (om && m === "GET") {
    const user = auth(req);
    if (!user) return error(res, 401, "unauthorized", "Missing or invalid token");
    const o = state.orders.get(om[1]);
    // Another user's order is reported as not found, so ids can't be probed (no IDOR).
    if (!o || o.userId !== user.id) return error(res, 404, "not_found", "Order not found");
    return json(res, 200, o);
  }

  return error(res, 404, "not_found", "Not found");
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (LATENCY_MS) await new Promise((r) => setTimeout(r, LATENCY_MS));
  try {
    if (url.pathname.startsWith("/api/") || url.pathname === "/health") return await api(req, res, url);
    const file = url.pathname === "/" ? "/index.html" : url.pathname;
    if (file.includes("..")) return error(res, 400, "bad_path", "Bad path");
    const data = await readFile(join(PUBLIC, file));
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch (e) {
    if (e.code === "ENOENT") return error(res, 404, "not_found", "Not found");
    error(res, 500, "internal", "Internal error");
  }
}).listen(PORT, () => console.log(`QuickCart running on http://localhost:${PORT}`));
