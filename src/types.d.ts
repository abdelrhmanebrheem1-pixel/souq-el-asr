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
interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SETUP_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  CF_IMAGES_TOKEN?: string;
  CF_IMAGES_VARIANT?: string;
  SESSION_DAYS?: string;
}
