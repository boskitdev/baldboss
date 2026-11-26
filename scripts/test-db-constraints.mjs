import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
if(process.env.BALDBOSS_PREVIEW_ISOLATED!=="1"||process.env.BALDBOSS_RUN_DB_TESTS!=="1"||process.env.VERCEL_ENV!=="preview")throw new Error("Explicit isolated preview database required");
const url=process.env.DATABASE_URL_UNPOOLED??process.env.DATABASE_URL;
if(!url)throw new Error("Database URL required");
await neon(url).query(readFileSync(new URL("./test-db-constraints.sql",import.meta.url),"utf8"));
console.log("Database constraint fixture assertions passed; all fixtures rolled back.");
