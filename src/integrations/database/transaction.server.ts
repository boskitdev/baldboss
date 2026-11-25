import "server-only";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
export async function withDatabase<T>(work:(db:ReturnType<typeof drizzle>)=>Promise<T>):Promise<T>{
 const url=process.env.DATABASE_URL;
 if(!url)throw new Error("Database is not configured");
 const pool=new Pool({connectionString:url});
 try{return await work(drizzle(pool));}finally{await pool.end();}
}
