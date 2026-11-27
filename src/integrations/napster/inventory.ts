import {isSettled,sessionSchema} from "./contracts";
import type {z} from "zod";
type Session=z.infer<typeof sessionSchema>;
export async function verifyClearProviderInventory(list:(page:number)=>Promise<{items:Session[];totalCount?:number}>,exceptClosedId?:string){
 let seen=!exceptClosedId;const ids=new Set<string>();let expectedTotal:number|undefined;
 for(let page=0;page<20;page++){
  const result=await list(page);if(result.totalCount!==undefined){if(expectedTotal!==undefined&&expectedTotal!==result.totalCount)throw Error("Provider inventory changed");expectedTotal=result.totalCount;}
  for(const s of result.items){if(ids.has(s.id))throw Error("Provider inventory changed");ids.add(s.id);if(s.status==="pending"||s.status==="started")throw Error("Provider inventory contains an active or pending connection");if(s.id===exceptClosedId){if(!isSettled(s))throw Error("Provider inventory closure unresolved");seen=true;}}
  if(result.items.length<100){if(!seen||expectedTotal!==undefined&&expectedTotal!==ids.size)throw Error("Provider inventory incomplete");return;}
 }
 throw Error("Provider inventory incomplete");
}
