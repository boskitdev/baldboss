import "server-only";
import { databaseUrl } from "./target.server";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
export async function withDatabase<T>(work:(db:ReturnType<typeof drizzle>)=>Promise<T>):Promise<T>{
 const url=databaseUrl();
 const pool=new Pool({connectionString:url});
 try{return await work(drizzle(pool));}finally{await pool.end();}
}
