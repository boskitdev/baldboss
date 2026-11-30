import "server-only";
export function databaseUrl(){
 if(process.env.VERCEL_ENV==="preview"&&process.env.BALDBOSS_PREVIEW_ISOLATED!=="1")throw new Error("Preview database isolation is not configured");
 const mirror=process.env.VERCEL_ENV==="production"&&process.env.BALDBOSS_LIVE_PRODUCTION_MIRROR==="1";
 const url=mirror?process.env.BALDBOSS_LIVE_DATABASE_URL:process.env.DATABASE_URL;
 if(mirror&&(!url||!["ep-long-truth-bb53huab-pooler.c-15.us-east-1.aws.neon.tech","ep-long-truth-bb53huab.c-15.us-east-1.aws.neon.tech"].includes(new URL(url).hostname)))throw Error("Unexpected production live database");
 if(!url)throw new Error("Database is not configured");
 return url;
}
