// Swipe Study v2: review box (spaced repetition) + swipe deck + interactive textbook.
{
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=s=>esc(s).replace(/`([^`]+)`/g,"<code>$1</code>");
const paras=s=>String(s||"").split(/\n\n+/).map(p=>`<p>${fmt(p)}</p>`).join("");
const okUrl=u=>typeof u==="string"&&/^https:\/\//.test(u);
const RM=matchMedia("(prefers-reduced-motion: reduce)").matches;
const DAY=864e5,MIN=6e4;
const dkey=(t=Date.now())=>{const d=new Date(t);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
const plural=(n,w,p)=>n+" "+(n===1?w:(p||w+"s"));

const TOPICS={py:"Python",sql:"SQL",stats:"Statistics",ml:"ML modelling",ai:"GenAI & agents",bi:"Power BI & DAX",terms:"Industry terms",career:"Career",events:"Events",news:"News"};
const QTOPICS=["py","sql","stats","ml","ai","bi","terms","career"];
const SLOT={1:{l:"Every visit",ms:10*MIN},2:{l:"1 day",ms:DAY},3:{l:"3 days",ms:3*DAY},4:{l:"1 week",ms:7*DAY},5:{l:"16 days",ms:16*DAY}};

/* ---------- book ---------- */
const BOOK=window.BOOK||{chapters:[],link:{}};
const CH=BOOK.chapters;
const SECS=[];const SEC={};
for(const ch of CH)for(const s of ch.secs){s.ch=ch;SECS.push(s);SEC[s.id]=s}
const CH_OF_T=Object.fromEntries(CH.map(c=>[c.t,c]));
const strip=h=>String(h||"").replace(/<[^>]+>/g," ").replace(/&[a-z#0-9]+;/gi," ").replace(/\s+/g," ").trim();
for(const s of SECS){s.text=strip(s.html+" "+s.items.map(i=>i.q+" "+i.a).join(" "));s.lc=(s.title+" "+s.text).toLowerCase()}

/* ---------- state ---------- */
const KEY="swipestudy.v2",OLD="swipestudy.v1";
const fresh=()=>({v:2,ts:0,box:{},saved:[],gone:[],w:{},off:{},read:{},prac:{},days:{},goal:20,gen:[],last:null,ans:{n:0,ok:0}});
function migrate(o){const s=fresh();if(!o||typeof o!=="object")return s;
  for(const k of ["saved","gone","gen"])if(Array.isArray(o[k]))s[k]=o[k];
  for(const k of ["w","off"])if(o[k]&&typeof o[k]==="object")s[k]=o[k];
  if(o.ans)s.ans={n:+o.ans.n||0,ok:+o.ans.ok||0};
  s.ts=o.ts||0;return s}
let S=fresh();
try{const raw=localStorage.getItem(KEY);if(raw)S=Object.assign(fresh(),JSON.parse(raw));else{const old=localStorage.getItem(OLD);if(old){S=migrate(JSON.parse(old));localStorage.setItem(KEY,JSON.stringify(S))}}}catch(e){}

/* ---------- cards ---------- */
let ALL=[],BY={};
const isRead=c=>c.kind==="read"||c.kind==="info";
const isQuiz=c=>!isRead(c);
const secOf=c=>c&&(c.sec||BOOK.link[c.id]);
function index(){
  ALL=(window.CARDS||[]).map((c,i)=>Object.assign({id:"s"+i},c))
    .concat((window.READS||[]).map((c,i)=>Object.assign({id:"r"+i},c)))
    .concat(S.gen);
  BY={};for(const c of ALL)BY[c.id]=c;
  for(const s of SECS)s.cards=[];
  for(const c of ALL)if(isQuiz(c)){const s=SEC[secOf(c)];if(s)s.cards.push(c.id)}
}
index();
const weight=t=>S.w[t]??1;
const eligible=c=>c&&isQuiz(c)&&!S.off[c.t]&&!S.gone.includes(c.id);
const due=c=>{const r=S.box[c.id];return r&&r.due<=Date.now()};
const cardM=id=>{const r=S.box[id];return r?Math.max(0,(r.b-1)/4):0};

/* ---------- mastery ---------- */
function secScore(s){
  if(s.kind==="practice"){const n=s.items.length;if(!n)return 0;let ok=0;s.items.forEach((_,i)=>{if(S.prac[s.id+"#"+i]===1)ok++});return ok/n}
  const ids=s.cards.filter(id=>!S.gone.includes(id));const rd=S.read[s.id]?1:0;
  if(!ids.length)return rd;
  return .8*ids.reduce((a,id)=>a+cardM(id),0)/ids.length+.2*rd;
}
const secTouched=s=>S.read[s.id]||s.cards.some(id=>S.box[id])||s.items.some((_,i)=>S.prac[s.id+"#"+i]!==undefined);
function level(s){const v=secScore(s);if(!secTouched(s))return[0,"Not started"];if(v>=.8)return[3,"Mastered"];if(v>=.4)return[2,"Getting there"];return[1,"Learning"]}
const chScore=ch=>ch.secs.length?ch.secs.reduce((a,s)=>a+secScore(s),0)/ch.secs.length:0;
const pct=v=>Math.round(v*100)+"%";

/* ---------- persistence + sync ---------- */
let ref=null,writing=false,again=false,wt=0;
function persist(){S.ts=Date.now();try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}clearTimeout(wt);wt=setTimeout(push,1500)}
async function push(){
  if(!ref)return;if(writing){again=true;return}
  writing=true;try{await ref.set(JSON.parse(JSON.stringify(S)))}catch(e){if(e&&e.code==="invalid_argument")ref=null}
  writing=false;if(again){again=false;push()}
}
async function remote(){
  try{
    const [db,user]=await Promise.all([claude.use("db"),claude.use("user")]);
    if(!db||!user)return;const id=await user.id();if(!id)return;
    const r=db.doc("data/users/"+id+"/state");
    const snap=await Promise.race([r.get(),new Promise((_,j)=>setTimeout(()=>j({code:"timeout"}),10000))]);
    ref=r;
    if(snap.exists){const d=snap.data();
      if(d&&d.ts>S.ts){S=d.v===2?Object.assign(fresh(),JSON.parse(JSON.stringify(d))):Object.assign(migrate(d),{box:S.box,read:S.read,prac:S.prac,days:S.days});
        try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}index();render();return}}
    if(S.ts)push();
  }catch(e){}
}

/* ---------- grading ---------- */
function grade(id,ok,guess){
  const prev=S.box[id]?{...S.box[id]}:null;const r=S.box[id]?{...S.box[id]}:{b:0,n:0,ok:0};
  r.n++;if(ok)r.ok++;
  if(!ok)r.b=1;else if(guess)r.b=Math.max(1,r.b||1);else r.b=r.b?Math.min(5,r.b+1):2;
  r.due=Date.now()+(ok&&guess?DAY:SLOT[r.b].ms);r.last=Date.now();
  S.box[id]=r;S.ans.n++;if(ok)S.ans.ok++;const k=dkey();S.days[k]=(S.days[k]||0)+1;persist();
  return prev;
}
function regrade(id,prev,ok,guess){
  // undo the last grade of this card, then grade again (used by the "Lucky guess" toggle)
  if(prev)S.box[id]=prev;else delete S.box[id];S.ans.n--;if(ok)S.ans.ok--;const k=dkey();S.days[k]=Math.max(0,(S.days[k]||1)-1);
  return grade(id,ok,guess);
}

/* ---------- decks ---------- */
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function deck(kind,arg){
  const pool=ALL.filter(eligible),now=Date.now();
  if(kind==="today"){
    const d=pool.filter(c=>S.box[c.id]&&S.box[c.id].due<=now).sort((a,b)=>S.box[a.id].due-S.box[b.id].due).slice(0,S.goal);
    const weak=t=>1+(1-(CH_OF_T[t]?chScore(CH_OF_T[t]):.5));
    const fresh=pool.filter(c=>!S.box[c.id]).map(c=>[c,weight(c.t)*weak(c.t)*Math.random()]).sort((a,b)=>b[1]-a[1]).map(x=>x[0]);
    const out=d.concat(fresh.slice(0,Math.max(5,S.goal-d.length)));
    return interleave(out.slice(0,Math.max(S.goal,d.length)));
  }
  if(kind==="due")return pool.filter(c=>S.box[c.id]&&S.box[c.id].due<=now).map(c=>c.id);
  if(kind==="sec"){const s=SEC[arg];return s?order(s.cards.map(id=>BY[id]).filter(eligible)):[]}
  if(kind==="ch"){const ch=CH.find(c=>c.n===arg);return ch?order(pool.filter(c=>SEC[secOf(c)]&&SEC[secOf(c)].ch===ch)).slice(0,25):[]}
  if(kind==="ids")return arg.filter(id=>BY[id]);
  if(kind==="kw"){const ks=arg.map(k=>k.toLowerCase());return shuffle(pool.filter(c=>ks.some(k=>(c.q+" "+(c.c||"")+" "+(c.x||"")+" "+(c.o||[]).join(" ")).toLowerCase().includes(k)))).slice(0,8).map(c=>c.id)}
  if(kind==="saved")return S.saved.filter(id=>BY[id]&&isQuiz(BY[id]));
  return [];
}
function order(cs){ // weakest first: due, new, then by slot
  const k=c=>{const r=S.box[c.id];if(!r)return 1;if(r.due<=Date.now())return 0;return 1+r.b};
  return shuffle(cs).sort((a,b)=>k(a)-k(b)).map(c=>c.id);
}
function interleave(cs){ // avoid two cards from the same topic in a row where possible
  const out=[];const left=cs.slice();
  while(left.length){const last=out.length&&BY[out[out.length-1]].t;let i=left.findIndex(c=>c.t!==last);if(i<0)i=0;out.push(left.splice(i,1)[0].id)}
  return out;
}

/* ---------- session ---------- */
let SESS=null;
function startSession(kind,arg,label){
  const ids=deck(kind,arg);
  if(!ids.length){toast(kind==="sec"?"No quiz cards for this section yet":"Nothing to review right now");return false}
  SESS={label,ids,i:0,ok:0,bad:0,missed:[],re:new Set(),st:{}};
  go("swipe");return true;
}

/* ---------- toast ---------- */
let undoFn=null,tt=0;
function toast(msg,undo){$("#tmsg").textContent=msg;undoFn=undo||null;$("#tundo").hidden=!undo;$("#toast").classList.add("on");clearTimeout(tt);tt=setTimeout(()=>$("#toast").classList.remove("on"),3400)}
$("#tundo").onclick=()=>{if(undoFn)undoFn();undoFn=null;$("#toast").classList.remove("on")};

/* ---------- card markup (shared by Swipe and the book's "Check yourself") ---------- */
const ICON={save:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>',less:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>'};
function qBody(c){
  let h=`<h2>${fmt(String(c.q).replace(/^Flashcard:\s*/i,""))}</h2>`;
  if(c.c)h+=`<pre tabindex="0"><code>${esc(c.c)}</code></pre>`;
  if(c.o)h+=`<div class="opts" role="group" aria-label="Answers">${c.o.map((o,i)=>`<button class="opt" type="button" data-i="${i}"><kbd>${i+1}</kbd><span>${fmt(o)}</span></button>`).join("")}</div>`;
  else h+=`<button class="btn reveal" type="button">Show answer</button>`;
  return h+`<div class="fbx" aria-live="polite"></div>`;
}
function bookLink(c){const s=SEC[secOf(c)];return s?`<button class="btn sm" type="button" data-open="${esc(s.id)}">Read §${esc(s.id)} ${esc(s.title)}</button>`:""}
// Wires answer interactions inside `root` for card c. onDone(ok) is called after grading.
function wire(root,c,onDone){
  let prev=null,ok=null;
  const fbx=root.querySelector(".fbx");
  root.querySelectorAll(".opt").forEach(b=>b.onclick=()=>{
    if(root.dataset.done)return;root.dataset.done=1;const i=+b.dataset.i;ok=i===c.a;
    root.querySelectorAll(".opt").forEach((x,j)=>{x.disabled=true;if(j===c.a)x.classList.add("right");else if(j===i)x.classList.add("wrong")});
    prev=grade(c.id,ok,false);
    fbx.innerHTML=`<div class="fb${ok?"":" no"}"><p class="v">${ok?"Correct.":"Not quite. The answer is "+fmt(c.o[c.a])+"."}</p>${c.x?`<p>${fmt(c.x)}</p>`:""}${ok?`<div class="conf" role="group" aria-label="How sure were you?"><button class="btn sm" type="button" data-g="0" aria-pressed="true">Knew it</button><button class="btn sm" type="button" data-g="1" aria-pressed="false">Lucky guess</button></div>`:""}<div class="row">${bookLink(c)}</div></div>`;
    fbx.querySelectorAll("[data-g]").forEach(g=>g.onclick=()=>{const guess=g.dataset.g==="1";fbx.querySelectorAll("[data-g]").forEach(x=>x.setAttribute("aria-pressed",x===g));prev=regrade(c.id,prev,true,guess);toast(guess?"Marked as a guess. It comes back tomorrow.":"Moved up a slot")});
    onDone&&onDone(ok);
  });
  const rv=root.querySelector(".reveal");
  if(rv)rv.onclick=()=>{rv.remove();
    fbx.innerHTML=`<div class="fb"><p class="v">${fmt(c.a)}</p>${c.x?`<p>${fmt(c.x)}</p>`:""}<div class="conf" role="group" aria-label="Did you get it?"><button class="btn sm" type="button" data-r="0">Missed it</button><button class="btn sm" type="button" data-r="1">Got it</button></div><div class="row">${bookLink(c)}</div></div>`;
    fbx.querySelectorAll("[data-r]").forEach(r=>r.onclick=()=>{if(root.dataset.done)return;root.dataset.done=1;ok=r.dataset.r==="1";r.setAttribute("aria-pressed","true");fbx.querySelectorAll("[data-r]").forEach(x=>x.disabled=true);grade(c.id,ok,false);onDone&&onDone(ok)});
    fbx.querySelector("[data-r]").focus();
  };
  return{answered:()=>!!root.dataset.done};
}

/* ---------- Today ---------- */
function streak(){let n=0,t=Date.now();if(!S.days[dkey(t)])t-=DAY;while(S.days[dkey(t)]){n++;t-=DAY}return n}
function renderToday(){
  S.goal=[10,20,30,50].includes(+S.goal)?+S.goal:20;
  const now=Date.now(),pool=ALL.filter(eligible);
  const slots=[1,2,3,4,5].map(b=>{const cs=pool.filter(c=>S.box[c.id]&&S.box[c.id].b===b);return{b,n:cs.length,d:cs.filter(c=>S.box[c.id].due<=now).length}});
  const nDue=slots.reduce((a,s)=>a+s.d,0),nNew=pool.filter(c=>!S.box[c.id]).length;
  const size=deck("today").length,max=Math.max(8,nNew,...slots.map(s=>s.n));
  const done=S.days[dkey()]||0,g=S.goal,frac=Math.min(1,done/g);
  const last=SEC[S.last]||SECS[0];
  const weak=SECS.filter(s=>s.kind!=="practice"&&s.cards.length).map(s=>[s,secScore(s),secTouched(s)]).sort((a,b)=>(b[2]-a[2])||(a[1]-b[1])).slice(0,3);
  const genSec=weak[0]&&weak[0][0];
  const stack=s=>{const sc=x=>x?Math.max(1,Math.round(Math.sqrt(x/max)*18)):0;const k=sc(s.n),kd=s.d?Math.min(k,Math.max(1,Math.round(k*s.d/s.n))):0;let h="";for(let i=0;i<k;i++)h+=`<i class="${i>=k-kd?"due":""}"></i>`;return h};
  $("#v-today").innerHTML=`<div class="wrap today">
  <section class="sheet hero" aria-labelledby="t-h">
    <h1 id="t-h">${nDue?`${plural(nDue,"card")} ${nDue===1?"is":"are"} due for review`:S.ans.n?"You're caught up. Time for new cards.":"Your review box is ready"}</h1>
    <p class="lead">Every card lives in a slot. Get it right and it moves up a slot and comes back later. Miss it and it drops back to slot 1, so you see it again soon.</p>
    <div class="box" role="img" aria-label="Review box: ${nNew} new cards; ${slots.map(s=>`slot ${s.b} holds ${s.n} cards, ${s.d} due`).join("; ")}.">
      <div class="slot new"><div class="stack">${stack({n:nNew,d:0})}</div><b>${nNew}</b><span>not started</span><div class="div">New</div></div>
      ${slots.map(s=>`<div class="slot"><div class="stack"><span class="${s.d?"due":""}" style="display:contents">${stack(s)}</span></div><b>${s.n}</b><span>${s.d?`${s.d} due`:"&nbsp;"}</span><div class="div">${s.b} · ${SLOT[s.b].l}</div></div>`).join("")}
    </div>
    <div class="start"><div><div class="big">${size}</div><p class="note">cards in today's session: ${Math.min(nDue,size)} due and ${Math.max(0,size-Math.min(nDue,size))} new, about ${Math.max(1,Math.round(size*.4))} min. ${nNew} new cards left in the deck.</p></div>
      <div class="row" style="justify-content:flex-end"><button class="btn hl" type="button" data-start="today">Start session</button>${nDue?`<button class="btn" type="button" data-start="due">Due only</button>`:""}</div></div>
  </section>
  <div class="side">
    <section class="sheet panel" aria-labelledby="g-h"><h2 id="g-h">Today's goal</h2>
      <div class="ring"><svg viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="34" fill="none" stroke="var(--line)" stroke-width="10"/><circle cx="42" cy="42" r="34" fill="none" stroke="${frac>=1?"var(--ok)":"var(--hi)"}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(frac*213.6).toFixed(1)} 214" transform="rotate(-90 42 42)"/><text x="42" y="48" text-anchor="middle" font-size="18" font-weight="700" fill="var(--ink)">${done}/${g}</text></svg>
      <div><p style="margin:0 0 6px"><b>${done>=g?"Goal reached.":`${g-done} more ${g-done===1?"answer":"answers"} today.`}</b> ${streak()?`You've studied ${plural(streak(),"day")} in a row.`:"Answer one card to start a streak."}</p>
      <label class="note" for="goal">Daily goal </label><select id="goal" class="btn sm">${[10,20,30,50].map(n=>`<option ${n===g?"selected":""}>${n}</option>`).join("")}</select></div></div>
    </section>
    <section class="sheet panel" aria-labelledby="c-h" data-t="${last.ch.t}"><h2 id="c-h">Keep reading</h2>
      <p style="margin:0"><span class="chip">Chapter ${last.ch.n}</span> <b>§${esc(last.id)} ${esc(last.title)}</b></p>
      <div class="row"><button class="btn pri" type="button" data-open="${esc(last.id)}">Open the book here</button>${last.cards.length?`<button class="btn" type="button" data-psec="${esc(last.id)}">Practise it</button>`:""}</div>
    </section>
    <section class="sheet panel" aria-labelledby="w-h"><h2 id="w-h">Focus on these</h2>
      <ul class="weak">${weak.map(([s,v,t])=>`<li data-t="${s.ch.t}"><span class="t"><span class="chip">${esc(TOPICS[s.ch.t])}</span> §${esc(s.id)} ${esc(s.title)}</span><button class="btn sm" type="button" data-psec="${esc(s.id)}">Practise</button><div class="meter" title="${t?pct(v)+" mastered":"Not started"}"><i style="width:${Math.round(v*100)}%"></i></div></li>`).join("")}</ul>
      ${genSec?`<div class="row"><button class="btn sm" type="button" data-gen="${esc(genSec.id)}">Ask Claude for 5 new cards on §${esc(genSec.id)}</button></div><p class="note" data-gmsg></p>`:""}
    </section>
  </div></div>`;
  $("#goal").onchange=e=>{S.goal=+e.target.value;persist();renderToday()};
}

/* ---------- Swipe ---------- */
let CUR=null;
function renderSwipe(){
  const v=$("#v-swipe");
  if(!SESS){if(!startSessionQuiet())return renderEmpty()}
  const n=SESS.ids.length,i=SESS.i;
  if(i>=n)return renderDone();
  const c=BY[SESS.ids[i]];const r=S.box[c.id];const s=SEC[secOf(c)];
  v.innerHTML=`<div class="swipe">
   <div class="deckcol">
    <div class="sess"><span>${esc(SESS.label)}</span><div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${i}" aria-label="Session progress"><i style="width:${i/n*100}%"></i></div><span style="font-variant-numeric:tabular-nums">${i+1} / ${n}</span><button type="button" id="endS">End</button></div>
    <div class="deck">${n-i>2?'<div class="ghost" style="--k:2"></div>':""}${n-i>1?'<div class="ghost" style="--k:1"></div>':""}
     <article class="card" data-t="${esc(c.t)}" aria-label="Card ${i+1} of ${n}">
      <span class="stamp st-r">Save</span><span class="stamp st-l">Fewer like this</span>
      <div class="head"><span class="chip">${esc(TOPICS[c.t]||c.t)}</span><span class="k">${c.o?"Quiz":"Flashcard"}${c.g?" · written by Claude":""}${s?` · §${esc(s.id)}`:""}</span><span class="box-n">${r?`Slot ${r.b} of 5`:"New card"}</span></div>
      ${qBody(c)}
      <div class="acts"><button class="btn" type="button" data-act="less" title="Show fewer cards like this (left arrow)">${ICON.less}<span>Fewer</span></button><button class="btn nx" type="button" data-act="next">Skip</button><button class="btn" type="button" data-act="save" title="Save for later (right arrow)">${ICON.save}<span>${S.saved.includes(c.id)?"Saved":"Save"}</span></button></div>
     </article>
    </div>
    <p class="hint">Swipe right to save, left for fewer like this. Keys: 1–4 answer, Enter next.</p>
   </div>
   <aside class="sheet bookcol" aria-label="From the book">${s?`<div class="tip" data-t="${s.ch.t}"><b><span class="chip">Chapter ${s.ch.n}</span> §${esc(s.id)} ${esc(s.title)}</b><button class="btn sm" type="button" data-open="${esc(s.id)}">Open in Book</button></div><div class="page prose">${secHTML(s,true)}</div>`:`<div class="tip"><b>No book section for this card</b></div>`}</aside>
  </div>`;
  const card=v.querySelector(".card");
  CUR={c,card,w:wire(card,c,ok=>{
    if(ok)SESS.ok++;else{SESS.bad++;SESS.missed.push(c.id);if(!SESS.re.has(c.id)){SESS.re.add(c.id);SESS.ids.splice(Math.min(SESS.ids.length,SESS.i+4),0,c.id)}}
    const nx=card.querySelector(".nx");nx.textContent="Next";nx.classList.add("pri");nx.focus({preventScroll:true});counts();
  })};
  $("#endS").onclick=()=>{SESS.ids=SESS.ids.slice(0,SESS.i);renderSwipe()};
}
function startSessionQuiet(){const ids=deck("today");if(!ids.length)return false;SESS={label:"Today's session",ids,i:0,ok:0,bad:0,missed:[],re:new Set()};return true}
function renderEmpty(){$("#v-swipe").innerHTML=`<div class="wrap" style="max-width:640px;padding-top:8px"><div class="sheet done"><h1>Nothing to swipe</h1><p>Every topic is switched off or skipped. Turn topics back on in Progress.</p><div class="row"><a class="btn pri" href="#progress">Open Progress</a></div></div></div>`}
function renderDone(){
  const n=SESS.ok+SESS.bad;const secs=[...new Set(SESS.missed.map(id=>secOf(BY[id])).filter(Boolean))].map(id=>SEC[id]).filter(Boolean);
  $("#v-swipe").innerHTML=`<div class="wrap" style="max-width:720px;padding-top:8px"><section class="sheet done" aria-labelledby="d-h">
   <h1 id="d-h">${n?"Session done":"Session ended"}</h1>
   ${n?`<div class="score">${SESS.ok}/${n}</div><p class="note">correct in ${esc(SESS.label.toLowerCase())}. Cards you missed are back in slot 1 and will return soon.</p>`:`<p class="note">You didn't answer any cards this time.</p>`}
   ${secs.length?`<h2 style="font-size:22px">Reread before next time</h2><ul class="weak">${secs.map(s=>`<li data-t="${s.ch.t}"><span class="t">§${esc(s.id)} ${esc(s.title)}</span><button class="btn sm" type="button" data-open="${esc(s.id)}">Read</button></li>`).join("")}</ul>`:""}
   <div class="row">${SESS.missed.length?`<button class="btn hl" type="button" id="redo">Retry the ${plural(new Set(SESS.missed).size,"card")} I missed</button>`:""}<button class="btn pri" type="button" data-start="today">Start another session</button><a class="btn" href="#today">Back to Today</a></div>
  </section></div>`;
  const rd=$("#redo");if(rd)rd.onclick=()=>startSession("ids",[...new Set(SESS.missed)],"Missed cards");
  CUR=null;
}
function advance(dir){
  if(!SESS||!CUR)return;const card=CUR.card;
  const step=()=>{SESS.i++;renderSwipe();counts()};
  if(RM||!dir){step();return}
  card.style.transition="transform .24s ease-in, opacity .24s";card.style.transform=`translateX(${dir*110}%) rotate(${dir*10}deg)`;card.style.opacity="0";
  setTimeout(step,230);
}
function act(kind){
  if(!CUR)return;const c=CUR.c,prevW=weight(c.t);
  if(kind==="next"){advance(-0);return}
  if(kind==="save"){
    const had=S.saved.includes(c.id);if(!had){S.saved=[c.id,...S.saved];S.w[c.t]=Math.min(3,prevW*1.1)}
    persist();counts();toast(had?"Already saved":"Saved. Find it in Progress.",had?null:()=>{S.saved=S.saved.filter(x=>x!==c.id);S.w[c.t]=prevW;persist();counts()});advance(1);
  }else if(kind==="less"){
    S.gone.push(c.id);S.w[c.t]=Math.max(.15,prevW*.75);persist();
    toast(`Fewer ${TOPICS[c.t]||""} cards from now on`,()=>{S.gone=S.gone.filter(x=>x!==c.id);S.w[c.t]=prevW;persist()});advance(-1);
  }
}
// drag to swipe
let D=null,dragged=false;
$("#main").addEventListener("pointerdown",e=>{const card=e.target.closest("#v-swipe .card");if(!card||e.button>0||e.target.closest("pre,a,button,select"))return;D={x:e.clientX,y:e.clientY,card,mode:null,pid:e.pointerId,dx:0};dragged=false});
addEventListener("pointermove",e=>{
  if(!D||e.pointerId!==D.pid)return;const dx=e.clientX-D.x,dy=e.clientY-D.y;
  if(!D.mode){if(Math.abs(dx)>10&&Math.abs(dx)>Math.abs(dy)*1.3){D.mode="h";try{D.card.setPointerCapture(D.pid)}catch(_){}}else if(Math.abs(dy)>10){D=null;return}else return}
  D.dx=dx;dragged=true;D.card.style.transform=`translateX(${dx}px) rotate(${dx/30}deg)`;D.card.style.setProperty("--p",Math.max(-1,Math.min(1,dx/110)));
});
function up(e){
  if(!D||e.pointerId!==D.pid)return;const{card,mode,dx}=D;D=null;if(mode!=="h")return;setTimeout(()=>{dragged=false},0);
  if(Math.abs(dx)>100){act(dx>0?"save":"less");return}
  card.style.transition="transform .2s";card.style.transform="";card.style.setProperty("--p",0);setTimeout(()=>{card.style.transition=""},220);
}
addEventListener("pointerup",up);addEventListener("pointercancel",up);

/* ---------- Book ---------- */
let bookCh=null,query="";
function secHTML(s,compact){
  let h="";
  if(s.kind==="practice"){
    h+=s.items.map((it,i)=>{const k=s.id+"#"+i,st=S.prac[k];return `<div class="pq" data-pq="${esc(k)}"><div><b>P${esc(s.id)}.${i+1}</b> ${it.q}</div>${compact?"":`<div class="row"><button class="btn sm" type="button" data-show>${st===undefined?"Show answer":"Show answer again"}</button>${st===1?'<span class="mark">✓ Got it</span>':st===0?'<span class="mark" style="color:var(--bad)">Missed last time</span>':""}</div>`}<div class="a" ${compact?"":"hidden"}>${it.a}<div class="row" style="margin-top:8px">${compact?"":`<button class="btn sm" type="button" data-pr="0">Missed it</button><button class="btn sm" type="button" data-pr="1">Got it</button>`}</div></div></div>`}).join("");
    return h+s.html;
  }
  return s.kind==="example"?`<div class="ex-box">${s.html}</div>`:s.html;
}
function pickCheck(s){const ids=s.cards.filter(id=>eligible(BY[id]));if(!ids.length)return null;return order(ids.map(id=>BY[id]))[0]}
function renderBook(){
  if(!bookCh)bookCh=(SEC[S.last]||SECS[0]).ch.n;
  const extras=bookCh==="x";
  $("#v-book").innerHTML=`<div class="book">
   <nav class="sheet rail" aria-label="Chapters">
    <label class="vh" for="q">Search the book and cards</label><input id="q" class="search" type="search" placeholder="Search the book and cards" value="${esc(query)}" autocomplete="off">
    <div id="res"></div>
    <ul class="chs" id="chs">${CH.map(c=>`<li data-t="${c.t}"><button type="button" data-ch="${c.n}" aria-current="${bookCh===c.n}"><span class="sw"></span><span>${c.n}. ${esc(c.title)}</span><span class="pc">${pct(chScore(c))}</span></button></li>`).join("")}<li data-t="x"><button type="button" data-ch="x" aria-current="${extras}"><span class="sw"></span><span>News, explainers and books</span><span class="pc"></span></button></li></ul>
   </nav>
   <article class="sheet reader" id="reader">${extras?extrasHTML():chapterHTML(CH.find(c=>c.n===bookCh))}</article>
  </div>`;
  const q=$("#q");q.oninput=()=>{query=q.value;renderResults()};renderResults();
  if(!extras)wireReader();
}
function chapterHTML(ch){
  const n=ch.secs.reduce((a,s)=>a+s.cards.filter(id=>eligible(BY[id])).length,0);
  return `<header data-t="${ch.t}"><span class="chip">Chapter ${ch.n} · ${esc(TOPICS[ch.t])}</span><h1>${esc(ch.title)}</h1>
   <div class="row"><div class="meter" style="flex:1;min-width:120px" title="${pct(chScore(ch))} mastered"><i style="width:${pct(chScore(ch))}"></i></div><span class="note">${pct(chScore(ch))} mastered</span>${n?`<button class="btn hl sm" type="button" data-pch="${ch.n}">Practise this chapter</button>`:""}</div></header>
   <div class="prose">${ch.lead}</div>
   ${ch.secs.map(s=>{const[l,lt]=level(s);const nc=s.cards.filter(id=>eligible(BY[id])).length;const ck=s.kind!=="practice"&&pickCheck(s);
    return `<section class="sec" id="sec-${s.id.replace(".","-")}" data-sec="${esc(s.id)}" aria-labelledby="h-${s.id.replace(".","-")}">
     <h2 id="h-${s.id.replace(".","-")}"><span class="no">${esc(s.id)}</span>${esc(s.title)}</h2>
     <div class="sbar"><span class="mast m${l}">${lt}</span>${nc?`<button class="btn sm" type="button" data-psec="${esc(s.id)}">Practise ${plural(nc,"card")}</button>`:""}${S.read[s.id]?'<span class="mark">✓ Read</span>':""}${s.kind!=="practice"&&nc<3?`<button class="btn sm" type="button" data-gen="${esc(s.id)}">Ask Claude for cards</button>`:""}</div>
     <p class="note" data-gmsg></p>
     <div class="prose">${secHTML(s)}</div>
     ${ck?`<div class="check" data-check="${esc(ck)}" data-t="${ch.t}"><h3>Check yourself</h3><div class="ckb"></div></div>`:""}
     <i class="end" data-end="${esc(s.id)}"></i>
    </section>`}).join("")}`;
}
function extrasHTML(){
  const reads=ALL.filter(isRead);
  const card=c=>`<div class="xcard" data-t="${esc(c.t)}"><span class="chip">${esc(TOPICS[c.t]||c.t)}</span> <span class="note" style="display:inline">${esc(c.sub||(c.kind==="info"?"Note":""))}${c.d?" · "+esc(c.d):""}</span><h3>${fmt(String(c.q).replace(/^Flashcard:\s*/i,""))}</h3><div class="prose" style="font-size:16px">${paras(c.a)}${c.c?`<pre tabindex="0"><code>${esc(c.c)}</code></pre>`:""}${c.x?`<p><b>Why it matters:</b> ${fmt(c.x)}</p>`:""}</div><div class="row">${okUrl(c.u)?`<a class="btn sm" href="${esc(c.u)}" target="_blank" rel="noopener">${esc(c.l||"Open source")}</a>`:""}${c.k&&c.k.length?`<button class="btn sm" type="button" data-kw="${esc(c.id)}">Quiz me on this</button>`:""}${secOf(c)?`<button class="btn sm" type="button" data-open="${esc(secOf(c))}">Related: §${esc(secOf(c))}</button>`:""}</div></div>`;
  const groups=[["News","News for data and AI jobs",c=>c.t==="news"],["Explainers","Explainers for terms in Toronto analyst postings",c=>c.t!=="news"&&c.kind==="read"],["Career and events","Career notes and events",c=>c.kind==="info"]];
  return `<header data-t="x"><span class="chip">Extras</span><h1>News, explainers and books</h1></header>
   <div class="prose" style="margin-top:16px">${BOOK.intro||""}</div>
   ${groups.map(([id,t,f])=>{const cs=reads.filter(f);return cs.length?`<section class="sec" aria-label="${esc(t)}"><h2>${esc(t)}</h2><div style="margin-top:12px">${cs.map(card).join("")}</div></section>`:""}).join("")}
   <section class="sec"><h2>Recommended books</h2><div class="prose" style="margin-top:12px">${BOOK.books||""}</div></section>`;
}
let io=null;
function wireReader(){
  const R=$("#reader");
  R.querySelectorAll("[data-check]").forEach(box=>mountCheck(box,box.dataset.check));
  if(io)io.disconnect();
  io=new IntersectionObserver(es=>{for(const e of es)if(e.isIntersecting){const id=e.target.dataset.end;if(!S.read[id]){S.read[id]=Date.now();S.last=id;persist();const sb=R.querySelector(`[data-sec="${CSS.escape(id)}"] .sbar`);if(sb&&!sb.querySelector(".mark"))sb.insertAdjacentHTML("beforeend",'<span class="mark">✓ Read</span>')}}},{root:$("#v-book"),threshold:1});
  R.querySelectorAll("[data-end]").forEach(el=>io.observe(el));
}
function mountCheck(box,id){
  const c=BY[id];if(!c)return;const b=box.querySelector(".ckb");b.innerHTML=qBody(c);delete b.dataset.done;
  wire(b,c,()=>{const s=SEC[secOf(c)];const next=s&&s.cards.filter(x=>x!==id&&eligible(BY[x]));b.querySelector(".fbx").insertAdjacentHTML("beforeend",next&&next.length?`<div class="row" style="margin-top:10px"><button class="btn sm" type="button" data-another>Another question</button></div>`:"");const a=b.querySelector("[data-another]");if(a)a.onclick=()=>mountCheck(box,order(next.map(x=>BY[x]))[0]);counts()});
  b.querySelectorAll(".fbx [data-open]").forEach(x=>x.remove());
}
function renderResults(){
  const el=$("#res"),q=query.trim().toLowerCase();if(!el)return;
  if(q.length<2){el.innerHTML="";$("#chs").hidden=false;return}
  const ws=q.split(/\s+/);const hit=t=>ws.every(w=>t.includes(w));
  const ss=SECS.filter(s=>hit(s.lc)).slice(0,10);
  const cs=ALL.filter(c=>isQuiz(c)&&hit((c.q+" "+(c.x||"")+" "+(c.c||"")).toLowerCase())).slice(0,8);
  $("#chs").hidden=true;
  el.innerHTML=`<p class="note">${ss.length+cs.length?`${plural(ss.length,"section")}, ${plural(cs.length,"card")}`:"No matches. Try a shorter word."}</p><ul class="results">${ss.map(s=>`<li><button type="button" data-open="${esc(s.id)}"><b>§${esc(s.id)} ${esc(s.title)}</b><small>${esc(s.ch.title)}</small></button></li>`).join("")}${cs.map(c=>`<li><button type="button" data-card="${esc(c.id)}"><b>${fmt(String(c.q).replace(/^Flashcard:\s*/i,""))}</b><small>${esc(TOPICS[c.t])} card${secOf(c)?` · §${esc(secOf(c))}`:""}</small></button></li>`).join("")}</ul>`;
}
function openSec(id){
  const s=SEC[id];if(!s)return;
  if(window.matchMedia("(min-width:980px)").matches||view==="book"||view!=="swipe"){
    bookCh=s.ch.n;S.last=id;persist();
    if(view!=="book"){location.hash="sec-"+id.replace(".","-");return}
    renderBook();const el=document.getElementById("sec-"+id.replace(".","-"));if(el)el.scrollIntoView({block:"start",behavior:RM?"auto":"smooth"});return;
  }
  // on phones in Swipe, open the section in a sheet so the session isn't lost
  $("#sheet-t").textContent=`§${s.id} ${s.title}`;$("#sheet-b").innerHTML=secHTML(s,true);
  const d=$("#sheet");try{d.showModal()}catch(e){d.setAttribute("open","")}
}
$("#sheet-x").onclick=()=>$("#sheet").close();
$("#sheet").addEventListener("click",e=>{if(e.target===e.currentTarget)e.currentTarget.close()});

/* ---------- Progress ---------- */
let armed=false;
function renderProgress(){
  const pool=ALL.filter(isQuiz);const mastered=pool.filter(c=>S.box[c.id]&&S.box[c.id].b>=4).length;
  const started=pool.filter(c=>S.box[c.id]).length;const nr=SECS.filter(s=>s.kind!=="practice"&&S.read[s.id]).length,nt=SECS.filter(s=>s.kind!=="practice").length;
  const weeks=16,end=new Date();end.setHours(12,0,0,0);const start=new Date(end.getTime()-((weeks-1)*7+end.getDay())*DAY);
  let cells="";for(let i=0;i<weeks*7;i++){const t=start.getTime()+i*DAY;if(t>end.getTime()+DAY/2){cells+='<i style="visibility:hidden"></i>';continue}const n=S.days[dkey(t)]||0;const l=n===0?0:n>=S.goal?4:n>=S.goal*.6?3:n>=S.goal*.3?2:1;cells+=`<i data-l="${l}" title="${dkey(t)}: ${plural(n,"answer")}"></i>`}
  const saved=S.saved.map(id=>BY[id]).filter(Boolean);
  $("#v-progress").innerHTML=`<div class="prog">
   <section class="sheet panel" aria-labelledby="p-h"><h1 id="p-h" style="font-size:clamp(30px,4vw,42px)">${S.ans.n?`${pct(S.ans.ok/S.ans.n)} correct across ${plural(S.ans.n,"answer")}`:"Your progress starts with one card"}</h1>
    <div class="stats"><div class="stat"><b>${streak()}</b><span>day streak</span></div><div class="stat"><b>${started}</b><span>of ${pool.length} cards started</span></div><div class="stat"><b>${mastered}</b><span>cards in slot 4 or 5</span></div><div class="stat"><b>${nr}/${nt}</b><span>sections read</span></div></div>
    <h2>Last 16 weeks</h2><div class="heat" style="--w:${weeks}" role="img" aria-label="Answers per day over the last 16 weeks">${cells}</div><p class="note">Yellow squares are days you hit your goal of ${S.goal}.</p>
    <h2>Chapters</h2><p class="note">Each square is a section: grey not started, yellow learning, green getting there, dark green mastered. Tap one to open it.</p>
    ${CH.map(ch=>`<div class="crow" data-t="${ch.t}"><span><span class="chip">${ch.n}</span> <b>${esc(ch.title)}</b></span><span class="note">${pct(chScore(ch))}</span><div class="dots">${ch.secs.map(s=>`<button type="button" data-open="${esc(s.id)}" data-m="${level(s)[0]}" aria-label="§${esc(s.id)} ${esc(s.title)}: ${level(s)[1]}" title="§${esc(s.id)} ${esc(s.title)}"></button>`).join("")}</div></div>`).join("")}
   </section>
   <div class="side">
    <section class="sheet panel" aria-labelledby="s-h"><h2 id="s-h">Saved cards</h2>
     ${saved.length?`<button class="btn sm" type="button" data-start="saved" style="justify-self:start">Practise saved cards</button>`+saved.map(c=>`<div class="sitem" data-t="${esc(c.t)}"><div class="row"><span class="chip">${esc(TOPICS[c.t]||c.t)}</span>${secOf(c)?`<span class="note">§${esc(secOf(c))}</span>`:""}</div><h3>${fmt(String(c.q).replace(/^Flashcard:\s*/i,""))}</h3>${c.c?`<pre tabindex="0"><code>${esc(c.c)}</code></pre>`:""}<p style="margin:0"><b>${fmt(c.o?c.o[c.a]:c.a)}</b></p>${c.x?`<p class="note">${fmt(c.x)}</p>`:""}<div class="row">${secOf(c)?`<button class="btn sm" type="button" data-open="${esc(secOf(c))}">Read §${esc(secOf(c))}</button>`:""}<button class="btn sm" type="button" data-rm="${esc(c.id)}">Remove</button></div></div>`).join(""):`<p class="note">Nothing saved yet. Swipe a card right to keep it here.</p>`}
    </section>
    <section class="sheet panel" aria-labelledby="m-h"><h2 id="m-h">What your sessions mix</h2><p class="note">Saving a card grows its topic; "Fewer" shrinks it. Switch a topic off to leave it out.</p>
     ${QTOPICS.map(t=>`<div class="trow" data-t="${t}"><span><span class="chip">${esc(TOPICS[t])}</span></span><button class="toggle" type="button" data-sw="${t}" aria-pressed="${!S.off[t]}" aria-label="Include ${esc(TOPICS[t])}"></button><div class="meter"><i style="width:${Math.round(Math.min(3,weight(t))/3*100)}%;background:var(--tab)"></i></div></div>`).join("")}
    </section>
    <section class="sheet panel" aria-labelledby="r-h"><h2 id="r-h">Start over</h2>
     <div class="row"><button class="btn sm" type="button" id="unskip">Bring back ${plural(S.gone.length,"skipped card")}</button><button class="btn sm" type="button" id="reset">${armed?"Tap again to erase all progress":"Reset all progress"}</button></div>
     <p class="note">Progress is kept on this device and syncs to your Claude account when you're signed in. ${S.gen.length?`${plural(S.gen.length,"card")} written by Claude are kept after a reset.`:""}</p>
    </section>
   </div></div>`;
}
$("#v-progress").addEventListener("click",e=>{
  const sw=e.target.closest("[data-sw]");if(sw){const t=sw.dataset.sw;S.off[t]=!S.off[t];persist();renderProgress();return}
  const rm=e.target.closest("[data-rm]");if(rm){const id=rm.dataset.rm;S.saved=S.saved.filter(x=>x!==id);persist();counts();renderProgress();toast("Removed from saved",()=>{S.saved=[id,...S.saved];persist();counts();renderProgress()});return}
  if(e.target.closest("#unskip")){const n=S.gone.length;S.gone=[];persist();renderProgress();toast(`${plural(n,"card")} back in your sessions`);return}
  if(e.target.closest("#reset")){if(!armed){armed=true;renderProgress();setTimeout(()=>{armed=false;if(view==="progress")renderProgress()},4000);return}
    armed=false;const gen=S.gen;S=fresh();S.gen=gen;SESS=null;persist();index();counts();renderProgress();toast("Progress reset")}
});

/* ---------- Claude-written cards for a section ---------- */
let busy=false;
async function genCards(sid,msgEl,btn){
  const s=SEC[sid];if(!s||busy)return;const say=t=>{if(msgEl)msgEl.textContent=t};
  busy=true;if(btn){btn.disabled=true;btn.dataset.old=btn.textContent;btn.textContent="Writing cards…"}say("");
  try{
    const sample=window.claude&&claude.use?await claude.use("sample"):null;
    if(!sample){say("New cards need the Claude app. Open this page on claude.ai.");return}
    const have=s.cards.map(id=>BY[id]&&BY[id].q).filter(Boolean);
    const out=await sample.json(`You write study cards for a swipe-to-learn app. The learner is a University of Toronto BSc and math tutor aiming for entry-level data analyst and AI analyst roles in Toronto banking and health tech.
