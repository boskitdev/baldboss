import { neon } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("Database URL is required");
const sql = neon(url);
const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8"));
const snapshot = JSON.parse(readFileSync("drizzle/meta/" + String(journal.entries.at(-1).idx).padStart(4,"0") + "_snapshot.json", "utf8"));
const rows = await sql`SELECT table_name,column_name,is_nullable FROM information_schema.columns WHERE table_schema='public'`;
const expected = Object.values(snapshot.tables).flatMap(t => Object.values(t.columns).map(c => [t.name,c.name,c.notNull ? "NO" : "YES"].join(":")));
const actual = rows.map(c => [c.table_name,c.column_name,c.is_nullable].join(":"));
if (JSON.stringify(expected.sort()) !== JSON.stringify(actual.sort())) throw new Error("Column drift detected");
const applied = await sql`SELECT hash,created_at FROM drizzle.__drizzle_migrations ORDER BY created_at`;
if (applied.length !== journal.entries.length) throw new Error("Migration count mismatch");
for (const entry of journal.entries) {
 const hash = createHash("sha256").update(readFileSync("drizzle/"+entry.tag+".sql")).digest("hex");
 if (!applied.some(a => a.hash === hash && String(a.created_at) === String(entry.when))) throw new Error("Migration hash mismatch: "+entry.tag);
}
console.log("Verified",Object.keys(snapshot.tables).length,"tables,",actual.length,"columns,",applied.length,"applied migrations");
