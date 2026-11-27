import {describe,it,expect} from "vitest";
import {voiceEnvelopeKind} from "@/integrations/napster/events";
describe("redacted voice envelope diagnostics",()=>{
 it("reports recognized shape without the transcript or ID",()=>{const raw={event:"message_received",data:{item_id:"private-id",message:{action:"delta",role:"user",content:"private content"}}};const x=voiceEnvelopeKind(raw);expect(x).toBe("message_received:user:delta:text:recognized");expect(x).not.toContain("private");});
 it("labels unknown envelopes without serializing payload",()=>expect(voiceEnvelopeKind({event:"new_event",data:{message:{role:"someone@example.com",content:"private"}}})).toBe("new_event:unknown:unknown:text:unrecognized"));
});
