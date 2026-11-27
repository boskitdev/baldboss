import {sessionSchema,verifiedSettlement,sessionValidationFields} from "../../src/integrations/napster/contracts";
import { describe,expect,it,vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createNapsterReadClient } from "../../src/integrations/napster/rest-core";
import { normalizeResearch,rubricSchema,validateAssessment } from "../../src/integrations/napster/contracts";
import { dispatchFeasibilityTool,parseTool } from "../../src/integrations/napster/tool-contracts";
const item={id:randomUUID(),criterionId:randomUUID(),criterionVersionId:randomUUID(),name:"Test",weightBps:10000,evaluationInstructions:"Evaluate",researchInstructions:"Research",requiredContext:[],scoringBands:[],evidencePolicy:{}};
const rubric=rubricSchema.parse({id:randomUUID(),name:"Test",evaluationInstructions:"Evaluate",items:[item]});
const scored={rubricItemId:item.id,status:"scored",score:80,rationale:"Synthetic evidence",evidenceIds:[]};
const assessment={phase:"initial",items:[scored]};
describe("application-only provider contracts",()=>{
 it("computes score, rejects unknown, foreign and duplicate IDs",()=>{
 expect(validateAssessment(assessment,rubric,new Set()).score).toBe(80);
 for(const items of [[{...scored,score:101}],[{...scored,rubricItemId:randomUUID()}],[scored,scored],[{...scored,evidenceIds:[randomUUID()]}],[{...scored,status:"unknown"}]])expect(()=>validateAssessment({phase:"initial",items},rubric,new Set())).toThrow();
 expect(validateAssessment({phase:"initial",items:[{...scored,status:"unknown",score:null}]},rubric,new Set()).score).toBeNull();
 });
 it("does not invent or trust sources",()=>{
 expect(normalizeResearch({claim:"x",summary:"y"}).verificationStatus).toBe("missing_source");
 expect(normalizeResearch({claim:"x",summary:"y",sourceUrl:"javascript:alert(1)"}).sourceUrl).toBeNull();
 expect(normalizeResearch({claim:"x",summary:"y",sourceUrl:"https://example.com"}).verificationStatus).toBe("unverified_source");
 });
 it("validates tools, refuses foreign session IDs and disabled mutations",()=>{
 expect(()=>parseTool("get_session_state",{sessionId:randomUUID()})).toThrow();
 expect(()=>parseTool("__proto__",{})).toThrow();
 expect(()=>dispatchFeasibilityTool("finalize_review",{},{rubric,stage:"pitch",evidenceIds:new Set()})).toThrow();
 expect(dispatchFeasibilityTool("get_evaluation_rubric",{},{rubric,stage:"pitch",evidenceIds:new Set()})).toEqual(rubric);
 });
 it("redacts HTTP body and handles rate limit",async()=>{
 const transport=vi.fn(async()=>new Response("secret credential",{status:429,headers:{"retry-after":"2"}}));
 await expect(createNapsterReadClient("secret credential",transport).listAgents()).rejects.toMatchObject({message:"Napster http",status:429,retryAfterSeconds:2});
 });
 it("checks authoritative closure, never calls DELETE twice if already settled",async()=>{
 const transport=vi.fn().mockResolvedValueOnce(Response.json({id:"abc",status:"started",cost:null})).mockResolvedValueOnce(new Response(null,{status:204})).mockResolvedValueOnce(Response.json({id:"abc",status:"closed",cost:0.01,closedAt:123}));
 expect((await createNapsterReadClient("key",transport).terminateAndInspect("abc")).cost).toBe(.01);
 expect(transport.mock.calls.map(c=>c[1].method)).toEqual(["GET","DELETE","GET"]);
 const settled=vi.fn(async()=>Response.json({id:"abc",status:"closed",cost:0,closedAt:123}));await createNapsterReadClient("key",settled).terminateAndInspect("abc");expect(settled).toHaveBeenCalledTimes(1);
 });
 it("does not treat UI or delete status as closure",async()=>{
 const transport=vi.fn().mockResolvedValueOnce(Response.json({id:"abc",status:"started"})).mockResolvedValueOnce(new Response(null,{status:204})).mockImplementation(async()=>Response.json({id:"abc",status:"closed",cost:null,closedAt:123}));
 await expect(createNapsterReadClient("key",transport).terminateAndInspect("abc")).rejects.toMatchObject({kind:"unsettled"});
 });
 it("rejects mismatched provider session and invalid IDs",async()=>{
 const transport=vi.fn(async()=>Response.json({id:"other",status:"closed"}));const client=createNapsterReadClient("key",transport);
 await expect(client.getSession("abc")).rejects.toMatchObject({kind:"invalid_response"});await expect(client.getSession("../agents")).rejects.toThrow();expect(transport).toHaveBeenCalledTimes(1);
 });
});

