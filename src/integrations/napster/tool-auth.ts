import {timingSafeEqual} from "node:crypto";
import {z} from "zod";
import {providerId} from "./contracts";
export const providerToolCall=z.object({item_id:z.string().min(1).max(200),call_id:z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),name:z.string().min(1).max(80),arguments:z.unknown(),metadata:z.object({tags:z.object({baldbossSession:z.uuid()})})});
export function authenticToolHeader(value:string|null,secret:string|undefined){if(!value||!secret||secret.length<32||value.length>512)return false;const a=Buffer.from(value),b=Buffer.from(secret);return a.length===b.length&&timingSafeEqual(a,b);}

// Napster rejects empty required arrays; normalize only the exact read sentinel for the three no-argument tools.
export function normalizeProviderArguments(name:string,args:unknown){if(typeof args==="string"&&args.length<=100000){try{const parsed:unknown=JSON.parse(args);if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))args=parsed;}catch{/* strict tool schemas reject malformed arguments */}}if(["get_session_state","get_evaluation_rubric","finalize_review"].includes(name)&&z.object({request:z.literal("read")}).strict().safeParse(args).success)return {};
 // Historical Conversation-mode calls supplied non-opaque providerReference strings.
 // Discard only malformed OPTIONAL reference metadata; never synthesize provenance
 // and never relax source, criterion membership or the other required fields.
 if(name==="record_evidence"&&args&&typeof args==="object"&&!Array.isArray(args)){const value=args as Record<string,unknown>;if(typeof value.providerReference==="string"&&!providerId.safeParse(value.providerReference).success)return {...value,providerReference:null};}
 return args;}
