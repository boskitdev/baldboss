import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import {normalizeVoiceEvent} from "@/integrations/napster/events";
import {needsPitchCapture} from "@/modules/sessions/compact-policy";
describe("pitch boundary and conversational events",()=>{
 it("normal speech end is only a speech event",()=>expect(normalizeVoiceEvent({event:"speech_ended",data:{item_id:"turn"}})).toMatchObject({type:"speech",speaker:"user",state:"ended"}));
 it("missing proposal enters bounded capture instead of termination",()=>{const source=readFileSync("src/modules/sessions/stage-worker.server.ts","utf8");expect(needsPitchCapture(false,false,false)).toBe(true);expect(needsPitchCapture(true,true,false)).toBe(true);expect(needsPitchCapture(true,false,true)).toBe(true);expect(needsPitchCapture(true,false,false)).toBe(false);expect(source).toContain("if(needsPitchCapture(proposal.success,");expect(source).toContain("await beginPitchCapture");expect(source).not.toContain("pitch_no_verified_proposal");});
 it("capture does not restart assessment time when proposal freezes",()=>{const source=readFileSync("src/modules/sessions/lifecycle.server.ts","utf8");expect(source).toContain("processingDeadlineAt:capture?s.processingDeadlineAt");});
});
