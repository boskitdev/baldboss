import {expect,it} from "vitest";
import definitions from "../../src/integrations/napster/tool-definitions.json";
import {parseTool} from "../../src/integrations/napster/tool-contracts";
import {randomUUID} from "node:crypto";
it("keeps provider definitions within the four intended application contracts",()=>{
 expect(Object.keys(definitions)).toEqual(["get_session_state","get_evaluation_rubric","submit_assessment","set_session_title"]);
 for(const name of ["get_session_state","get_evaluation_rubric"]){expect(parseTool(name,{})).toEqual({});expect(()=>parseTool(name,{sessionId:randomUUID()})).toThrow();}
 expect(definitions.submit_assessment.parameters.properties.items.items.properties.status.enum).toEqual(["scored","unknown","insufficient_evidence","not_applicable"]);
 expect(definitions.submit_assessment.parameters.properties.items.items.required).toEqual(["rubricItemId","status","score","rationale","evidenceIds"]);
 expect(()=>parseTool("submit_assessment",{phase:"initial",items:[{rubricItemId:randomUUID(),status:"unknown",score:70,rationale:"missing",evidenceIds:[]}]})).toThrow();
});
