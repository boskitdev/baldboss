import {randomBytes,createHash} from "node:crypto";
export function newShareToken(){return randomBytes(32).toString("base64url");}
export function tokenHash(token:string){if(!/^[A-Za-z0-9_-]{43}$/.test(token))return null;return createHash("sha256").update(token).digest("hex");}
