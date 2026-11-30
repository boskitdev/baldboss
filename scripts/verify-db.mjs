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
const constraints=await sql`SELECT t.relname AS table_name,c.conname AS name,c.contype AS kind,c.convalidated AS validated, rt.relname AS ref_table, ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(attnum,ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum ORDER BY k.ord) AS columns, ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(attnum,ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.attnum ORDER BY k.ord) AS ref_columns FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace LEFT JOIN pg_class rt ON rt.oid=c.confrelid WHERE n.nspname='public' AND c.contype IN ('p','u','f','c')`;
const actualKeys=constraints.map(c=>[c.table_name,c.name,c.kind].join(":")).sort();
const expectedKeys=Object.values(snapshot.tables).flatMap(t=>[
 ...(Object.values(t.columns).some(c=>c.primaryKey)?[[t.name,t.name+"_pkey","p"].join(":")]:[]),
 ...Object.keys(t.compositePrimaryKeys??{}).map(name=>[t.name,name.slice(0,63),"p"].join(":")),
 ...Object.keys(t.uniqueConstraints??{}).map(name=>[t.name,name.slice(0,63),"u"].join(":")),
 ...Object.keys(t.foreignKeys??{}).map(name=>[t.name,name.slice(0,63),"f"].join(":")),
 ...Object.keys(t.checkConstraints??{}).map(name=>[t.name,name.slice(0,63),"c"].join(":"))
]).sort();
if(JSON.stringify(actualKeys)!==JSON.stringify(expectedKeys)||constraints.some(c=>!c.validated))throw new Error("Constraint drift: missing "+expectedKeys.filter(k=>!actualKeys.includes(k)).join(",")+"; unexpected "+actualKeys.filter(k=>!expectedKeys.includes(k)).join(","));
for(const t of Object.values(snapshot.tables))for(const fk of Object.values(t.foreignKeys??{})){
 const actual=constraints.find(c=>c.table_name===t.name&&c.name===fk.name.slice(0,63));
 if(!actual||actual.ref_table!==fk.tableTo||JSON.stringify(actual.columns)!==JSON.stringify(fk.columnsFrom)||JSON.stringify(actual.ref_columns)!==JSON.stringify(fk.columnsTo))throw new Error("Foreign key reference drift: "+fk.name);
}
const indexes=await sql`SELECT t.relname AS table_name,i.relname AS name,x.indisvalid AS valid,x.indisunique AS unique_index FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_class t ON t.oid=x.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='public' AND NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conindid=i.oid AND c.contype IN ('p','u'))`;
const expectedIndexes=Object.values(snapshot.tables).flatMap(t=>Object.values(t.indexes).map(i=>[t.name,i.name.slice(0,63),i.isUnique].join(":"))).sort();
const actualIndexes=indexes.map(i=>[i.table_name,i.name,i.unique_index].join(":")).sort();
if(JSON.stringify(expectedIndexes)!==JSON.stringify(actualIndexes)||indexes.some(i=>!i.valid))throw new Error("Index drift: missing "+expectedIndexes.filter(k=>!actualIndexes.includes(k)).join(",")+"; unexpected "+actualIndexes.filter(k=>!expectedIndexes.includes(k)).join(","));
const guards=await sql`SELECT tgname FROM pg_trigger WHERE NOT tgisinternal AND tgenabled <> 'D' AND tgname IN ('criterion_version_guard','rubric_version_guard','rubric_item_guard','criteria_published_guard','rubrics_published_guard','bosses_published_guard','ledger_history_guard','assessment_history_guard','assessment_item_history_guard','report_history_guard')`;
if(journal.entries.some(e=>e.tag==="0002_publication_guards")&&guards.length!==(journal.entries.some(e=>e.tag==="0003_assessment_revisions")?10:7))throw new Error("Publication or ledger trigger missing");
if(Object.keys(snapshot.tables).length!==20)throw new Error("Expected exactly 20 application tables");
console.log("Verified",Object.keys(snapshot.tables).length,"tables,",actual.length,"columns,",constraints.length,"constraints,",indexes.length,"indexes,",applied.length,"applied migrations,",guards.length,"publication/ledger guards");
