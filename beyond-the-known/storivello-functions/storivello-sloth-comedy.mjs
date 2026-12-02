import {getStore} from '@netlify/blobs';
import {createHash,timingSafeEqual} from 'node:crypto';
const ACCESS='8d718cf1221e422a7c2a683d30dadc2ecb8981d5aab089bfd10fd1cee527c808';
const MODEL='kling-video/v3.0/std/text-to-video';
const CONTINUATION='kling-video/v3.0/std/image-to-video';
const modelFor=i=>MODEL;
const LIMIT=1.8;
const STYLE="Premium stylized 3D theatrical animated comedy, vertical 9:16. Rich tactile fur, expressive character animation, professional cinematic lighting and staging, snappy comedy timing with exaggerated reactions, detailed believable set, no text, no captions, no logos, no narrator, natural sound effects. Recurring characters: small anthropomorphic gray raccoon, black eye mask, green zip-up hoodie, short round ears, frantic expressive eyes, fast slightly raspy adult male voice. Brown three-toed anthropomorphic sloth, round beige face, sleepy eyes, orange Hawaiian shirt, slow calm adult male voice. A friendly blue-uniformed anthropomorphic bulldog police officer with a deep dry voice. Match character proportions and clothing precisely. Family-friendly absurd slapstick, no injuries, no weapons.";
const SHOTS=["Self-contained 15-second comic cold open with a clear payoff. Bright sunny city street, a tiny pale turquoise compact car parked at the curb. Inside, the sloth sits behind the wheel wearing his orange Hawaiian shirt. The raccoon in green hoodie leaps into the passenger seat carrying a comically oversized bulging sack with a dollar symbol, eyes wide. He shouts 'GO! GO! GO!' Sloth looks at him, ever so slowly raises one hand to reach the seatbelt. The raccoon watches in horror as a bulldog police officer strolls casually past the car, eating a donut. The bulldog stops, calmly taps the passenger window and says 'Going somewhere?' The raccoon looks at the still-stationary car, defeated, and says 'Apparently not.' Hold a close-up of his deadpan face as the sloth finally clicks the seatbelt. Very clear physical comedy, no chase, no collision, distinct pauses, exactly these lines and no other dialogue.","Self-contained 15-second comedic sequel, same exact gray raccoon in green hoodie, orange-shirted brown sloth, blue uniform bulldog officer. Inside a brightly lit police station booking area. Raccoon stands beside the desk, resigned and embarrassed. Bulldog behind desk says dryly 'Your accomplice is still in the parking lot.' Cut to exterior seen through large station window: the same pale turquoise compact car is slowly inching toward a parking space, the sloth turning the wheel absurdly slowly. Cut back to raccoon: 'He was our getaway driver.' Bulldog looks up, completely deadpan: 'From what, a glacier?' Raccoon stares into camera, offended and speechless. Through window, the little turquoise car has barely moved. End on a tiny audible car horn beep and raccoon covering his face with both hands. Clear reactions, no other dialogue, no extra characters, playful comic timing."];
const input=(i,ref)=>({prompt:STYLE+' '+SHOTS[i],duration:15,sound:'on',multi_shots:false,cfg_scale:0.5,aspect_ratio:'9:16'});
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
 const store=getStore({name:'storivello-sloth-comedy-2026-12-03',consistency:'strong'});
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
  return response({episode:'The Getaway Driver',shots:rows,reserved_usd:rows.reduce((s,x)=>s+(x.quote_usd||0),0),max_total_usd:3.6});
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
