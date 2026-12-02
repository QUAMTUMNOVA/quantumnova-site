import {getStore} from '@netlify/blobs';
import {createHash,timingSafeEqual} from 'node:crypto';
const ACCESS='8d718cf1221e422a7c2a683d30dadc2ecb8981d5aab089bfd10fd1cee527c808';
const MODEL='kling-video/v3.0/std/text-to-video';
const CONTINUATION='kling-video/v3.0/std/image-to-video';
const modelFor=i=>i===0?MODEL:CONTINUATION;
const LIMIT=1.8;
const STYLE="Premium stylised 3D animated supernatural workplace comedy, cinematic vertical 9:16, expressive poses and faces, physically textured materials, dynamic warm and cool lighting. One consistent cast: a stocky crimson demon with curled black horns, yellow eyes, chunky eyebrows, tiny fangs, dark purple cape, a deep theatrical adult male voice. Cheerful birthday-party living room: mint-green walls, purple sofa, colorful balloons, wooden coffee table with pink birthday cake and candles, doorway on right. Guests off camera. No captions or narration. Distinct, clearly timed dialogue and sound effects, no music.";
const SHOTS=["15-second cold open. Start with a cake and balloons in foreground. A crimson magical circle opens on the rug. A red demon erupts from the floor in an impressive puff of purple smoke. Dramatic medium close-up as he poses and bellows exactly: 'WHO DARES SUMMON ME?' He pauses, mouth closed. An unseen adult woman's voice from the right interrupts cheerfully: 'Oh good, the magician! You're twenty minutes late.' He freezes, looks utterly baffled at the cake and balloons. Offscreen guests clap. End with demon standing by the table, embarrassed. Natural acting, camera movement and a clear pause for the punchline.","15-second continuation. The demon puffs up, raises both hands and summons a beautiful swirling purple flame above his palm. He announces theatrically, exactly: 'BEHOLD! THE FLAMES OF THE ABYSS!' The fire harmlessly lights every candle on the pink birthday cake, in a spectacular little flourish. Offscreen applause, then a cheerful unseen adult voice: 'Can you make a balloon dog?' Demon lets his hands drop, stares toward the voice with a deadpan expression. End with him reluctantly holding a long yellow modelling balloon beside the same cake table. Show this comic reversal clearly, with expressive body language.","15-second continuation. The demon now wears a ridiculous little colorful party hat between his horns, expertly finishes twisting his yellow balloon into a dog. A dark purple portal opens behind him. Ominous offscreen male voice from the portal says exactly: 'Lord Varkul! The invasion begins now!' Demon checks an imaginary wristwatch, waves dismissively at the portal, and replies with perfect deadpan comic timing, exactly: 'Can't. I'm booked till four.' The portal shuts in offended silence. Offscreen party guests cheer and applaud. Demon smiles, holds up his balloon dog proudly. Hold final reaction. Same room and cake, consistent character design throughout. No other words."];
const input=(i,ref)=>({prompt:STYLE+' '+SHOTS[i]+(i>0?' Begin exactly at the supplied frame; preserve the demon's exact face, horns, cape, body proportions, the party room layout, cake and balloon colors. Keep the performance and pauses natural.':''),duration:15,sound:'on',multi_shots:false,cfg_scale:0.5,...(i===0?{aspect_ratio:'9:16'}:{image_url:ref})});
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
 const store=getStore({name:'storivello-wrong-summoning-v1',consistency:'strong'});
 const u=new URL(req.url), action=u.searchParams.get('action');
 const i=Number(u.searchParams.get('shot'));
 if(req.method==='POST'&&action==='reference-link'){
  if(![2,3].includes(i))return response({error:'invalid_shot'},400);
  const previous=await store.get('shot/'+(i-1),{type:'json'});
  if(previous?.state!=='completed')return response({error:'previous_scene_incomplete'},409);
  if(await store.get('shot/'+i,{type:'json'}))return response({error:'scene_already_reserved'},409);
  const path='continuity/'+i;
  const existing=await store.get(path,{type:'json'});
  if(existing?.url)return response({reference_ready:true});
  let media;try{media=new URL((await req.json()).image_url);}catch{return response({error:'invalid_image_url'},400);}
  if(media.origin!=='https://d2ol7oe51mr4n9.cloudfront.net'||media.username||media.password||media.search||media.hash||!/^\/user_[A-Za-z0-9]+\/[0-9a-f-]{36}\.png$/i.test(media.pathname))return response({error:'unexpected_reference'},400);
  const check=await fetch(media.href,{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!check.ok||!(check.headers.get('content-type')||'').startsWith('image/'))return response({error:'image_not_accessible'},422);
  await store.setJSON(path,{url:media.href},{onlyIfNew:true});
  return response({reference_ready:true});
 }
 const reference=await store.get('continuity/'+i,{type:'json'});
 if(req.method==='GET'&&action==='quote'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{try{const ref=j===0?null:await store.get('continuity/'+(j+1),{type:'json'});if(j>0&&!ref?.url)return {shot:j+1,usd:null,reference_required:true};const q=await hf(key,'estimate/'+modelFor(j),input(j,ref?.url));const usd=quoteUSD(q.data);return {shot:j+1,http_status:q.status,usd:q.ok&&Number.isFinite(usd)&&usd>0?usd:null};}catch{return {shot:j+1,usd:null};}}));
  return response({model:MODEL,shots:rows,total_usd:rows.every(x=>x.usd!==null)?rows.reduce((s,x)=>s+x.usd,0):null,approved:rows.every(x=>x.usd!==null&&x.usd<=LIMIT),max_total_usd:5.4});
 }
 if(req.method==='GET'&&action==='status'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{
   const path='shot/'+(j+1);const row=await store.get(path,{type:'json'});
   if(!row)return {shot:j+1,state:'planned'};
   if(!row.request_id||['completed','failed','rejected','canceled','nsfw'].includes(row.state))return row;
   try{const p=await hf(key,'requests/'+encodeURIComponent(row.request_id)+'/status');if(!p.ok)return row;const state=p.data.status||p.data.request?.status||row.state;const o=p.data.result||p.data.output||p.data;const candidate=o?.video?.url||(typeof o?.video==='string'?o.video:null);const next={...row,state,updated_at:new Date().toISOString()};if(state==='completed'&&typeof candidate==='string'&&candidate.startsWith('https://'))next.result_url=candidate;await store.setJSON(path,next);return next;}catch{return row;}
  }));
  return response({episode:'The Wrong Summoning',shots:rows,reserved_usd:rows.reduce((s,x)=>s+(x.quote_usd||0),0),max_total_usd:5.4});
 }
 if(req.method!=='POST'||action!=='submit'||!Number.isInteger(i)||i<1||i>SHOTS.length)return response({error:'invalid_action'},400);
 const path='shot/'+i;
 const current=await store.get(path,{type:'json'});if(current)return response({error:'already_reserved',shot:i,state:current.state},409);
 const others=await Promise.all(SHOTS.map((_,j)=>store.get('shot/'+(j+1),{type:'json'})));
 if(others.some(x=>x&&['submitting','outcome_unknown','rejected','blocked_no_credit'].includes(x.state)))return response({error:'reconcile_prior_submission'},409);
 if(i>1&&(!reference?.url||others[i-2]?.state!=='completed'))return response({error:'reference_required'},409);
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
