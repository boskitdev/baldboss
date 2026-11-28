import React,{useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {MeetingWorkspace,MeetingTimer,BossVideo,UserParticipant,ConversationPanel,ExtensionDecisionCard,EvaluationScorecard,MeetingControls} from "../../src/modules/sessions/components/meeting-workspace";
import type {Caption} from "../../src/modules/sessions/captions";
function Fixture(){
 const mount=useRef<HTMLDivElement>(null),[open,setOpen]=useState(false),[talk,setTalk]=useState(false);
 const rows:Caption[]=[{key:"u",speaker:"user",text:"I want to test a plan.",state:"completed",sequence:1},{key:"b",speaker:"boss",text:talk?"A longer reply that takes two lines in the participant area while the conversation stays in its original position.":"",state:"partial",sequence:2}];
 const media={muted:false,audioMuted:false,userTalking:talk,bossTalking:talk};
 return <main className="mx-auto max-w-5xl p-3"><MeetingWorkspace header={<MeetingTimer stage="pitch" processing="idle" status="active" remaining={open?null:25} allowance={90} available={120}/>} contextStatus={open?"Decision awaiting confirmation":"Discussion"} video={<BossVideo name="Reviewer" mount={mount} media={media} caption={rows[1]}/>} participant={<UserParticipant initials="AB" media={media} scoring={false} caption={rows[0]}/>} conversation={<ConversationPanel captions={rows} bossName="Reviewer"/>} decisions={<ExtensionDecisionCard ready={open} remaining={10} extensions={1} seconds={60} working={false} onExtend={()=>setOpen(false)} onDecline={()=>setOpen(false)} onEnd={()=>setOpen(false)}/>} scorecard={<EvaluationScorecard criteria={[]} initialCoverage={0}/>} controls={<MeetingControls><button id="talk" onClick={()=>setTalk(x=>!x)}>Mute</button><button>Interrupt</button><button id="offer" onClick={()=>setOpen(true)}>Offer time</button><button>End meeting</button></MeetingControls>}/></main>;
}
createRoot(document.getElementById("root")!).render(<Fixture/>);
