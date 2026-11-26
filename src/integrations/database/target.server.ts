import "server-only";
export function databaseUrl(){
 if(process.env.VERCEL_ENV==="preview"&&process.env.BALDBOSS_PREVIEW_ISOLATED!=="1")throw new Error("Preview database isolation is not configured");
 const url=process.env.DATABASE_URL;
 if(!url)throw new Error("Database is not configured");
 return url;
}
