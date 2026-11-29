// The provider owns the media. Read intrinsic dimensions only; never attach or
// replace its stream, invoke playback, or create a second player.
export function observeBossPlayerSize(mount:HTMLElement){
 let video:HTMLVideoElement|null=null,closed=false;
 const events=["loadedmetadata","resize","loadeddata","playing","emptied"] as const;
 const findVideos=(root:ParentNode):HTMLVideoElement[]=>{
  const found=Array.from(root.querySelectorAll("video"));
  for(const el of root.querySelectorAll("*"))if(el.shadowRoot)found.push(...findVideos(el.shadowRoot));
  return found;
 };
 const sync=()=>{
  if(closed||!video||!video.videoWidth||!video.videoHeight)return;
  const width=mount.getBoundingClientRect().width;
  if(!width)return;
  const height=width*video.videoHeight/video.videoWidth;
  // Explicit computed height lets the SDK inline layout fill the intrinsic
  // frame instead of relying on its fallback widget aspect ratio.
  const value=height.toFixed(3)+"px";
  if(mount.style.height!==value)mount.style.height=value;
  mount.dataset.intrinsicFrame="true";
  // Scoped to the actual video, including an open shadow root.
  if(video.style.getPropertyValue("object-fit")!=="contain"||video.style.getPropertyPriority("object-fit")!=="important")video.style.setProperty("object-fit","contain","important");
  if(video.style.getPropertyValue("object-position")!=="center center"||video.style.getPropertyPriority("object-position")!=="important")video.style.setProperty("object-position","center center","important");
 };
 const scan=()=>{
  if(closed)return;
  const candidates=findVideos(mount);
  const visible=candidates.filter(v=>v.getClientRects().length>0&&getComputedStyle(v).visibility!=="hidden");
  const live=visible.filter(v=>v.srcObject instanceof MediaStream&&v.srcObject.getVideoTracks().some(t=>t.readyState==="live"));const next=live.find(v=>v.videoWidth>0&&v.videoHeight>0)??live[0]??null;
  if(next!==video){
   if(video)for(const event of events)video.removeEventListener(event,sync);
   video=next;
   if(video)for(const event of events)video.addEventListener(event,sync);
   else{mount.style.removeProperty("height");delete mount.dataset.intrinsicFrame;}
  }
  sync();
 };
 const mutations=new MutationObserver(scan);
 mutations.observe(mount,{childList:true,subtree:true});
 const size=new ResizeObserver(sync);size.observe(mount);
 // Handles late attachment, open shadow trees and SDK replacements that do
 // not emit a light-DOM mutation. No media polling beyond intrinsic metadata.
 const retry=window.setInterval(scan,750);
 scan();
 return ()=>{closed=true;mutations.disconnect();size.disconnect();window.clearInterval(retry);if(video)for(const event of events)video.removeEventListener(event,sync);mount.style.removeProperty("height");delete mount.dataset.intrinsicFrame;};
}
