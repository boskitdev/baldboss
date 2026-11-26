import { describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import { extractTablesRelationalConfig, createTableRelationsHelpers } from "drizzle-orm";
import * as schema from "../../src/integrations/database/schema";

const config = extractTablesRelationalConfig(schema, createTableRelationsHelpers);
const mock = drizzle.mock({ schema });
describe("database relational schema", () => {
  it("registers all 20 tables", () => {
    expect(Object.keys(config.tables)).toHaveLength(20);
    expect(Object.keys(mock.query)).toHaveLength(20);
  });
  for (const [table, meta] of Object.entries(config.tables)) {
    for (const relation of Object.keys(meta.relations)) {
      it(`compiles ${table}.${relation}`, () => {
        const query = (mock.query as Record<string, typeof mock.query.users>)[table].findMany({limit: 1, with: {[relation]: true}});
        expect(query.toSQL().sql).toMatch(/select/i);
      });
    }
  }
  if (process.env.BALDBOSS_RUN_DB_TESTS === "1" && process.env.BALDBOSS_PREVIEW_ISOLATED === "1" && process.env.DATABASE_URL) {
    it("executes all declared relational queries against Neon", async () => {
      const db = drizzle(neon(process.env.DATABASE_URL!), {schema});
      for (const [table, meta] of Object.entries(config.tables)) {
        await (db.query as Record<string, typeof db.query.users>)[table].findMany({limit: 1, with: Object.fromEntries(Object.keys(meta.relations).map(key => [key,true]))});
      }
    }, 60000);
  }
});
