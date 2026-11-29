// Application coordination uses only the pinned, read-back provider silence setting.
// The provider owns VAD. This helper never changes the billable clock or pretends to cancel generation.
export function continuationMs(value:unknown){const v=(value as {silence_duration_ms?:unknown}|null)?.silence_duration_ms;return typeof v==="number"&&Number.isFinite(v)&&v>=500&&v<=5000?v:1000;}
export function captureNotBefore(now:number,assessmentDeadline:number){return Math.min(now+5000,Math.max(now,assessmentDeadline-12000));}
export function captureReady(input:{now:number;notBefore:number;limit:number;quietMs:number;continuationMs:number;pendingUserFinal:boolean}){return input.now>=input.notBefore&&input.now+2000<input.limit&&input.quietMs>=input.continuationMs&&(!input.pendingUserFinal||input.limit-input.now<=4000);}
export function hasPendingUserFinal(rows:readonly {speaker:string;speechStarted?:boolean;speechEndedAt?:number;state:string;observedAt?:number}[],now:number){return rows.some(c=>c.speaker==="user"&&c.speechStarted&&c.state!=="completed"&&now-(c.speechEndedAt??c.observedAt??now)<6000);}
