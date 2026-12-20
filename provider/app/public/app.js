// QuickCart front end (vanilla JS).
const $ = (id) => document.getElementById(id);
const money = (n) => `$${n.toFixed(2)}`;
let token = sessionStorage.getItem("token");
let user = JSON.parse(sessionStorage.getItem("user") || "null");
let products = [];
const cart = new Map(); // productId -> quantity

async function call(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error?.message || "Request failed"), { status: res.status });
  return data;
}

function show(view) {
  for (const v of ["login-view", "shop-view", "confirm-view"]) $(v).hidden = v !== view;
  $("who").textContent = user ? `Signed in as ${user.name}` : "";
  $("logout").hidden = !user;
}

async function loadProducts(q = "") {
  const data = await call(`/api/products?q=${encodeURIComponent(q)}`);
  products = data.items;
  $("products").innerHTML = "";
  for (const p of products) {
    const li = document.createElement("li");
    li.className = "card";
    li.dataset.testid = `product-${p.id}`;
    li.innerHTML = `<h3></h3><p class="price"></p><p class="stock"></p><button></button>`;
    li.querySelector("h3").textContent = p.name;
    li.querySelector(".price").textContent = money(p.price);
    li.querySelector(".stock").textContent = p.inStock ? `${p.stock} in stock` : "Out of stock";
    const b = li.querySelector("button");
    b.textContent = p.inStock ? "Add to cart" : "Unavailable";
    b.disabled = !p.inStock;
    b.setAttribute("aria-label", `Add ${p.name} to cart`);
    b.onclick = () => { cart.set(p.id, (cart.get(p.id) || 0) + 1); renderCart(); };
    $("products").append(li);
  }
}

function renderCart() {
  $("cart").innerHTML = "";
  let total = 0;
  for (const [id, qty] of cart) {
    const p = products.find((x) => x.id === id);
    if (!p) continue;
    total += p.price * qty;
    const li = document.createElement("li");
    li.dataset.testid = `cart-line-${id}`;
    li.textContent = `${p.name} × ${qty}`;
    $("cart").append(li);
  }
  $("cart-total").textContent = money(total);
  $("checkout").disabled = cart.size === 0;
}

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("login-error").textContent = "";
  try {
    const data = await call("/api/login", { method: "POST", body: JSON.stringify({ email: $("email").value, password: $("password").value }) });
    token = data.token; user = data.user;
    sessionStorage.setItem("token", token); sessionStorage.setItem("user", JSON.stringify(user));
    show("shop-view"); await loadProducts();
  } catch (err) {
    $("login-error").textContent = err.message;
  }
});

$("search").addEventListener("input", (e) => loadProducts(e.target.value));

$("checkout").addEventListener("click", async () => {
  $("checkout-error").textContent = "";
  try {
    const order = await call("/api/orders", { method: "POST", body: JSON.stringify({ items: [...cart].map(([productId, quantity]) => ({ productId, quantity })) }) });
    cart.clear(); renderCart();
    $("order-id").textContent = order.id;
    $("order-total").textContent = money(order.total);
    show("confirm-view");
  } catch (err) {
    $("checkout-error").textContent = err.message;
  }
});

$("continue").onclick = async () => { show("shop-view"); await loadProducts(); };
$("logout").onclick = () => { sessionStorage.clear(); token = null; user = null; cart.clear(); show("login-view"); };

if (token && user) { show("shop-view"); loadProducts(); } else show("login-view");
