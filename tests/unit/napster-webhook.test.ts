import {describe,it,expect} from "vitest";
import {createHmac} from "node:crypto";
import {verifyNapsterWebhook} from "../../src/integrations/napster/webhook-auth";
describe("Napster raw body signature",()=>{
 const secret="dGVzdC1maXh0dXJl";
 const raw=Buffer.from('{"eventId":"test-1", "type":"session.closed"}');
 const signature=createHmac("sha256",secret).update(raw).digest("hex");
 it("accepts matching exact raw bytes",()=>expect(verifyNapsterWebhook(raw,signature,secret)).toBe(true));
 it("rejects reformatted or modified bodies",()=>expect(verifyNapsterWebhook(Buffer.from(JSON.stringify(JSON.parse(raw.toString()))),signature,secret)).toBe(false));
 it("rejects malformed signatures and empty or wrong secrets",()=>{for(const bad of [null,"x","0".repeat(63),"z".repeat(64)])expect(verifyNapsterWebhook(raw,bad,secret)).toBe(false);expect(verifyNapsterWebhook(raw,signature,"")).toBe(false);expect(verifyNapsterWebhook(raw,signature,"wrong")).toBe(false)});
 it("rejects oversized bodies",()=>expect(verifyNapsterWebhook(Buffer.alloc(1024*1024+1),signature,secret)).toBe(false));
});
