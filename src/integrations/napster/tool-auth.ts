import {timingSafeEqual} from "node:crypto";
import {z} from "zod";
export const providerToolCall=z.object({item_id:z.string().min(1).max(200),call_id:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),name:z.string().min(1).max(80),arguments:z.unknown(),metadata:z.object({tags:z.object({baldbossSession:z.uuid()})})});
export function authenticToolHeader(value:string|null,secret:string|undefined){if(!value||!secret||secret.length<32||value.length>512)return false;const a=Buffer.from(value),b=Buffer.from(secret);return a.length===b.length&&timingSafeEqual(a,b);}
