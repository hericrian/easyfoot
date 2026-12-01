// D1 de teste: SQLite embutido do Node com as migrações reais aplicadas.
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { D1, D1Prepared } from "../server/env";

export function testD1(): D1 {
  const db = new DatabaseSync(":memory:");
  const dir = fileURLToPath(new URL("../migrations", import.meta.url));
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(join(dir, f), "utf8"));

  const prepared = (sql: string, args: unknown[] = []): D1Prepared & { exec(): unknown } => ({
    bind: (...values: unknown[]) => prepared(sql, values),
    all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
    first: async <T,>() => (db.prepare(sql).get(...(args as never[])) as T | undefined) ?? null,
    run: async () => db.prepare(sql).run(...(args as never[])),
    exec: () => db.prepare(sql).run(...(args as never[])),
  });

  return {
    prepare: (sql) => prepared(sql),
    batch: async (stmts) => {
      db.exec("BEGIN");
      try {
        const out = stmts.map((s) => (s as ReturnType<typeof prepared>).exec());
        db.exec("COMMIT");
        return out;
      } catch (err) {
        db.exec("ROLLBACK");
        throw err;
      }
    },
  };
}
