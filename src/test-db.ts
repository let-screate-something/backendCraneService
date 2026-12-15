import { newDb } from "pg-mem";
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";

export function createTestPool(): Pool {
  const memoryDatabase = newDb({ autoCreateForeignKeyIndices: true });
  memoryDatabase.public.registerFunction({ name: "gen_random_uuid", returns: "uuid", implementation: randomUUID });
  memoryDatabase.public.registerFunction({ name: "decode", args: ["text", "text"], returns: "bytea", implementation: (hex: string) => Buffer.from(hex, "hex") });
  const { Pool: MemoryPool } = memoryDatabase.adapters.createPg();
  return new MemoryPool() as unknown as Pool;
}
