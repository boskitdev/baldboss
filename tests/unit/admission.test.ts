import {expect,it} from "vitest";
import {calculateReservation,settlementDeltas} from "../../src/modules/sessions/admission";
const policy={minimumStartSeconds:60,finalizationReserveSeconds:15,reserveSeconds:151,costMicrousdPerSecond:1000,billingGranularitySeconds:5,maxConcurrent:3};
it("rounds up reservation and uses exact microdollars",()=>expect(calculateReservation({available:600,budget:1000000n,unfinished:0,policy})).toEqual({seconds:155,cost:155000n}));
it("rejects insufficient quota, capacity, budget and unresolved policy",()=>{for(const v of [{available:154,budget:1000000n,unfinished:0},{available:600,budget:1000n,unfinished:0},{available:600,budget:1000000n,unfinished:3}])expect(()=>calculateReservation({...v,policy})).toThrow();expect(()=>calculateReservation({available:600,budget:1000000n,unfinished:0,policy:{...policy,minimumStartSeconds:0}})).toThrow()});
it("records actual overrun rather than clamping it",()=>expect(settlementDeltas(150,100000n,200,120000n)).toEqual({releaseSeconds:150,releaseCost:100000n,chargeSeconds:200,chargeCost:120000n,overrun:true}));
