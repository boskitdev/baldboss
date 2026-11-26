import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("Database URL required; select the intended environment explicitly");
const sql = neon(url);
await sql.query(readFileSync(new URL("./seed.sql",import.meta.url),"utf8"));
const [result] = await sql`SELECT count(*)::int AS config_count FROM app_config WHERE id='global'`;
console.log("Seed completed; global configuration rows:",result.config_count);

if(process.env.NAPSTER_NICO_AGENT_ID){const {seedNico}=await import("./seed-nico.mjs");await seedNico(sql,process.env.NAPSTER_NICO_AGENT_ID);}
