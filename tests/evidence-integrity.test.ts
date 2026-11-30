import {describe,it,expect} from "vitest";
import {protectEvidenceCoverage,plannedChange} from "@/modules/evaluation/evidence-integrity";
import type {RuntimeRubric} from "@/modules/evaluation/engine";
const id="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222";
const rubric={items:[{id,evidencePolicy:{requireSourceForExternalClaim:true}}]} as RuntimeRubric;
const initial=[{rubricItemId:id,status:"insufficient_evidence" as const,evidenceIds:[]}];
const scored={rubricItemId:id,status:"scored" as const,score:50,rationale:"Plan proves demand",evidenceIds:[]};
describe("evidence provenance",()=>{
 it("does not convert an improvement plan into missing evidence",()=>{expect(protectEvidenceCoverage([scored],rubric,initial,[])[0]).toMatchObject({status:"insufficient_evidence",score:null});});
 it("does not use a source related only to another criterion",()=>{expect(protectEvidenceCoverage([{...scored,evidenceIds:[other]}],rubric,initial,[{id:other,relatedRubricItemIds:[other],sourceUrl:"https://example.com",verificationStatus:"unverified_source"}])[0].score).toBeNull();});
 it("keeps the original facts separate from a proposed future action",()=>{expect(()=>plannedChange("summary","original","has validation")).toThrow();expect(plannedChange("plan_validation",null,"Interview customers").after).toContain("not completed evidence");});
});

it("caps an already scored source-dependent criterion without new linked evidence",()=>{const prev={...scored,score:31,rationale:"Prior supported rationale"};expect(protectEvidenceCoverage([scored],rubric,[prev],[])[0]).toMatchObject({score:31,rationale:"Prior supported rationale"});expect(protectEvidenceCoverage([{...scored,score:20}],rubric,[prev],[])[0].score).toBe(20);});
