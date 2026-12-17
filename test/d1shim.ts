// Test-only D1 emulation on top of node:sqlite (same SQLite engine family as D1).
// D1 semantics reproduced: bound params, first/all/run, and batch() = single transaction with rollback on error.
import { DatabaseSync } from 'node:sqlite';

export function createD1(db: DatabaseSync): D1Database {
  class Stmt implements D1PreparedStatement {
    sql: string; args: unknown[] = [];
    constructor(sql: string) { this.sql = sql; }
    bind(...v: unknown[]) { const s = new Stmt(this.sql); s.args = v.map((x) => (x === undefined ? null : x)); return s; }
    // Node's built-in SQLite rejects D1's numbered ?1 parameters. Expand them to
    // positional placeholders while preserving repeated references to the same binding.
    exec() {
      const expanded: unknown[] = [];
      const sql = this.sql.replace(/\?(\d+)/g, (_m, n: string) => {
        const index = Number(n) - 1;
        if (index < 0 || index >= this.args.length) throw new Error(`Missing SQLite binding ?${n}`);
        expanded.push(this.args[index]);
        return '?';
      });
      if (expanded.length) return { statement: db.prepare(sql), args: expanded };
      return { statement: db.prepare(sql), args: this.args };
    }
    async first<T>() { const x = this.exec(); return (x.statement.get(...(x.args as any[])) as T) ?? null; }
    async all<T>() { const x = this.exec(); const results = x.statement.all(...(x.args as any[])) as T[]; return { results, success: true, meta: { changes: 0, last_row_id: 0 } } as D1Result<T>; }
    async run() {
      const x = this.exec();
      const r = x.statement.run(...(x.args as any[]));
      return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } } as D1Result;
    }
  }
  // D1 serializes atomic batches. The SQLite test adapter must do the same;
  // otherwise Promise.all tests can overlap BEGIN/COMMIT on one connection.
  let batchTail: Promise<unknown> = Promise.resolve();
  return {
    prepare: (sql: string) => new Stmt(sql),
    batch(stmts: D1PreparedStatement[]) {
      const current = batchTail.then(async () => {
        db.exec('BEGIN');
        try {
          const out: D1Result[] = [];
          for (const s of stmts) {
            const st = s as unknown as Stmt;
            if (/^\s*(select|with)/i.test(st.sql)) out.push(await st.all()); else out.push(await st.run());
          }
          db.exec('COMMIT');
          return out as any;
        } catch (e) { db.exec('ROLLBACK'); throw e; }
      });
      batchTail = current.then(() => undefined, () => undefined);
      return current as Promise<any>;
    },
  };
}
