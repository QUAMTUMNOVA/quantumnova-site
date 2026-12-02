import {getStore} from '@netlify/blobs';
import {createHash,timingSafeEqual} from 'node:crypto';
const ACCESS='8d718cf1221e422a7c2a683d30dadc2ecb8981d5aab089bfd10fd1cee527c808';
const MODEL='kling-video/v3.0/std/text-to-video';
const CONTINUATION='kling-video/v3.0/std/image-to-video';
const modelFor=i=>i===0?MODEL:CONTINUATION;
const LIMIT=2.8;
const STYLE="Premium stylised 3D animated sitcom, vertical 9:16. Expressive exaggerated cartoon proportions, cozy teal living room at night, mustard-yellow couch, warm orange floor lamp at right, television offscreen right. A pear-shaped floating white ghost with lilac translucent edges, large eyebrows and small floating hands, theatrical youthful male tenor. A tired middle-aged man with short dark brown hair, thick eyebrows, rectangular nose, green sweater and navy trousers, dry low male baritone. Natural American English, distinct voices, clean synchronized dialogue. No narration, text, subtitles or music.";
const SHOTS=["15-second continuous medium two-shot. Man lounges at right with black remote, watching TV. Ghost bursts in at left in lilac smoke, raises hands theatrically and says exactly: 'Behold! I am your worst nightmare!' Man barely looks up and replies exactly: 'Unless you're my electricity bill, move. I'm watching TV.' Hold the ghost's embarrassed reaction. Ghost notices remote. Both characters remain visible at end. No other words.","15-second continuation in exactly the same living room with identical characters. Ghost at left lifts remote from the man at right with purple telekinesis, expecting fear. Man holds out an open hand and ghost floats the remote into it. Man says exactly: 'Thanks.' Ghost deflates, floats onto couch and says exactly: 'So... what are we watching?' Both look toward TV, man offers popcorn, ghost grins. No other words."];
const input=(i,ref)=>({prompt:STYLE+' '+SHOTS[i]+(i===1?' Begin exactly at the supplied frame; preserve both characters, couch, clothing, ghost face and living room. Keep the performances distinct and natural.':''),duration:15,sound:'on',multi_shots:false,cfg_scale:0.5,...(i===0?{aspect_ratio:'9:16'}:{image_url:ref})});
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
 return m?Math.ceil(Number(m[1])*15*1000)/1000:NaN;
}
export default async function(req){
 const auth=req.headers.get('authorization')||'';
 const hash=createHash('sha256').update(auth.startsWith('Bearer ')?auth.slice(7):'').digest();
 if(!timingSafeEqual(hash,Buffer.from(ACCESS,'hex')))return response({error:'unauthorized'},401);
 const key=Netlify.env.get('HF_KEY');
 if(!key)return response({error:'missing_key'},503);
 const store=getStore({name:'storivello-pilot-002',consistency:'strong'});
 const u=new URL(req.url), action=u.searchParams.get('action');
 const i=Number(u.searchParams.get('shot'));
 if(req.method==='POST'&&action==='reference'){
  const first=await store.get('shot/1',{type:'json'});
  if(first?.state!=='completed')return response({error:'first_scene_incomplete'},409);
  if(await store.get('shot/2',{type:'json'}))return response({error:'scene_2_already_reserved'},409);
  const existing=await store.get('continuity',{type:'json'});
  if(existing?.url)return response({reference_ready:true});
  if(req.headers.get('content-type')!=='image/jpeg')return response({error:'jpeg_required'},415);
  const bytes=new Uint8Array(await req.arrayBuffer());
  if(bytes.length<1000||bytes.length>2000000||bytes[0]!==255||bytes[1]!==216)return response({error:'invalid_jpeg'},400);
  try{
   const slot=await hf(key,'files/generate-upload-url',{content_type:'image/jpeg'});
   if(!slot.ok)return response({error:'upload_slot_failed',http_status:slot.status},502);
   const {upload_url,upload_headers,public_url}=slot.data;
   if(typeof upload_url!=='string'||typeof public_url!=='string'||new URL(upload_url).protocol!=='https:'||new URL(public_url).protocol!=='https:')return response({error:'invalid_upload_slot'},502);
   const headers=new Headers(upload_headers||{});
   if(!headers.has('content-type'))headers.set('content-type','image/jpeg');
   const uploaded=await fetch(upload_url,{method:'PUT',headers,body:bytes,signal:AbortSignal.timeout(20000)});
   if(!uploaded.ok)return response({error:'reference_upload_failed',http_status:uploaded.status},502);
   await store.setJSON('continuity',{url:public_url});
   return response({reference_ready:true});
  }catch{return response({error:'reference_upload_failed'},502);}
 }
 const reference=await store.get('continuity',{type:'json'});
 if(req.method==='GET'&&action==='quote'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{try{if(j===1&&!reference?.url)return {shot:j+1,usd:null,reference_required:true};const q=await hf(key,'estimate/'+modelFor(j),input(j,reference?.url));const usd=quoteUSD(q.data);return {shot:j+1,http_status:q.status,usd:q.ok&&Number.isFinite(usd)&&usd>0?usd:null};}catch{return {shot:j+1,usd:null};}}));
  return response({model:MODEL,shots:rows,total_usd:rows.every(x=>x.usd!==null)?rows.reduce((s,x)=>s+x.usd,0):null,approved:rows.every(x=>x.usd!==null&&x.usd<=LIMIT),max_total_usd:5.6});
 }
 if(req.method==='GET'&&action==='status'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{
   const path='shot/'+(j+1);const row=await store.get(path,{type:'json'});
   if(!row)return {shot:j+1,state:'planned'};
   if(!row.request_id||['completed','failed','rejected','canceled','nsfw'].includes(row.state))return row;
   try{const p=await hf(key,'requests/'+encodeURIComponent(row.request_id)+'/status');if(!p.ok)return row;const state=p.data.status||p.data.request?.status||row.state;const o=p.data.result||p.data.output||p.data;const candidate=o?.video?.url||(typeof o?.video==='string'?o.video:null);const next={...row,state,updated_at:new Date().toISOString()};if(state==='completed'&&typeof candidate==='string'&&candidate.startsWith('https://'))next.result_url=candidate;await store.setJSON(path,next);return next;}catch{return row;}
  }));
  return response({episode:'Storivello 002',shots:rows,reserved_usd:rows.reduce((s,x)=>s+(x.quote_usd||0),0),max_total_usd:5.6});
 }
 if(req.method!=='POST'||action!=='submit'||!Number.isInteger(i)||i<1||i>SHOTS.length)return response({error:'invalid_action'},400);
 const path='shot/'+i;
 const current=await store.get(path,{type:'json'});if(current)return response({error:'already_reserved',shot:i,state:current.state},409);
 const others=await Promise.all(SHOTS.map((_,j)=>store.get('shot/'+(j+1),{type:'json'})));
 if(others.some(x=>x&&['submitting','outcome_unknown','rejected','blocked_no_credit'].includes(x.state)))return response({error:'reconcile_prior_submission'},409);
 if(i===2&&(!reference?.url||others[0]?.state!=='completed'))return response({error:'reference_required'},409);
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
