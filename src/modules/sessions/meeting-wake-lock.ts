// Screen-only usability helper. It never owns meeting time, provider creation or billing.
type Sentinel={released:boolean;release:()=>Promise<void>;addEventListener:(event:"release",fn:()=>void)=>void};
export function createMeetingWakeLock(o:{request?:()=>Promise<Sentinel>;visible:()=>boolean;verify:()=>Promise<boolean>;observe:(kind:string)=>void}){
 let wanted=false,pending=false,restoreQueued=false,generation=0,held:Sentinel|null=null;
 async function acquire(check:boolean){
  if(!wanted||held&&!held.released||!o.visible())return;if(pending){if(check)restoreQueued=true;return;}
  if(!o.request){o.observe("wake_unavailable");return;}
  pending=true;const g=generation;
  try{if(check&&!await o.verify())return;if(!wanted||g!==generation||!o.visible())return;const lock=await o.request();if(!wanted||g!==generation||!o.visible()){await lock.release();return;}held=lock;lock.addEventListener("release",()=>{if(held===lock){held=null;o.observe("wake_released");}});if(lock.released){held=null;o.observe("wake_released");}else o.observe("wake_acquired");}catch{if(wanted&&g===generation)o.observe("wake_rejected");}finally{pending=false;if(restoreQueued){restoreQueued=false;if(wanted&&o.visible()&&!held)void acquire(true);}}
 }
 function suspend(){generation++;const lock=held;held=null;if(lock&&!lock.released){void lock.release().catch(()=>{});o.observe("wake_released");}}
 return {start(){wanted=true;return acquire(false);},restore(){return acquire(true);},suspend,stop(){wanted=false;restoreQueued=false;suspend();}};
}
