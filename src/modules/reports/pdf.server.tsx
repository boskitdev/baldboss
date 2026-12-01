import {statusLabel} from "@/modules/sessions/presentation";
import "server-only";
import {Document,Page,Text,View,StyleSheet,renderToBuffer,Font} from "@react-pdf/renderer";
import {join} from "node:path";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import type {ReportProjection} from "./projection";
const fontDir=join(process.cwd(),"node_modules","dejavu-fonts-ttf","ttf");
Font.register({family:"BaldBoss Sans",fonts:[{src:join(fontDir,"DejaVuSans.ttf"),fontWeight:400},{src:join(fontDir,"DejaVuSans-Bold.ttf"),fontWeight:700}]});
const styles=StyleSheet.create({page:{fontFamily:"BaldBoss Sans",fontSize:10,color:"#242424",paddingTop:42,paddingBottom:48,paddingHorizontal:42,lineHeight:1.4},brand:{fontSize:11,lineHeight:1.4,color:"#765500",fontWeight:"bold",marginBottom:8},title:{fontSize:24,lineHeight:1.4,minHeight:34,fontWeight:"bold",marginBottom:9},meta:{fontSize:10,lineHeight:1.4,color:"#555",marginBottom:10},heading:{fontSize:14,lineHeight:1.4,fontWeight:"bold",marginTop:16,marginBottom:5,color:"#252525"},label:{fontSize:11,lineHeight:1.4,fontWeight:"bold",marginTop:6},body:{marginBottom:5},rule:{borderBottomWidth:1,borderBottomColor:"#dddddd",paddingBottom:6,marginBottom:6}});
Font.registerHyphenationCallback(word=>word.length>48?Array.from(word):[word]);
const shown=(v:number|string|null|undefined)=>v??"Not available";
export async function renderReportPdf(r:ReportProjection){
 const body=await renderToBuffer(<Document title="BaldBoss evaluation report" author="BaldBoss"><Page size="A4" style={styles.page} wrap>
 <Text style={styles.brand}>BALDBOSS / EVALUATION</Text><Text style={styles.title}>{r.sessionTitle??"Meeting report"}</Text><Text style={styles.meta}>{r.bossName} | {r.rubricName} | {statusLabel(r.status)}</Text>
 <View style={styles.rule}><Text>Initial: {shown(r.initial?.score)} {r.initial?.score!=null?(r.initial.provisional?"(provisional)":"(official)"):""} | Coverage: {r.initial?r.initial.coverageBps/100+"%":"Not available"}</Text><Text>Final: {shown(r.final?.score)} {r.final?.score!=null?(r.final.provisional?"(provisional)":"(official)"):""} | Coverage: {r.final?r.final.coverageBps/100+"%":"Not available"}</Text><Text>Comparable delta: {shown(r.delta)} ({r.comparableCoverageBps/100}% common coverage) | Verdict: {statusLabel(r.verdict)}</Text></View>
 {(["original","revised"] as const).map(phase=><View key={phase}><Text style={styles.heading} minPresenceAhead={38}>{phase==="original"?"Original proposal":"Revised proposal"}</Text><Text style={styles.body}>{r[phase]?.summary??"Not available"}</Text>{Object.entries(r[phase]?.fields??{}).map(([k,v])=><View key={k}><Text style={styles.label}>{statusLabel(k)}</Text><Text style={styles.body}>{v}</Text></View>)}</View>)}
 <Text style={styles.heading} minPresenceAhead={38}>Criterion comparison</Text>{r.criteria.map((c,i)=><View key={i} style={styles.rule}><Text style={styles.label}>{c.name} ({c.weightBps/100}%)</Text><Text>Initial: {c.initial?.score==null?statusLabel(c.initial?.status):shown(c.initial.score)} | Final: {c.final?.score==null?statusLabel(c.final?.status):shown(c.final.score)} | Delta: {shown(c.delta)}</Text>{c.initial&&<Text style={styles.body}>Initial rationale: {c.initial.rationale}</Text>}{c.final&&<Text style={styles.body}>Final rationale: {c.final.rationale}</Text>}</View>)}
 <Text style={styles.heading} minPresenceAhead={38}>Priority improvements</Text>{r.priorities.length?r.priorities.map((p,i)=><View key={i}><Text style={styles.label}>{p.criterion}</Text><Text style={styles.body}>{p.rationale}</Text></View>):<Text>No ranked improvements available.</Text>}
 <Text style={styles.heading} minPresenceAhead={38}>Accepted contributions</Text>{r.contributions.length?r.contributions.map((c,i)=><View key={i}><Text style={styles.label}>{statusLabel(c.field)} | {statusLabel(c.origin)} | {statusLabel(c.kind)}</Text><Text>Before: {shown(c.before)}</Text><Text style={styles.body}>After: {shown(c.after)}</Text></View>):<Text>No accepted contributions.</Text>}
 <Text style={styles.heading} minPresenceAhead={38}>Research evidence</Text>{r.research.length?r.research.map((e,i)=><View key={i}><Text style={styles.label}>{e.claim}</Text><Text>{e.summary}</Text><Text style={styles.meta}>{statusLabel(e.verificationStatus)} | {e.sourceTitle??"No source title"} | {e.sourceUrl??"No source URL"}</Text></View>):<Text>No research evidence.</Text>}
 <Text style={styles.heading} minPresenceAhead={38}>Methodology</Text><Text>{r.methodology}</Text></Page></Document>);
 // React-PDF remains the body layout engine; stamp page numbers after pagination.
 // Fixed dynamic Text was absent in actual multi-page output.
 const pdf=await PDFDocument.load(body),font=await pdf.embedFont(StandardFonts.Helvetica),pages=pdf.getPages();
 for(const [i,page] of pages.entries()){const label="BaldBoss | "+(i+1)+" / "+pages.length;page.drawText(label,{font,size:9,x:page.getWidth()-42-font.widthOfTextAtSize(label,9),y:22,color:rgb(.4,.4,.4)});}
 return Buffer.from(await pdf.save({useObjectStreams:false}));
}
