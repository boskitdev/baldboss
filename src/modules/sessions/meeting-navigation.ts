// Navigation is based on the persisted terminal state, not the client timer or SDK disconnect.
export function canReturnFromMeeting(s:{status:string;reconciledAt:Date|null;providerConnectionId:string|null;providerClosedAt:Date|null}){
 return ["completed","cancelled","failed","expired"].includes(s.status)&&!!s.reconciledAt&&(!s.providerConnectionId||!!s.providerClosedAt);
}
export function meetingReturnHref(s:{id:string;bossId:string},roomAvailable:boolean){return roomAvailable?"/prepare/"+encodeURIComponent(s.bossId)+"?ended="+encodeURIComponent(s.id):"/dashboard/meetings/"+encodeURIComponent(s.id);}
