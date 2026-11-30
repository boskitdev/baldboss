// One application-owned frame. The SDK may insert arbitrary loading markup,
 // but its contents cannot size the frame. Measure only the decoded live stream.
const RATIO_KEY="baldboss:player-frame-ratio:v1";
const sane=(v:number)=>Number.isFinite(v)&&v>=0.4&&v<=3;
const ancestors=(video:HTMLElement,mount:HTMLElement)=>{
 const path:HTMLElement[]=[];let el:HTMLElement|null=video;
 while(el&&el!==mount){path.push(el);const root:Node=el.getRootNode();el=el.parentElement??(root instanceof ShadowRoot&&root.host instanceof HTMLElement?root.host:null);}
 return el===mount?path:[];
};
export function observeBossPlayerSize(mount:HTMLElement){
 const frame=mount.parentElement;if(!frame)return ()=>{};
 let video:HTMLVideoElement|null=null,closed=false;
 const events=["loadedmetadata","resize","loadeddata","playing","emptied"] as const;
 const styled=new Map<HTMLElement,Map<string,[string,string]>>();
 const shadowStyles=new Map<ShadowRoot,HTMLStyleElement>();
 const clean=()=>{for(const [el,props] of styled){delete el.dataset.bossMediaPath;for(const [k,[v,p]] of props){if(v)el.style.setProperty(k,v,p);else el.style.removeProperty(k);}}styled.clear();for(const s of shadowStyles.values())s.remove();shadowStyles.clear();};
 const set=(el:HTMLElement,k:string,v:string)=>{let map=styled.get(el);if(!map){map=new Map();styled.set(el,map);}if(!map.has(k))map.set(k,[el.style.getPropertyValue(k),el.style.getPropertyPriority(k)]);if(el.style.getPropertyValue(k)!==v||el.style.getPropertyPriority(k)!=="important")el.style.setProperty(k,v,"important");};
 try{const stored=Number(sessionStorage.getItem(RATIO_KEY));if(sane(stored))frame.style.aspectRatio=String(stored);}catch{}
 const findVideos=(root:ParentNode):HTMLVideoElement[]=>{const found=Array.from(root.querySelectorAll("video"));for(const el of root.querySelectorAll("*"))if(el.shadowRoot)found.push(...findVideos(el.shadowRoot));return found;};
 const sync=()=>{
  if(closed||!video||!video.videoWidth||!video.videoHeight)return;
  const ratio=video.videoWidth/video.videoHeight;if(!sane(ratio))return;
  const phase=frame.dataset.playerPhase;
  if(phase!=="readyVideo"){delete frame.dataset.liveFrame;return;}
  if(video.readyState<2)return;
  const path=ancestors(video,mount);if(!path.length)return;
  frame.style.aspectRatio=String(ratio);mount.dataset.intrinsicFrame="true";frame.dataset.liveFrame="true";
  try{sessionStorage.setItem(RATIO_KEY,String(ratio));}catch{}
  for(const el of path){
   el.dataset.bossMediaPath="true";
   const root=el.getRootNode();
   if(root instanceof ShadowRoot&&!shadowStyles.has(root)){const sheet=document.createElement("style");sheet.textContent='[data-boss-media-path]::before,[data-boss-media-path]::after{content:none!important;display:none!important}';root.append(sheet);shadowStyles.set(root,sheet);}
   for(const [k,v] of Object.entries({"position":"absolute","inset":"0","width":"100%","height":"100%","max-width":"none","max-height":"none","min-width":"0","min-height":"0","aspect-ratio":"auto","border-radius":"0","border":"0","padding":"0","margin":"0","transform":"none","filter":"none","backdrop-filter":"none","mask-image":"none","clip-path":"none","box-shadow":"none","opacity":"1","z-index":"2147483646","background":"transparent"}))set(el,k,v);
  }
  set(video,"object-fit","contain");set(video,"object-position","center center");set(video,"display","block");
 };
 const scan=()=>{
  if(closed)return;
  const live=findVideos(mount).filter(v=>v.srcObject instanceof MediaStream&&v.srcObject.getVideoTracks().some(t=>t.readyState==="live"));
  const next=live.find(v=>v.videoWidth>0&&v.videoHeight>0)??live[0]??null;
  if(next!==video){if(video)for(const event of events)video.removeEventListener(event,sync);clean();video=next;delete frame.dataset.liveFrame;delete mount.dataset.intrinsicFrame;if(video)for(const event of events)video.addEventListener(event,sync);}
  if(frame.dataset.playerPhase!=="readyVideo"&&styled.size){clean();delete frame.dataset.liveFrame;delete mount.dataset.intrinsicFrame;}
  sync();
 };
 const mutations=new MutationObserver(scan);mutations.observe(mount,{childList:true,subtree:true});mutations.observe(frame,{attributes:true,attributeFilter:["data-player-phase"]});
 const retry=window.setInterval(scan,250);scan();
 return ()=>{closed=true;mutations.disconnect();window.clearInterval(retry);if(video)for(const event of events)video.removeEventListener(event,sync);clean();delete frame.dataset.liveFrame;delete mount.dataset.intrinsicFrame;};
}
