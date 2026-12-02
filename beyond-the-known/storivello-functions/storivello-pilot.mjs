import {getStore} from '@netlify/blobs';
import {createHash,timingSafeEqual} from 'node:crypto';
const ACCESS='8d718cf1221e422a7c2a683d30dadc2ecb8981d5aab089bfd10fd1cee527c808';
const MODEL='kling-video/v3.0/std/text-to-video';
const LIMIT=1.50; // six fixed shots = at most US$9 in provider estimates
const STYLE='Original polished cinematic 3D animated animal comedy, vertical 9:16. Same cozy dark teal kitchen, cream refrigerator with brass handle, warm moonlight from left, walnut floor. Same small grey raccoon with black face mask, ringed tail and green night-vision goggles pushed up on forehead, same adult black-and-tan female Rottweiler with floppy ears and pink collar. Expressive faces, appealing stylized proportions, smooth physical comedy, no human characters, no text, no logos, no dialogue.';
const SHOTS=[
'Opening hook: low camera tracks the little raccoon sneaking around the kitchen doorway, looking left and right, then dramatically lowers his green goggles and tiptoes toward the cream refrigerator. Suspenseful but funny.',
'Wide shot: the big Rottweiler sleeps curled on the walnut floor directly in front of the refrigerator. The raccoon freezes, then raises one tiny paw and tiptoes gingerly around her sleeping muzzle. Her ear twitches.',
'Medium shot: the raccoon reaches up to the brass fridge handle, slowly pulls the door open, glances back toward the sleeping dog. The refrigerator casts warm light across his delighted face. Carefully paced stealth comedy.',
'Close-up: inside the fridge is an elaborate animal-safe peanut-butter and carrot cake, cream-colored frosting, no chocolate. The raccoon gazes in awe, eyes wide, paws clasped, then reaches toward the cake. Soft dramatic golden glow, humorous heavenly reveal.',
'Medium close shot: the Rottweiler suddenly stands behind the raccoon, staring over his shoulder at the cake. The raccoon notices her shadow and freezes, turns slowly with guilty wide eyes. Hold the comic reaction. Dog looks stern but never threatening.',
'Wide final payoff: the Rottweiler nudges two empty plates on the floor toward the raccoon with her nose, then gives a mischievous wink. The raccoon smiles in relief and gives a cheeky thumbs-up. Both sit side by side beside the open refrigerator and cake, no eating. Warm funny ending.'
];
const input=i=>({prompt:STYLE+' '+SHOTS[i],duration:5,aspect_ratio:'9:16',sound:'off',multi_shots:false,cfg_scale:0.5});
const response=(obj,status=200)=>Response.json(obj,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex,nofollow'}});
async function hf(key,path,body){
 const r=await fetch('https://api.higgsfield.ai/'+path,{method:body?'POST':'GET',headers:{Authorization:'Key '+key,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});
 return {ok:r.ok,status:r.status,data:await r.json().catch(()=>({}))};
}
function quoteUSD(data){
 const n=Number(data.usd);if(Number.isFinite(n)&&n>0)return n;
 const d=data.pricing_description;
 if(data.type!=='description'||typeof d!=='string'||!d.includes('USD per second of output video at 720p')||!d.includes('Total price = selected rate × output duration in seconds'))return NaN;
 const m=d.match(/audio off \(sound=off\): \$([0-9]+(?:\.[0-9]+)?)/);
 return m?Math.ceil(Number(m[1])*5*1000)/1000:NaN;
}
export default async function(req){
 const auth=req.headers.get('authorization')||'';
 const hash=createHash('sha256').update(auth.startsWith('Bearer ')?auth.slice(7):'').digest();
 if(!timingSafeEqual(hash,Buffer.from(ACCESS,'hex')))return response({error:'unauthorized'},401);
 const key=Netlify.env.get('HF_KEY');
 if(!key)return response({error:'missing_key'},503);
 const store=getStore({name:'storivello-pilot-001',consistency:'strong'});
 const u=new URL(req.url), action=u.searchParams.get('action');
 const i=Number(u.searchParams.get('shot'));
 if(req.method==='GET'&&action==='quote'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{try{const q=await hf(key,'estimate/'+MODEL,input(j));const usd=quoteUSD(q.data);return {shot:j+1,http_status:q.status,usd:q.ok&&Number.isFinite(usd)&&usd>0?usd:null};}catch{return {shot:j+1,usd:null};}}));
  return response({model:MODEL,shots:rows,total_usd:rows.every(x=>x.usd!==null)?rows.reduce((s,x)=>s+x.usd,0):null,approved:rows.every(x=>x.usd!==null&&x.usd<=LIMIT),max_total_usd:9});
 }
 if(req.method==='GET'&&action==='status'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{
   const path='shot/'+(j+1);const row=await store.get(path,{type:'json'});
   if(!row)return {shot:j+1,state:'planned'};
   if(!row.request_id||['completed','failed','rejected','canceled','nsfw'].includes(row.state))return row;
   try{const p=await hf(key,'requests/'+encodeURIComponent(row.request_id)+'/status');if(!p.ok)return row;const state=p.data.status||p.data.request?.status||row.state;const o=p.data.result||p.data.output||p.data;const candidate=o?.video?.url||(typeof o?.video==='string'?o.video:null);const next={...row,state,updated_at:new Date().toISOString()};if(state==='completed'&&typeof candidate==='string'&&candidate.startsWith('https://'))next.result_url=candidate;await store.setJSON(path,next);return next;}catch{return row;}
  }));
  return response({episode:'Storivello 001',shots:rows,reserved_usd:rows.reduce((s,x)=>s+(x.quote_usd||0),0),max_total_usd:9});
 }
 if(req.method!=='POST'||action!=='submit'||!Number.isInteger(i)||i<1||i>SHOTS.length)return response({error:'invalid_action'},400);
 const path='shot/'+i;
 const current=await store.get(path,{type:'json'});if(current)return response({error:'already_reserved',shot:i,state:current.state},409);
 const others=await Promise.all(SHOTS.map((_,j)=>store.get('shot/'+(j+1),{type:'json'})));
 if(others.some(x=>x&&['submitting','outcome_unknown','rejected','blocked_no_credit'].includes(x.state)))return response({error:'reconcile_prior_submission'},409);
 let q;try{q=await hf(key,'estimate/'+MODEL,input(i-1));}catch{return response({error:'quote_unavailable'},502);}
 const cost=quoteUSD(q.data);
 if(!q.ok||!Number.isFinite(cost)||cost<=0||cost>LIMIT)return response({error:'quote_exceeds_cap_or_invalid',http_status:q.status},409);
 const row={shot:i,state:'submitting',quote_usd:cost,model:MODEL,updated_at:new Date().toISOString()};
 const lock=await store.setJSON(path,row,{onlyIfNew:true});if(!lock.modified)return response({error:'already_reserved'},409);
 try{
  const p=await hf(key,MODEL,input(i-1));
  const request_id=typeof p.data.request_id==='string'?p.data.request_id:null;
  const state=p.ok&&request_id?'submitted':p.status===402?'blocked_no_credit':p.ok?'outcome_unknown':'rejected';
  const next={...row,state,request_id,http_status:p.status,updated_at:new Date().toISOString()};
  await store.setJSON(path,next);return response(next,state==='submitted'?200:502);
 }catch{const next={...row,state:'outcome_unknown'};await store.setJSON(path,next);return response(next,502);}
}
export const config={rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:20}};
