import { createHmac,timingSafeEqual } from "node:crypto";
// Verify exact raw bytes, not reserialized JSON. The provider's base64-formatted secret is used as a string.
// This is authentication only; replay protection, binding and persistence remain P2 responsibilities.
export function verifyNapsterWebhook(raw:Uint8Array,signature:string|null,secret:string):boolean{
 if(!secret||!signature||! /^[a-fA-F0-9]{64}$/.test(signature)||raw.byteLength>1024*1024)return false;
 const expected=createHmac("sha256",secret).update(raw).digest();
 return timingSafeEqual(expected,Buffer.from(signature,"hex"));
}
