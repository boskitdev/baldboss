// Fixed diagnostic codes only; never surface provider payloads, credentials or SQL.
export class ActivationError extends Error {
 constructor(public readonly code:string,public readonly statuses?:readonly number[]){super(code);this.name="ActivationError";}
}
export async function activationStep<T>(code:string,work:()=>Promise<T>):Promise<T>{
 try{return await work();}catch(e){if(e instanceof ActivationError)throw e;throw new ActivationError(code);}
}
export function activationDiagnostic(error:unknown){
 const code=error instanceof ActivationError&&/^[A-Z0-9_]{1,80}$/.test(error.code)?error.code:"ACTIVATION_UNEXPECTED";
 const statuses=error instanceof ActivationError&&error.statuses?.every(s=>Number.isInteger(s)&&s>=100&&s<=599)?error.statuses:undefined;
 return {code,...(statuses?{statuses}:{})};
}
