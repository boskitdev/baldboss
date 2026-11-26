import {z} from "zod";
export const reservationPolicy=z.object({minimumStartSeconds:z.number().int().positive().max(600),finalizationReserveSeconds:z.number().int().positive().max(600),reserveSeconds:z.number().int().positive().max(600),costMicrousdPerSecond:z.number().int().positive().max(1000000),billingGranularitySeconds:z.number().int().positive().max(60),maxConcurrent:z.number().int().positive().max(3)}).strict().refine(p=>p.reserveSeconds>=p.minimumStartSeconds&&p.reserveSeconds>p.finalizationReserveSeconds);
export type ReservationPolicy=z.infer<typeof reservationPolicy>;
export function calculateReservation(input:{available:number;budget:bigint;unfinished:number;policy:ReservationPolicy}){
 const p=reservationPolicy.parse(input.policy);
 if(input.available<p.minimumStartSeconds||input.available<p.reserveSeconds)throw Error("Insufficient quota");
 if(input.unfinished>=p.maxConcurrent)throw Error("Global capacity reached");
 const seconds=Math.ceil(p.reserveSeconds/p.billingGranularitySeconds)*p.billingGranularitySeconds;
 if(seconds>input.available)throw Error("Insufficient rounded quota");
 const cost=BigInt(seconds)*BigInt(p.costMicrousdPerSecond);if(cost>input.budget)throw Error("Insufficient budget");return {seconds,cost};
}
export function settlementDeltas(reservedSeconds:number,reservedCost:bigint,actualSeconds:number,actualCost:bigint){
 if(!Number.isSafeInteger(actualSeconds)||actualSeconds<0||actualCost<0n||reservedSeconds<0||reservedCost<0n)throw Error("Invalid usage");
 return {releaseSeconds:reservedSeconds,releaseCost:reservedCost,chargeSeconds:actualSeconds,chargeCost:actualCost,overrun:actualSeconds>reservedSeconds||actualCost>reservedCost};
}
export const unfinishedStatuses=["pending","active","disconnected","ending"] as const;
