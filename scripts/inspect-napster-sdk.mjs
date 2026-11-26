import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
const base="node_modules/@touchcastllc/napster-companion-api";
function walk(p){return readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(p,e.name)):[join(p,e.name)]);}
for(const p of walk(base+"/lib").filter(p=>p.endsWith(".d.ts")&&/types|constants\/events/.test(p))){
 const s=readFileSync(p,"utf8");console.log("SDKTYPE",p);
 const lines=s.split("\n");const keep=new Set();
 for(let i=0;i<lines.length;i++)if(/NapsterCompanionApiInstance|NapsterCompanionApiConfig|DataChannelMessageType|EventMessage|onData|onSessionStatusChange|onAvatarReady|isMicMuted|muteMic|unmuteMic|sendCommand|speech_started|speech_stopped|message_received|talk_state_changed|SEND_MESSAGE|FUNCTION_CALL_OUTPUT|SET_SETTINGS|init\(/.test(lines[i]))for(let j=Math.max(0,i-1);j<Math.min(i+5,lines.length);j++)keep.add(j);
 for(const i of [...keep].sort((a,b)=>a-b))console.log(lines[i].slice(0,400));
}
const lock=readFileSync("package-lock.json");const p=JSON.parse(lock);console.log("LOCKROOT",JSON.stringify(p.packages[""].dependencies));const b=lock.toString("base64");console.log("LOCKLEN",b.length);for(let i=0;i<b.length;i+=1500){console.log("P0LOCK "+i+" "+b.slice(i,i+1500));Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,25);}