describe("termination fail-closed behavior",()=>{
 it("attempts stop for a trusted binding after a temporary read outage",async()=>{
 const t=vi.fn().mockResolvedValueOnce(new Response(null,{status:503})).mockResolvedValueOnce(new Response(null,{status:204})).mockResolvedValueOnce(Response.json({id:"abc",status:"closed",cost:0,closedAt:123}));
 expect((await createNapsterReadClient("key",t).terminateAndInspect("abc")).status).toBe("closed");
 expect(t.mock.calls.map(c=>c[1].method)).toEqual(["GET","DELETE","GET"]);
 });
 it("never stops a mismatched session or bypasses auth/rate limits",async()=>{
 for(const r of [Response.json({id:"foreign",status:"started"}),new Response(null,{status:401}),new Response(null,{status:403}),new Response(null,{status:429})]){
 const t=vi.fn().mockResolvedValue(r);await expect(createNapsterReadClient("key",t).terminateAndInspect("abc")).rejects.toThrow();expect(t).toHaveBeenCalledTimes(1);
 }
 });
 it("checks state after an ambiguous delete but retains unsettled billing",async()=>{
 const t=vi.fn().mockResolvedValueOnce(Response.json({id:"abc",status:"started"})).mockRejectedValueOnce(new Error("transport secret")).mockImplementation(async()=>Response.json({id:"abc",status:"closed",cost:null,closedAt:123}));
 await expect(createNapsterReadClient("key",t).terminateAndInspect("abc")).rejects.toMatchObject({kind:"unsettled"});
 expect(t).toHaveBeenCalledTimes(5);
 });
 it("rejects placeholder close timestamp and does not assume failed means settled",async()=>{
 const bad=vi.fn(async()=>Response.json({id:"abc",status:"closed",cost:0,closedAt:0}));
 await expect(createNapsterReadClient("key",bad).terminateAndInspect("abc")).rejects.toMatchObject({kind:"unsettled"});
 const failed=vi.fn(async()=>Response.json({id:"abc",status:"failed",cost:0}));
 await expect(createNapsterReadClient("key",failed).terminateAndInspect("abc")).rejects.toMatchObject({kind:"unsettled"});
 expect(failed).toHaveBeenCalledTimes(2);
 });
});

it("accepts a pending placeholder timestamp but never settles it",async()=>{const t=vi.fn().mockResolvedValueOnce(Response.json({id:"abc",status:"pending",closedAt:0,cost:null})).mockResolvedValueOnce(new Response(null,{status:204})).mockResolvedValueOnce(Response.json({id:"abc",status:"closed",closedAt:123,cost:0}));expect((await createNapsterReadClient("key",t).terminateAndInspect("abc")).status).toBe("closed");expect(t.mock.calls.map(c=>c[1].method)).toEqual(["GET","DELETE","GET"]);});

it("accepts documented ISO or integer provider session timestamps",()=>{const x=sessionSchema.parse({id:"session_1",status:"closed",cost:0.03,startedAt:"2026-11-27T08:21:40Z",closedAt:"2026-11-27T08:22:00Z"});expect(x.startedAt).toBe(1795767700);expect(x.closedAt).toBe(1795767720);});

it("waits for finalized cost without issuing another DELETE",async()=>{const t=vi.fn().mockResolvedValueOnce(Response.json({id:"abc",status:"started"})).mockResolvedValueOnce(new Response(null,{status:204})).mockResolvedValueOnce(Response.json({id:"abc",status:"closed",cost:null,closedAt:123})).mockResolvedValueOnce(Response.json({id:"abc",status:"closed",cost:0.03,closedAt:123}));expect((await createNapsterReadClient("key",t).terminateAndInspect("abc")).cost).toBe(0.03);expect(t.mock.calls.map(c=>c[1].method)).toEqual(["GET","DELETE","GET","GET"]);});

it("settles a bound closed session even when optional transcript is null or uses unsupported item roles",async()=>{
 const core={id:"abc",status:"closed",cost:0.0583,startedAt:1795767699,closedAt:1795767745,tags:{baldbossSession:"bound"}};
 for(const conversation of [null,{items:[{role:"system",text:"ignored",timestamp:1795767700}]},{items:null}]){
  const t=vi.fn(async()=>Response.json({...core,conversation,closeReason:{unknown:true}}));
  const s=await createNapsterReadClient("key",t).terminateAndInspect("abc");
  expect(verifiedSettlement(s,"abc","bound")).toEqual({startedAt:1795767699,closedAt:1795767745,cost:0.0583});
  if(conversation?.items?.[0]?.role==="system"){expect(s.conversation?.items).toEqual([]);expect(s.historyIssue).toBeUndefined();}else{expect(s.conversation).toBeUndefined();if(conversation!==null)expect(s.historyIssue).toBe("invalid_history");}expect(t).toHaveBeenCalledTimes(1);
 }
});
it("does not relax core provider identity, cost, time or tag checks",()=>{
 const core={id:"abc",status:"closed",cost:0.0583,startedAt:1795767699.5,closedAt:1795767745.25,tags:{baldbossSession:"bound"}};
 const s=sessionSchema.parse(core);expect(verifiedSettlement(s,"abc","bound")).not.toBeNull();
 expect(verifiedSettlement(s,"foreign","bound")).toBeNull();expect(verifiedSettlement(s,"abc","foreign")).toBeNull();
 expect(verifiedSettlement(sessionSchema.parse({...core,cost:null}),"abc","bound")).toBeNull();
 expect(verifiedSettlement(sessionSchema.parse({...core,startedAt:0}),"abc","bound")).toBeNull();
 expect(verifiedSettlement(sessionSchema.parse({...core,startedAt:1795767746}),"abc","bound")).toBeNull();
 expect(sessionValidationFields({...core,cost:"untrusted",tags:"invalid"})).toEqual(["cost","tags"]);
});
