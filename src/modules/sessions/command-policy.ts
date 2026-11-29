// Napster send_message delay:false may interrupt playback even when trigger_response:false.
// No queued response-generating command: it could outlive its stage.
export function contextDelivery(trigger:boolean,delay:boolean,busy:boolean){
 if(trigger&&busy)return null;
 if(!trigger&&!delay&&busy)return null;
 return {delay:trigger?false:delay};
}
