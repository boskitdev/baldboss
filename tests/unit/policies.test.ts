import {expect,test} from "vitest";
import {usageDefaults,defaultBossMeetingPolicy as p} from "../../src/config/policies";
test("account allowance is separate from meeting target",()=>{expect(usageDefaults.freeLifetimeSeconds).toBe(600);expect(p.pitchSeconds+2*p.assessmentTargetSeconds+p.improvementSeconds+p.verdictSeconds).toBe(150);});
