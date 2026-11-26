import {expect,test} from "vitest";
import {usageDefaults,resolveMeetingPolicy} from "../../src/config/policies";
const global={pitchSeconds:120,improvementSeconds:300,verdictSeconds:30,assessmentTargetSeconds:10,assessmentHardTimeoutSeconds:30,pitchExtensionSeconds:60,pitchMaxExtensions:3,pitchWarningSeconds:30,reconnectGraceSeconds:30};
test("account allowance remains independent of Boss configuration",()=>{expect(usageDefaults.freeLifetimeSeconds).toBe(600);expect(resolveMeetingPolicy(global,{})).toEqual(global);});
test("resolves each Boss against global settings and validates the merged policy",()=>{expect(resolveMeetingPolicy(global,{pitchSeconds:90,improvementSeconds:55,verdictSeconds:25,pitchMaxExtensions:0})).toEqual({...global,pitchSeconds:90,improvementSeconds:55,verdictSeconds:25,pitchMaxExtensions:0});expect(()=>resolveMeetingPolicy(global,{assessmentTargetSeconds:31})).toThrow();expect(()=>resolveMeetingPolicy(global,{unknown:1})).toThrow();});