Write 5 multiple-choice cards that test understanding of this textbook section, from recall up to interview level. Be technically accurate and base every card on the section.
Section §${s.id} "${s.title}" (chapter: ${s.ch.title}):
${s.text.slice(0,3500)}
Do not repeat these existing questions: ${JSON.stringify(have)}
Return ONLY a JSON array. Each item: {"q": question, max 140 chars, "c": optional short code snippet or omit, "o": exactly 4 short options, "a": 0-based index of the correct option, "x": 1-2 sentence explanation}.`,{modelTier:"default",cache:false});
    const arr=Array.isArray(out)?out:(out&&Array.isArray(out.cards)?out.cards:[]);const now=Date.now();
    const good=arr.filter(c=>c&&typeof c.q==="string"&&Array.isArray(c.o)&&c.o.length>=2&&c.o.length<=5&&c.o.every(o=>typeof o==="string")&&Number.isInteger(c.a)&&c.a>=0&&c.a<c.o.length).slice(0,5)
      .map((c,i)=>({id:"g"+now+"_"+i,g:1,t:s.ch.t,sec:s.id,q:c.q.slice(0,300),c:typeof c.c==="string"&&c.c.trim()?c.c.slice(0,600):undefined,o:c.o.map(o=>o.slice(0,160)),a:c.a,x:typeof c.x==="string"?c.x.slice(0,500):""}));
    if(!good.length){say("Claude didn't return usable cards. Try again in a moment.");return}
    S.gen=S.gen.concat(good).slice(-300);index();persist();
    say(`Added ${plural(good.length,"card")} to §${s.id}.`);toast(`${plural(good.length,"new card")} for §${s.id}`);
    startSession("ids",good.map(c=>c.id),`New cards: §${s.id}`);
  }catch(e){say(e&&e.code==="rate_limited"?"Too many requests. Try again in a minute.":e&&e.code==="not_granted"?"New cards aren't available in this view.":"Couldn't write cards just now. Try again later.")}
  finally{busy=false;if(btn&&btn.isConnected){btn.disabled=false;btn.textContent=btn.dataset.old}}
}

/* ---------- global clicks ---------- */
document.addEventListener("click",e=>{
  if(dragged){e.preventDefault();e.stopPropagation();return}
  const t=e.target;
  const st=t.closest("[data-start]");if(st){const k=st.dataset.start;startSession(k,null,k==="due"?"Due cards":k==="saved"?"Saved cards":"Today's session");return}
  const ps=t.closest("[data-psec]");if(ps){const s=SEC[ps.dataset.psec];startSession("sec",s.id,`§${s.id} ${s.title}`);return}
  const pc=t.closest("[data-pch]");if(pc){const ch=CH.find(c=>c.n===+pc.dataset.pch);startSession("ch",ch.n,`Chapter ${ch.n}: ${ch.title}`);return}
  const op=t.closest("[data-open]");if(op){e.preventDefault();if($("#sheet").open)$("#sheet").close();openSec(op.dataset.open);return}
  const cd=t.closest("[data-card]");if(cd){const c=BY[cd.dataset.card];if(c&&secOf(c))openSec(secOf(c));return}
  const ch=t.closest("[data-ch]");if(ch){bookCh=ch.dataset.ch==="x"?"x":+ch.dataset.ch;query="";renderBook();$("#v-book").scrollTop=0;return}
  const kw=t.closest("[data-kw]");if(kw){const c=BY[kw.dataset.kw];startSession("kw",c.k,`Quiz: ${c.q.length>36?c.q.slice(0,34)+"…":c.q}`);return}
  const gn=t.closest("[data-gen]");if(gn){const box=gn.closest(".sec,.panel");genCards(gn.dataset.gen,box&&box.querySelector("[data-gmsg]"),gn);return}
  const a=t.closest("#v-swipe [data-act]");if(a){act(a.dataset.act);return}
  const sh=t.closest("[data-show]");if(sh){const pq=sh.closest("[data-pq]");pq.querySelector(".a").hidden=false;sh.hidden=true;return}
  const pr=t.closest("[data-pr]");if(pr){const pq=pr.closest("[data-pq]");const k=pq.dataset.pq;S.prac[k]=+pr.dataset.pr;const d=dkey();S.days[d]=(S.days[d]||0)+1;persist();pq.querySelectorAll("[data-pr]").forEach(x=>{x.disabled=true;x.setAttribute("aria-pressed",x===pr)});toast(pr.dataset.pr==="1"?"Nice. Marked as got it.":"Marked. Reread the section above.");return}
  const cp=t.closest(".copy");if(cp){const code=cp.parentElement.querySelector("code").textContent;navigator.clipboard&&navigator.clipboard.writeText(code).then(()=>{cp.textContent="Copied"},()=>{cp.textContent="Select and copy"});setTimeout(()=>{if(cp.isConnected)cp.textContent="Copy"},1800);return}
},true);

/* ---------- keys ---------- */
addEventListener("keydown",e=>{
  if(e.target.closest&&e.target.closest("input,select,textarea")||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==="/"&&view==="book"){e.preventDefault();const q=$("#q");if(q)q.focus();return}
  if(view!=="swipe"||!CUR||$("#sheet").open)return;
  const card=CUR.card;
  if(/^[1-5]$/.test(e.key)){const b=card.querySelectorAll(".opt")[+e.key-1];if(b&&!b.disabled){e.preventDefault();b.click()}return}
  if(e.key==="Enter"||e.key===" "){if(e.target.closest&&e.target.closest("button")&&e.target!==card.querySelector(".nx"))return;e.preventDefault();const rv=card.querySelector(".reveal");if(rv){rv.click();return}act("next");return}
  if(e.key==="ArrowRight"){e.preventDefault();act("save")}else if(e.key==="ArrowLeft"){e.preventDefault();act("less")}
});

/* ---------- routing ---------- */
let view="today";
function counts(){
  const n=ALL.filter(c=>eligible(c)&&due(c)).length;const el=$("#ndue");el.hidden=!n;el.textContent=n;
  const s=streak();$("#streak").innerHTML=s?`<b>${s}</b> day${s===1?"":"s"}`:"";
}
function go(v){if(location.hash!=="#"+v)location.hash=v;else route()}
function route(){
  let h=location.hash.slice(1)||"today";let sec=null;
  const m=h.match(/^sec-(\d+)-(\d+)$/);if(m){sec=m[1]+"."+m[2];h="book";if(SEC[sec]){bookCh=SEC[sec].ch.n;S.last=sec}}
  if(!["today","swipe","book","progress"].includes(h))h="today";
  view=h;for(const k of ["today","swipe","book","progress"]){$("#v-"+k).hidden=k!==h;const tb=document.querySelector(`.tab[data-v="${k}"]`);if(k===h)tb.setAttribute("aria-current","page");else tb.removeAttribute("aria-current")}
  render();
  if(sec){const el=document.getElementById("sec-"+sec.replace(".","-"));if(el)el.scrollIntoView({block:"start"})}
}
function render(){counts();if(view==="today")renderToday();else if(view==="swipe")renderSwipe();else if(view==="book")renderBook();else renderProgress()}
addEventListener("hashchange",route);
route();
if(window.claude&&claude.use)remote();
}
