export type ReadinessState="waiting"|"confirming"|"retrying"|"confirmed"|"unconfirmed"|"stopped";
export function createReadinessConfirmation(options:{deadline:()=>number;confirm:()=>Promise<void>;onState:(s:ReadinessState)=>void;now?:()=>number;wait?:(ms:number)=>Promise<void>}){
 let inflight:Promise<boolean>|null=null,confirmed=false,stopped=false,attempts=0;
 const now=options.now??Date.now,wait=options.wait??(ms=>new Promise(r=>setTimeout(r,ms)));
 return {
  run(){if(stopped)return Promise.resolve(false);if(confirmed)return Promise.resolve(true);if(inflight)return inflight;
   inflight=(async()=>{while(!stopped&&attempts<4&&now()+2000<options.deadline()){
    attempts++;options.onState(attempts===1?"confirming":"retrying");
    try{await options.confirm();if(stopped)return false;confirmed=true;options.onState("confirmed");return true;}catch{if(stopped)return false;if(attempts<4&&now()+2000+attempts*500<options.deadline())await wait(attempts*500);else break;}
   }if(!stopped)options.onState("unconfirmed");return false;})().finally(()=>{inflight=null;});
   return inflight;
  },
  stop(){stopped=true;options.onState("stopped");}
 };
}

// Browser SDK evidence, not provider-side proof that microphone samples reach STT.
export function mediaReadinessSatisfied(v:{initialized:boolean;videoReady:boolean;avatarReady:boolean;boundId:string;media:{muted:boolean;audioMuted:boolean}|null}){return v.initialized&&v.videoReady&&v.avatarReady&&!!v.boundId&&v.media?.muted===false&&v.media.audioMuted===false;}
