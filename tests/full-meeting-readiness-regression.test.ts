import {describe,it,expect} from "vitest";
import {mediaReadinessSatisfied} from "@/modules/sessions/readiness";
import {supervisedSchema,SUPERVISED_RISK_REVISION} from "@/modules/sessions/controlled-policy";
import {accumulateCaption} from "@/modules/sessions/captions";
describe("full product acceptance prerequisites",()=>{
 const ready={initialized:true,videoReady:true,avatarReady:true,boundId:"provider-test",media:{muted:false,audioMuted:false}};
 it("requires initialization, bound video, avatar and unmuted input/output before browser confirmation",()=>{
 expect(mediaReadinessSatisfied(ready)).toBe(true);
 for(const k of ["initialized","videoReady","avatarReady"] as const)expect(mediaReadinessSatisfied({...ready,[k]:false})).toBe(false);
 expect(mediaReadinessSatisfied({...ready,boundId:""})).toBe(false);
 expect(mediaReadinessSatisfied({...ready,media:null})).toBe(false);
 expect(mediaReadinessSatisfied({...ready,media:{muted:true,audioMuted:false}})).toBe(false);
 expect(mediaReadinessSatisfied({...ready,media:{muted:false,audioMuted:true}})).toBe(false);
 });
 it("permits explicit restricted evaluation without falsely claiming accepted smoke",()=>{
 const v={mode:"evaluation",clerkId:"test-owner",bossId:"00000000-0000-4000-8000-000000000001",riskRevision:SUPERVISED_RISK_REVISION,smokeAccepted:false};
 expect(supervisedSchema.safeParse(v).success).toBe(false);
 expect(supervisedSchema.safeParse({...v,fullEvaluationAuthorized:true}).success).toBe(true);
 });
 it("does not finish a caption on speech start or unrelated item end",()=>{
 const rows=accumulateCaption([],{type:"transcript",speaker:"user",state:"partial",text:"Hello",providerItemId:"one"});
 expect(accumulateCaption(rows,{type:"speech",speaker:"user",state:"started"})).toEqual(rows);
 expect(accumulateCaption(rows,{type:"speech",speaker:"user",state:"ended",providerItemId:"two"})).toEqual(rows);
 expect(accumulateCaption(rows,{type:"speech",speaker:"user",state:"ended",providerItemId:"one"})[0].state).toBe("observed_end");
 });
});
