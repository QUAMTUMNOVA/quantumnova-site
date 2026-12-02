import {getStore} from '@netlify/blobs';
import {createHash,timingSafeEqual} from 'node:crypto';
const ACCESS='8d718cf1221e422a7c2a683d30dadc2ecb8981d5aab089bfd10fd1cee527c808';
const MODEL='kling-video/v3.0/std/text-to-video';
const CONTINUATION='kling-video/v3.0/std/image-to-video';
const modelFor=i=>MODEL;
const LIMIT=1.2;
const STYLE="Premium cinematic stylized 3D animated adult comedy, vertical 9:16, expressive acting and dry comic timing. Exact recurring Derek character: tall ivory skeleton with large dark eye sockets and tiny glowing blue pupils, black hooded robe with purple lining, articulated expressive jaw, deep gravelly adult male British-accented voice. Derek sits in a visitor chair opposite a middle-aged male human interviewer with short neatly parted brown hair, rectangular black glasses, navy suit, white shirt and red tie, slightly pompous professional adult male voice. Small modern HR office with teal accent wall, light oak desk, desk lamp, glass window and potted plant. Derek holds his rolled parchment scroll. Consistent clothes, proportions, room and lighting across shots. Natural room ambience, no narration, no captions, no music. Only speaker moves mouth, excellent intelligible dialogue, distinct reactions. Non-graphic supernatural workplace comedy.";
const SHOTS=["Ten-second opening. Medium two-shot across the desk. Interviewer cheerfully says 'So, what's your biggest weakness?' Derek thinks for a beat and replies in a perfectly dry voice 'Customer retention.' Cut to interviewer, who pauses, slowly looks up from his notepad, and clears his throat awkwardly. Derek stays completely straight-faced. Only these lines. Clean comic timing.","Ten-second continuation, identical HR office and characters. Interviewer says 'Can you give me an example of working to a deadline?' Derek slowly tilts his skull, points at himself and deadpans 'I AM the deadline.' Interviewer blinks twice, looks down at his questions, and quietly crosses one out. Derek folds his skeletal hands politely. Only these lines. Distinct speaker voices and clear mouth motion.","Ten-second final punchline, identical HR office and characters. Derek politely asks 'Can I have tomorrow off? I've got a funeral.' Interviewer sympathetically replies 'Of course. Someone close?' Derek unrolls his parchment, looks from it to the interviewer sitting directly across the desk, and calmly says 'About three feet.' Interviewer's smile drops instantly. He silently rolls his chair backwards away from Derek, terrified. Derek looks at him without moving. Hard cut. Speak only those exact lines, clear timing and strong visible reaction."];
const input=(i,ref)=>({prompt:STYLE+' '+SHOTS[i],duration:10,sound:'on',multi_shots:false,cfg_scale:0.5,aspect_ratio:'9:16'});
const response=(obj,status=200)=>Response.json(obj,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow'}});
async function hf(key,path,body){
 const r=await fetch('https://api.higgsfield.ai/'+path,{method:body?'POST':'GET',headers:{Authorization:'Key '+key,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});
 return {ok:r.ok,status:r.status,data:await r.json().catch(()=>({}))};
}
function quoteUSD(data){
 const n=Number(data.usd);if(Number.isFinite(n)&&n>0)return n;
 const d=data.pricing_description;
 if(data.type!=='description'||typeof d!=='string'||!d.includes('USD per second of output video at 720p')||!d.includes('Total price = selected rate × output duration in seconds'))return NaN;
 const m=d.match(/audio on \(sound=on\): \$([0-9]+(?:\.[0-9]+)?)/);
 return m?Math.ceil(Number(m[1])*10*1000)/1000:NaN;
}
export default async function(req){
 const auth=req.headers.get('authorization')||'';
 const hash=createHash('sha256').update(auth.startsWith('Bearer ')?auth.slice(7):'').digest();
 if(!timingSafeEqual(hash,Buffer.from(ACCESS,'hex')))return response({error:'unauthorized'},401);
 const key=Netlify.env.get('HF_KEY');
 if(!key)return response({error:'missing_key'},503);
 const store=getStore({name:'storivello-death-interview-2026-12-03',consistency:'strong'});
 const u=new URL(req.url), action=u.searchParams.get('action');
 const i=Number(u.searchParams.get('shot'));
 const reference=null;
 if(req.method==='GET'&&action==='quote'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{try{const ref=null;const q=await hf(key,'estimate/'+modelFor(j),input(j,ref?.url));const usd=quoteUSD(q.data);return {shot:j+1,http_status:q.status,usd:q.ok&&Number.isFinite(usd)&&usd>0?usd:null};}catch{return {shot:j+1,usd:null};}}));
  return response({model:MODEL,shots:rows,total_usd:rows.every(x=>x.usd!==null)?rows.reduce((s,x)=>s+x.usd,0):null,approved:rows.every(x=>x.usd!==null&&x.usd<=LIMIT),max_total_usd:3.6});
 }
 if(req.method==='GET'&&action==='status'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{
   const path='shot/'+(j+1);const row=await store.get(path,{type:'json'});
   if(!row)return {shot:j+1,state:'planned'};
   if(!row.request_id||['completed','failed','rejected','canceled','nsfw'].includes(row.state))return row;
   try{const p=await hf(key,'requests/'+encodeURIComponent(row.request_id)+'/status');if(!p.ok)return row;const state=p.data.status||p.data.request?.status||row.state;const o=p.data.result||p.data.output||p.data;const candidate=o?.video?.url||(typeof o?.video==='string'?o.video:null);const next={...row,state,updated_at:new Date().toISOString()};if(state==='completed'&&typeof candidate==='string'&&candidate.startsWith('https://'))next.result_url=candidate;await store.setJSON(path,next);return next;}catch{return row;}
  }));
  return response({episode:'Death Needs a Job',shots:rows,reserved_usd:rows.reduce((s,x)=>s+(x.quote_usd||0),0),max_total_usd:3.6});
 }
 if(req.method!=='POST'||action!=='submit'||!Number.isInteger(i)||i<1||i>SHOTS.length)return response({error:'invalid_action'},400);
 const path='shot/'+i;
 const current=await store.get(path,{type:'json'});if(current)return response({error:'already_reserved',shot:i,state:current.state},409);
 const others=await Promise.all(SHOTS.map((_,j)=>store.get('shot/'+(j+1),{type:'json'})));
 if(others.some(x=>x&&['submitting','outcome_unknown','rejected','blocked_no_credit'].includes(x.state)))return response({error:'reconcile_prior_submission'},409);
 
 const selectedModel=modelFor(i-1);const selectedInput=input(i-1,reference?.url);
 let q;try{q=await hf(key,'estimate/'+selectedModel,selectedInput);}catch{return response({error:'quote_unavailable'},502);}
 const cost=quoteUSD(q.data);
 if(!q.ok||!Number.isFinite(cost)||cost<=0||cost>LIMIT)return response({error:'quote_exceeds_cap_or_invalid',http_status:q.status},409);
 const row={shot:i,state:'submitting',quote_usd:cost,model:selectedModel,updated_at:new Date().toISOString()};
 const lock=await store.setJSON(path,row,{onlyIfNew:true});if(!lock.modified)return response({error:'already_reserved'},409);
 try{
  const p=await hf(key,selectedModel,selectedInput);
  const request_id=typeof p.data.request_id==='string'?p.data.request_id:null;
  const state=p.ok&&request_id?'submitted':p.status===402?'blocked_no_credit':p.ok?'outcome_unknown':'rejected';
  const next={...row,state,request_id,http_status:p.status,updated_at:new Date().toISOString()};
  await store.setJSON(path,next);return response(next,state==='submitted'?200:502);
 }catch{const next={...row,state:'outcome_unknown'};await store.setJSON(path,next);return response(next,502);}
}
export const config={rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:20}};
