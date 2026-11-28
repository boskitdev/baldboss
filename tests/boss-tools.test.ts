import {expect,it} from "vitest";
import {defaultStagePlan} from "@/config/stage-plan";
import {toolRegistry} from "@/integrations/napster/tool-contracts";
import {configuredTools,buildToolInspection} from "@/modules/admin/boss-tools";
it("covers the actual tool registry and marks stage and policy restrictions",()=>{
 const plan=defaultStagePlan();plan.stages.pitch.optionalActions=plan.stages.pitch.optionalActions.filter(a=>a!=="update_context");
 const rows=configuredTools(plan,{pitchMaxExtensions:0,allowVoiceDraftChanges:false},false);
 expect(rows.map(r=>r.name)).toEqual(Object.keys(toolRegistry));
 expect(rows.find(r=>r.name==="update_context")?.stages.map(s=>s.key)).toEqual(["improvement"]);
 expect(rows.find(r=>r.name==="record_evidence")?.blocked).toBe("Native research disabled");
 expect(rows.find(r=>r.name==="request_stage_extension")?.blocked).toBe("Pitch extensions disabled");
 expect(rows.find(r=>r.name==="resolve_change")?.blocked).toBe("Spoken draft decisions disabled");
});
it("projects only recognized explicit attachments, without raw provider details",()=>{
 const report=buildToolInspection("boss",15,[{id:"a",name:"get_session_state",flow:"explicit"},{id:"b",name:"get_evaluation_rubric",flow:"implicit"},{id:"c",name:"unexpected",flow:"explicit"}],4,true);
 expect(report).toMatchObject({bossId:"boss",revision:15,attached:["get_session_state"],unreadable:1,unrecognized:2,total:4,nativeSearch:true});
 expect(report).not.toHaveProperty("functions");
});
