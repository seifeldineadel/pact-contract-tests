// The consumer: the HTTP client the QuickCart web front end uses to talk to the
// orders API. The contract tests drive this real code, not hand-written requests,
// so the pact records exactly what the front end sends and relies on.

export interface Product {
  id: string;
  name: string;
  price: number;
  stock: number;
  inStock: boolean;
}

export interface OrderLine {
  productId: string;
  name: string;
  unitPrice: number;
  quantity: number;
}

export interface Order {
  id: string;
  userId: string;
  items: OrderLine[];
  total: number;
  currency: string;
  status: string;
  createdAt: string;
}

export interface Session {
  token: string;
  user: { id: string; email: string; name: string };
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class ShopClient {
  constructor(
    private readonly baseUrl: string,
    private token?: string,
  ) {}

  async listProducts(q?: string): Promise<{ items: Product[]; total: number }> {
    const query = q ? `?q=${encodeURIComponent(q)}` : "";
    return this.request("GET", `/api/products${query}`);
  }

  async getProduct(id: string): Promise<Product> {
    return this.request("GET", `/api/products/${encodeURIComponent(id)}`);
  }

  async login(email: string, password: string): Promise<Session> {
    const session = await this.request<Session>("POST", "/api/login", { email, password });
    this.token = session.token;
    return session;
  }

  async placeOrder(items: { productId: string; quantity: number }[]): Promise<Order> {
    return this.request("POST", "/api/orders", { items });
  }

  async getOrder(id: string): Promise<Order> {
    return this.request("GET", `/api/orders/${encodeURIComponent(id)}`);
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    const res = await fetch(this.baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json()) as any;
    if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "unknown", data?.error?.message ?? res.statusText);
    return data as T;
  }
}
