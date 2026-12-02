import {getStore} from '@netlify/blobs';
import {createHash,timingSafeEqual} from 'node:crypto';
const ACCESS='8d718cf1221e422a7c2a683d30dadc2ecb8981d5aab089bfd10fd1cee527c808';
const MODEL='kling-video/v3.0/std/text-to-video';
const CONTINUATION='kling-video/v3.0/std/image-to-video';
const modelFor=i=>MODEL;
const LIMIT=1.8;
const STYLE="Premium stylized 3D animated comedy for a general adult audience, theatrical quality, vertical 9:16. Snappy expressive character animation, impeccable dialogue timing, eye contact and strong reaction shots, tactile fabrics, atmospheric cinematic lighting. Recurring exact character designs: DEREK, the Grim Reaper, tall ivory skeleton with large expressive dark eye sockets and tiny blue glowing pupils, a black hooded robe with purple lining, expressive articulated jaw, deep gravelly adult male British-accented voice. MAX, a scruffy adult male gamer with short messy brown hair, thick eyebrows, green t-shirt, dark gray joggers, expressive hazel eyes, casual young adult Australian male voice. Same compact nighttime gaming room: dark teal walls, purple LED strip, two black gaming chairs side-by-side, black desk, two monitors, purple game controllers, warm desk lamp, a closed window on right. No logos, no captions, no text, no narrator, no music. Clearly distinguish who speaks; only the current speaker moves their mouth. Natural game and room sounds. Non-graphic supernatural farce, no real injuries.";
const SHOTS=["15-second opening, fast funny setup. Max is seated gaming with a purple controller, screen light flickers. Derek the Grim Reaper materializes silently in a puff of purple smoke behind him, holding a small parchment scroll. Derek leans over and gravely says 'Your time has come.' Max doesn't even look up and says 'Hang on, we're one player short.' Derek stares in baffled silence. Max casually holds a second purple controller out behind him. Cut to close-up of Derek considering the controller like a very difficult moral decision. Derek reluctantly grabs it and says 'Fine. One game.' End with Derek pulling the second black gaming chair closer to the desk. Clearly timed dialogue, comedic pauses, no other words.","15-second scene, same Max and Derek in the exact same purple-lit gaming room sitting side-by-side in black gaming chairs, both holding purple controllers, Derek now wearing a black gaming headset over his hood. Start immediately with Derek absolutely losing his mind at the game: he leans forward, clutches controller, yells 'REVIVE ME, YOU USELESS BASTARD!' Max slowly turns to stare at him with raised eyebrows and says 'Mate. You're literally Death.' Derek points furiously toward the unseen monitor and shouts 'THEN WHY AM I ON A RESPAWN TIMER?!' Max bursts into disbelieving laughter, Derek furiously taps controller buttons. Hold a sharp comic reaction shot. No other dialogue.","15-second scene, same Max and Derek in same purple-lit gaming room, sitting side-by-side in black gaming chairs, same wardrobe, purple controllers, Derek wearing his black headset. A comically old-fashioned ringing sound interrupts. Derek takes a small black phone out of his robe and answers it without looking away from the game. Stern adult male voice on phone says 'Derek! You're three hundred souls behind!' Derek, still staring at game, responds proudly 'I'm on a kill streak.' Phone voice shouts 'IN REAL LIFE, DEREK!' Derek winces and slowly holds phone away from ear. Max visibly struggles not to laugh. Derek sheepishly hangs up and says 'Sorry. Work.' He immediately grabs controller again. No other words.","15-second closing payoff, same Max and Derek in identical gaming room, black chairs and purple lighting, Derek wearing black headset, both holding purple controllers. A cocky adult male teammate's tinny voice from headset says 'You two are trash. Uninstall the game.' Derek freezes. He slowly takes off headset and pulls out his little parchment scroll. Max, suddenly anxious, says 'Wait, are you here to take me now?' Derek looks straight at him, deadpan, and replies 'Nah. What's this bloke's address?' Max stares in shock, then grins and excitedly leans toward the scroll to help. Derek looks back at the headset with narrowed glowing blue eyes. The teammate's voice is cut off by a comically abrupt disconnect sound. End on Max and Derek exchanging a conspiratorial look, hard cut to black. No actual violence, no address is spoken or shown, no extra words. Let the punchline breathe."];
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
 const store=getStore({name:'storivello-death-gaming-2026-12-03',consistency:'strong'});
 const u=new URL(req.url), action=u.searchParams.get('action');
 const i=Number(u.searchParams.get('shot'));
 const reference=null;
 if(req.method==='GET'&&action==='quote'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{try{const ref=null;const q=await hf(key,'estimate/'+modelFor(j),input(j,ref?.url));const usd=quoteUSD(q.data);return {shot:j+1,http_status:q.status,usd:q.ok&&Number.isFinite(usd)&&usd>0?usd:null};}catch{return {shot:j+1,usd:null};}}));
  return response({model:MODEL,shots:rows,total_usd:rows.every(x=>x.usd!==null)?rows.reduce((s,x)=>s+x.usd,0):null,approved:rows.every(x=>x.usd!==null&&x.usd<=LIMIT),max_total_usd:7.2});
 }
 if(req.method==='GET'&&action==='status'){
  const rows=await Promise.all(SHOTS.map(async(_,j)=>{
   const path='shot/'+(j+1);const row=await store.get(path,{type:'json'});
   if(!row)return {shot:j+1,state:'planned'};
   if(!row.request_id||['completed','failed','rejected','canceled','nsfw'].includes(row.state))return row;
   try{const p=await hf(key,'requests/'+encodeURIComponent(row.request_id)+'/status');if(!p.ok)return row;const state=p.data.status||p.data.request?.status||row.state;const o=p.data.result||p.data.output||p.data;const candidate=o?.video?.url||(typeof o?.video==='string'?o.video:null);const next={...row,state,updated_at:new Date().toISOString()};if(state==='completed'&&typeof candidate==='string'&&candidate.startsWith('https://'))next.result_url=candidate;await store.setJSON(path,next);return next;}catch{return row;}
  }));
  return response({episode:'Death Can Wait',shots:rows,reserved_usd:rows.reduce((s,x)=>s+(x.quote_usd||0),0),max_total_usd:7.2});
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
