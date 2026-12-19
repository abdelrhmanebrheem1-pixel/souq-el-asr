// Minimal Cloudflare runtime typings (keeps the project dependency-free).
interface D1Meta { changes: number; last_row_id: number; [k: string]: unknown }
interface D1Result<T = Record<string, unknown>> { results: T[]; success: boolean; meta: D1Meta }
interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}
interface Fetcher { fetch(input: Request | string, init?: RequestInit): Promise<Response> }
interface KVNamespace {
  put(key: string, value: ArrayBuffer | ArrayBufferView | string, options?: { metadata?: Record<string, string> }): Promise<void>;
  getWithMetadata<T = Record<string, string>>(key: string, type: 'arrayBuffer'): Promise<{ value: ArrayBuffer | null; metadata: T | null }>;
  delete(key: string): Promise<void>;
}
interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  IMAGE_STORE: KVNamespace;
  SETUP_TOKEN?: string;
  SESSION_DAYS?: string;
}
