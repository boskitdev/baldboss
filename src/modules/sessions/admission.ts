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
export function meetingAdmissionError(error:unknown){const reason=error instanceof Error?error.message:"";switch(reason){case "Scheduler capacity unverified or exhausted":return "Meeting temporarily unavailable: deadline scheduler capacity is insufficient. Please retry after scheduler reconciliation.";case "Previous live session unresolved":case "Unfinished session exists":return "A previous meeting is still closing. Check meeting history before retrying.";case "Insufficient quota":case "Insufficient rounded quota":return "Not enough meeting minutes for this Boss.";case "Global capacity reached":return "Another meeting is active. Try again after it ends.";case "Insufficient budget":case "Insufficient outer financial reserve":return "Meeting budget is insufficient.";case "Live admission disabled: provider safety gate":return "Meetings are currently unavailable.";case "Idempotency conflict":return "This meeting request has changed. Refresh and try again.";default:return "Meeting could not start. Please retry or contact support.";}}
export const unfinishedStatuses=["pending","active","disconnected","ending"] as const;
