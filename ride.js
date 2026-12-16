/* PDX Bike Planner — Ride mode: turns the planner into a GPS bike computer.
   Loaded after the planner's main script and uses its functions and state
   (buildTrack, brouter, osrm, pointAt, locator, project, draw, ctxFor, view, prefs, doc, ...).
   Weather: Open-Meteo forecast + air quality (no key), US National Weather Service alerts. */
'use strict';
(()=>{
const D2R=Math.PI/180,clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),now=()=>Date.now();
const R=window.RIDE={on:false,rotDeg:0,rotRad:0,follow:true,page:'map',simX:1};
const wrap=$('#mapwrap');

/* ---------- geometry ---------- */
const bearing=(a,b)=>{const f1=a.lat*D2R,f2=b.lat*D2R,dl=(b.lon-a.lon)*D2R,y=Math.sin(dl)*Math.cos(f2),x=Math.cos(f1)*Math.sin(f2)-Math.sin(f1)*Math.cos(f2)*Math.cos(dl);return(Math.atan2(y,x)/D2R+360)%360};
const angDiff=(a,b)=>((b-a)%360+540)%360-180;
const dm=(a,b)=>dist([a.lon,a.lat],[b.lon,b.lat]);
const dest=(p,brg,m)=>{const d=m/6371008.8,f1=p.lat*D2R,l1=p.lon*D2R,t=brg*D2R,f2=Math.asin(Math.sin(f1)*Math.cos(d)+Math.cos(f1)*Math.sin(d)*Math.cos(t)),l2=l1+Math.atan2(Math.sin(t)*Math.sin(d)*Math.cos(f1),Math.cos(d)-Math.sin(f1)*Math.sin(f2));return{lat:f2/D2R,lon:((l2/D2R+540)%360)-180}};
const compass=d=>['N','NE','E','SE','S','SW','W','NW'][Math.round(((d%360)+360)%360/45)%8];

/* ---------- settings ---------- */
const RP0={units:'imperial',orient:'heading',theme:'auto',zoom:16,wake:true,autoPause:true,autoLap:0,voice:true,beep:true,vibrate:true,factsAloud:true,stopAlerts:true,climbAlerts:true,offCourse:50,autoReroute:true,drink:20,eat:45,
  headwind:6.7,gust:13.4,rain:60,nws:true,aqi:true,weight:75,bike:9,hrMax:185,ftp:200,wheel:2105,sim:false,
  pages:{map:['speed','distance','movingTime','destDist'],data:['speed','avgSpeed','distance','movingTime','ascent','grade','hr','power']}};
let rp={...RP0,...(store.get('pdx.ride')||{})};rp.pages={...RP0.pages,...(rp.pages||{})};
const saveRp=()=>store.set('pdx.ride',rp);

/* ---------- units & formatting ---------- */
const imp=()=>rp.units!=='metric';
const spdC=ms=>imp()?ms*2.236936:ms*3.6,spdU=()=>imp()?'mph':'km/h',spdIn=v=>imp()?v/2.236936:v/3.6;
const eleC=m=>imp()?m*3.28084:m,eleU=()=>imp()?'ft':'m';
const tmpC=c=>imp()?c*9/5+32:c,tmpU=()=>imp()?'°F':'°C';
const ok=v=>v!=null&&Number.isFinite(v);
const n0=v=>ok(v)?Math.round(v).toLocaleString():'--',n1=v=>ok(v)?v.toFixed(1):'--';
function fd(m,short){
  if(!ok(m))return['--',imp()?'mi':'km'];m=Math.max(0,m);
  if(imp()){if(short&&m<160)return[String(Math.round(m*3.28084/10)*10),'ft'];const v=m/1609.344;return[v<10?v.toFixed(2):v<100?v.toFixed(1):v.toFixed(0),'mi']}
  if(short&&m<1000)return[String(Math.round(m/10)*10),'m'];const v=m/1000;return[v<10?v.toFixed(2):v<100?v.toFixed(1):v.toFixed(0),'km'];
}
const fds=(m,short)=>fd(m,short).join(' ');
function hms(s){if(!ok(s))return'--';s=Math.max(0,Math.round(s));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return h?`${h}:${String(m).padStart(2,'0')}:${String(x).padStart(2,'0')}`:`${m}:${String(x).padStart(2,'0')}`}
const dur=s=>{s=Math.max(0,Math.round(s/60));return s<60?`${s} min`:`${Math.floor(s/60)} h ${String(s%60).padStart(2,'0')} min`};
const clock=t=>new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
function spoken(m){
  if(imp()){const ft=m*3.28084;if(ft<500)return`${Math.max(50,Math.round(ft/50)*50)} feet`;const mi=m/1609.344;if(Math.abs(mi-.25)<.04)return'a quarter mile';if(Math.abs(mi-.5)<.05)return'half a mile';return`${mi<1?mi.toFixed(1):mi.toFixed(mi<10?1:0)} miles`}
  if(m<1000)return`${Math.max(20,Math.round(m/10)*10)} meters`;return`${(m/1000).toFixed(1)} kilometers`;
}

/* ---------- storage (IndexedDB for rides; localStorage is too small for long rides) ---------- */
const idb=(()=>{let p;
  const open=()=>p||(p=new Promise((res,rej)=>{if(!window.indexedDB)return rej(new Error('No storage'));const r=indexedDB.open('pdx-ride',1);r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('rides',{keyPath:'id'});d.createObjectStore('kv')};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}));
  const run=async(st,mode,fn)=>{const d=await open();return new Promise((res,rej)=>{const t=d.transaction(st,mode),q=fn(t.objectStore(st));t.oncomplete=()=>res(q.result);t.onerror=t.onabort=()=>rej(t.error)})};
  return{put:(st,v,k)=>run(st,'readwrite',s=>k===undefined?s.put(v):s.put(v,k)),get:(st,k)=>run(st,'readonly',s=>s.get(k)),del:(st,k)=>run(st,'readwrite',s=>s.delete(k)),all:st=>run(st,'readonly',s=>s.getAll())};
})();

/* ---------- live state ---------- */
const newState=()=>({status:'idle',auto:false,startT:0,moving:0,dist:0,asc:0,desc:0,maxSpd:0,pts:[],laps:[],lap:null,kj:0,kjEst:false,
  hrSum:0,hrN:0,hrMax:0,cadSum:0,cadN:0,pSum:0,pN:0,np:{buf:[],n:0,s4:0},slowSince:0,lastDrink:0,lastEat:0,lastTick:0,savedAt:0,name:''});
let S=newState();
const L={fix:null,good:null,anchor:null,speed:0,course:null,compass:null,ele:null,eleSrc:null,eleRef:null,grade:null,odo:0,gh:[],gpsAt:0,gpsErr:null};
const N={main:null,detour:null,onCourse:false,off:false,offCount:0,offAt:0,offM:null,rerouting:false,lastReroute:0,said:new Set(),arrived:false,dOff:false};
const fresh=(at,ms=5000)=>now()-at<ms;

/* ---------- Bluetooth sensors (Chrome on Android / desktop) ---------- */
const SN={
  hr:{name:'Heart rate',svc:'heart_rate',ch:'heart_rate_measurement',st:'off',v:null,at:0},
  csc:{name:'Speed / cadence',svc:'cycling_speed_and_cadence',ch:'csc_measurement',st:'off',cad:null,cadAt:0,spd:null,spdAt:0,pw:null,pc:null,wChange:0,cChange:0},
  pwr:{name:'Power meter',svc:'cycling_power',ch:'cycling_power_measurement',st:'off',v:null,at:0,cad:null,cadAt:0,pc:null,cChange:0,buf:[]}
};
const hrNow=()=>fresh(SN.hr.at)?SN.hr.v:null;
const cadNow=()=>fresh(SN.csc.cadAt,4000)&&SN.csc.cad!=null?SN.csc.cad:fresh(SN.pwr.cadAt,4000)?SN.pwr.cad:null;
const pwrNow=()=>fresh(SN.pwr.at,4000)?SN.pwr.v:null;
const p3=()=>{const b=SN.pwr.buf.filter(x=>now()-x[0]<3000);return b.length&&fresh(SN.pwr.at,4000)?b.reduce((s,x)=>s+x[1],0)/b.length:null};
const wheelOn=()=>SN.csc.st==='on'&&SN.csc.pw&&fresh(SN.csc.spdAt,5000);
const speedNow=()=>wheelOn()?SN.csc.spd||0:fresh(L.gpsAt,5000)?L.speed:0;
const PARSE={
  hr(dv){const f=dv.getUint8(0),v=f&1?dv.getUint16(1,true):dv.getUint8(1);if(v>0){SN.hr.v=v;SN.hr.at=now()}},
  csc(dv){const s=SN.csc,t0=now(),f=dv.getUint8(0);let o=1;
    if(f&1){const rev=dv.getUint32(o,true),t=dv.getUint16(o+4,true);o+=6;
      if(s.pw){const dr=rev-s.pw.rev,dt=((t-s.pw.t+65536)%65536)/1024;
        if(dr>0&&dr<60&&dt>0){s.spd=dr*rp.wheel/1000/dt;s.wChange=t0;if(S.status==='rec'&&!S.auto)S.dist+=dr*rp.wheel/1000}
        else if(t0-s.wChange>2500)s.spd=0}
      s.pw={rev,t};s.spdAt=t0}
    if(f&2){const rev=dv.getUint16(o,true),t=dv.getUint16(o+2,true);
      if(s.pc){const dr=(rev-s.pc.rev+65536)%65536,dt=((t-s.pc.t+65536)%65536)/1024;if(dr>0&&dr<20&&dt>0){s.cad=dr/dt*60;s.cChange=t0}else if(t0-s.cChange>2500)s.cad=0}
      s.pc={rev,t};s.cadAt=t0}},
  pwr(dv){const s=SN.pwr,t0=now(),f=dv.getUint16(0,true);let o=4;
    s.v=Math.max(0,dv.getInt16(2,true));s.at=t0;s.buf.push([t0,s.v]);while(s.buf.length&&t0-s.buf[0][0]>3000)s.buf.shift();
    if(f&1)o+=1;if(f&4)o+=2;if(f&16)o+=6;
    if(f&32&&dv.byteLength>=o+4){const rev=dv.getUint16(o,true),t=dv.getUint16(o+2,true);
      if(s.pc){const dr=(rev-s.pc.rev+65536)%65536,dt=((t-s.pc.t+65536)%65536)/1024;if(dr>0&&dr<20&&dt>0){s.cad=dr/dt*60;s.cChange=t0}else if(t0-s.cChange>2500)s.cad=0}
      s.pc={rev,t};s.cadAt=t0}}
};
async function pair(k){
  const s=SN[k];
  if(!navigator.bluetooth)return toast('Bluetooth sensors work in Chrome on Android or a computer. iPhone and iPad browsers do not allow web apps to use Bluetooth.',8000);
  try{
    const dev=await navigator.bluetooth.requestDevice({filters:[{services:[s.svc]}]});
    s.dev=dev;s.devName=dev.name||s.name;
    dev.addEventListener('gattserverdisconnected',()=>{if(s.dev!==dev)return;s.st='reconnecting';refreshMore();setTimeout(()=>connect(k,dev,1),2000)});
    await connect(k,dev,0);
  }catch(e){if(e.name!=='NotFoundError')toast('Could not connect: '+e.message,6000)}
}
async function connect(k,dev,attempt){
  const s=SN[k];if(s.dev!==dev)return;s.st=attempt?'reconnecting':'connecting';refreshMore();
  try{const g=await dev.gatt.connect(),svc=await g.getPrimaryService(s.svc),ch=await svc.getCharacteristic(s.ch);
    ch.addEventListener('characteristicvaluechanged',e=>{try{PARSE[k](e.target.value)}catch{}});await ch.startNotifications();s.st='on';toast(`${s.devName} connected`)}
  catch(e){if(s.dev===dev&&attempt<6){s.st='reconnecting';setTimeout(()=>connect(k,dev,attempt+1),3000*(attempt+1))}else{s.st='off';toast(`${s.devName||s.name} disconnected`)}}
  refreshMore();
}
function unpair(k){const s=SN[k],d=s.dev;s.dev=null;s.st='off';try{d&&d.gatt.disconnect()}catch{}refreshMore()}

/* ---------- audio, voice, vibration, screen ---------- */
let actx=null,wl=null;
function unlockAudio(){try{actx=actx||new(window.AudioContext||window.webkitAudioContext)();actx.resume()}catch{}try{if(rp.voice)speechSynthesis.speak(new SpeechSynthesisUtterance(' '))}catch{}}
function beep(n=1,f=880){if(!rp.beep||!actx)return;try{for(let i=0;i<n;i++){const o=actx.createOscillator(),g=actx.createGain(),t=actx.currentTime+i*.22;o.frequency.value=f;o.connect(g);g.connect(actx.destination);g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.5,t+.02);g.gain.exponentialRampToValueAtTime(.0001,t+.18);o.start(t);o.stop(t+.2)}}catch{}}
function speak(t){if(!rp.voice||!('speechSynthesis' in window)||!t)return;try{const u=new SpeechSynthesisUtterance(t);u.rate=1.05;speechSynthesis.speak(u)}catch{}}
function vib(p){if(rp.vibrate&&navigator.vibrate)try{navigator.vibrate(p)}catch{}}
async function wake(){if(!rp.wake||!('wakeLock' in navigator)||wl)return;try{wl=await navigator.wakeLock.request('screen');wl.addEventListener('release',()=>{wl=null})}catch{}}
function unwake(){try{wl&&wl.release()}catch{}wl=null}
let BAT=null;try{navigator.getBattery&&navigator.getBattery().then(b=>BAT=b)}catch{}

/* ---------- courses (what we navigate along) ---------- */
function eleAt(c,a){
  const P=c.pts;if(a<=0)return P[0].ele;if(a>=c.length)return P.at(-1).ele;
  let lo=0,hi=P.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(P[m].d<a)lo=m;else hi=m}
  const p=P[lo],q=P[hi];if(p.ele==null||q.ele==null)return p.ele??q.ele;return p.ele+(q.ele-p.ele)*(a-p.d)/((q.d-p.d)||1);
}
function ptAt(c,a){
  const P=c.pts;a=clamp(a,0,c.length);let lo=0,hi=P.length-1;while(hi-lo>1){const m=(lo+hi)>>1;if(P[m].d<a)lo=m;else hi=m}
  const p=P[lo],q=P[hi],t=(a-p.d)/((q.d-p.d)||1);return{lat:p.lat+t*(q.lat-p.lat),lon:p.lon+t*(q.lon-p.lon)};
}
const brgAt=(c,a)=>bearing(ptAt(c,Math.max(0,Math.min(a,c.length-60)-250)),ptAt(c,Math.min(c.length,Math.max(a,60)+250)));
function findClimbs(c){
  const P=c.pts;if(P.filter(p=>p.ele!=null).length<P.length*.8||c.length<300)return[];
  const st=20,n=Math.floor(c.length/st)+1,raw=[];for(let k=0;k<n;k++){const e=eleAt(c,k*st);raw.push(e??(raw.length?raw.at(-1):0))}
  const E=raw.map((_,k)=>{let s=0,m=0;for(let j=k-3;j<=k+3;j++)if(j>=0&&j<n){s+=raw[j];m++}return s/m});
  const out=[];let i=0;
  while(i<n-1){
    let s=i,top=i,j=i;
    while(j<n-1){j++;if(E[j]>E[top])top=j;if(E[j]<E[s]&&E[top]-E[s]<10){s=j;top=j}if(E[top]-E[j]>10||(j-top)*st>400)break}
    const gain=E[top]-E[s],len=(top-s)*st;
    if(gain>=15&&len>=200&&gain/len>=.03){let mg=0;for(let k=s;k+5<=top;k++)mg=Math.max(mg,(E[k+5]-E[k])/(5*st));out.push({start:s*st,end:top*st,len,gain,grade:gain/len*100,maxGrade:Math.max(mg,gain/len)*100})}
    i=Math.max(j,i+1);
  }
  return out;
}
function makeCourse(pts,cues,wps,name,src){
  const c0=Math.cos(pts[0].lat*D2R),xy=pts.map(p=>[p.lon*c0*KM,p.lat*110540]);
  const crs={id:uid(),pts,xy,c:c0,cues:(cues||[]).filter(c=>c.along>2).sort((a,b)=>a.along-b.along),length:pts.at(-1).d,name,src,idx:1,along:0,fresh:true,started:false,wps:[],climbs:[]};
  crs.climbs=findClimbs(crs);
  if(wps&&wps.length){const loc=locator(pts);crs.wps=wps.map(w=>{const m=loc(w.lat,w.lon),rb=brgAt(crs,m.along),side=m.off<40?'on the route':angDiff(rb,bearing(m,w))>0?'on the right':'on the left';return{...w,along:m.along,off:m.off,side}}).filter(w=>w.off<=1200).sort((a,b)=>a.along-b.along)}
  return crs;
}
function geoCues(pts,len){
  if(len<200)return[];const at=a=>{let i=1;while(i<pts.length-1&&pts[i].d<a)i++;const p=pts[i-1],q=pts[i],t=(a-p.d)/((q.d-p.d)||1);return{lat:p.lat+t*(q.lat-p.lat),lon:p.lon+t*(q.lon-p.lon)}};
  const R_=[];for(let a=0;a<=len;a+=10)R_.push(at(a));const cand=[];
  for(let k=3;k<R_.length-3;k++){const b1=bearing(R_[k-3],R_[k]),b2=bearing(R_[k],R_[k+3]);if(dm(R_[k-3],R_[k])<15||dm(R_[k],R_[k+3])<15)continue;cand.push([k,angDiff(b1,b2)])}
  const out=[];let last=-1e9;
  for(let i=0;i<cand.length;i++){const[k,d]=cand[i];if(Math.abs(d)<40)continue;let isMax=true;for(let j=Math.max(0,i-4);j<=Math.min(cand.length-1,i+4);j++)if(Math.abs(cand[j][1])>Math.abs(d))isMax=false;if(!isMax||k*10-last<60)continue;last=k*10;
    const side=d>0?'right':'left',a=Math.abs(d);out.push({along:k*10,text:a>160?'U-turn':(a<60?'Slight ':a>125?'Sharp ':'')+(a>160?'':(a<60||a>125?side:side[0].toUpperCase()+side.slice(1))),type:d>0?'Right':'Left'})}
  return out.map(c=>({...c,text:c.text[0].toUpperCase()+c.text.slice(1)}));
}
function courseFromPlanner(){
  const t=buildTrack();if(t.pts.length<2)return null;if(t.missing)throw new Error('Some legs are still routing or failed. Fix them in the route list first.');
  const pts=t.pts.map(p=>({lat:p.lat,lon:p.lon,ele:p.ele,d:p.d})),cues=t.cues.map(c=>({along:t.pts[c.i].d,text:c.text,type:c.type}));
  return makeCourse(pts,cues,doc.waypoints,doc.name,'planner');
}
function parseGPX(text){
  const x=new DOMParser().parseFromString(text,'application/xml');if(x.getElementsByTagName('parsererror').length)throw new Error('That is not a GPX file.');
  let nodes=[...x.getElementsByTagName('trkpt')];if(nodes.length<2)nodes=[...x.getElementsByTagName('rtept')];if(nodes.length<2)throw new Error('No track found in that file.');
  const pts=[];let d=0;
  for(const n of nodes){const lat=+n.getAttribute('lat'),lon=+n.getAttribute('lon');if(!Number.isFinite(lat)||!Number.isFinite(lon))continue;const e=n.getElementsByTagName('ele')[0],ele=e?parseFloat(e.textContent):NaN;
    if(pts.length){const dd=dist([pts.at(-1).lon,pts.at(-1).lat],[lon,lat]);if(dd<.5)continue;d+=dd}pts.push({lat,lon,ele:Number.isFinite(ele)?ele:null,d})}
  if(pts.length<2)throw new Error('No track found in that file.');
  const tx=(n,t)=>n.getElementsByTagName(t)[0]?.textContent?.trim()||'';
  const typeOf=s=>{s=s.toLowerCase();return/coffee|cafe/.test(s)?'coffee':/toilet|restroom/.test(s)?'restroom':/water/.test(s)?'water':/food/.test(s)?'food':/view|scenic/.test(s)?'viewpoint':/summit|peak/.test(s)?'summit':/danger|caution/.test(s)?'danger':'generic'};
  const wps=[...x.getElementsByTagName('wpt')].map(n=>({id:uid(),lat:+n.getAttribute('lat'),lon:+n.getAttribute('lon'),name:clip(tx(n,'name')||'Waypoint',100),note:clip(tx(n,'desc')||tx(n,'cmt'),200),type:typeOf(tx(n,'type')+' '+tx(n,'sym'))})).filter(w=>Number.isFinite(w.lat)&&Number.isFinite(w.lon));
  const name=tx(x.getElementsByTagName('trk')[0]||x.getElementsByTagName('rte')[0]||x,'name')||'GPX route';
  return makeCourse(pts,geoCues(pts,d),wps,clip(name,60),'gpx');
}

/* ---------- route matching & navigation ---------- */
function scan(c,f,lo,hi){
  const x=f.lon*c.c*KM,y=f.lat*110540;let b={off:Infinity,i:1,along:0};
  for(let i=Math.max(1,lo);i<Math.min(c.pts.length,hi);i++){const[ax,ay]=c.xy[i-1],[bx,by]=c.xy[i],dx=bx-ax,dy=by-ay,l2=dx*dx+dy*dy,t=l2?clamp(((x-ax)*dx+(y-ay)*dy)/l2,0,1):0,d=Math.hypot(x-ax-t*dx,y-ay-t*dy);
    if(d<b.off)b={off:d,i,along:c.pts[i-1].d+t*(c.pts[i].d-c.pts[i-1].d)}}
  return b;
}
function scanForward(c,f,from){
  const x=f.lon*c.c*KM,y=f.lat*110540,n=c.pts.length,offs=new Float64Array(n),al=new Float64Array(n);let g=Infinity,gi=1;
  for(let i=1;i<n;i++){const[ax,ay]=c.xy[i-1],[bx,by]=c.xy[i],dx=bx-ax,dy=by-ay,l2=dx*dx+dy*dy,t=l2?clamp(((x-ax)*dx+(y-ay)*dy)/l2,0,1):0;offs[i]=Math.hypot(x-ax-t*dx,y-ay-t*dy);al[i]=c.pts[i-1].d+t*(c.pts[i].d-c.pts[i-1].d);if(offs[i]<g){g=offs[i];gi=i}}
  for(let i=1;i<n;i++)if(offs[i]<=g+25&&al[i]>=from)return{off:offs[i],i,along:al[i]};
  return{off:g,i:gi,along:al[gi]};
}
function match(c,f){
  let m=c.fresh?{off:Infinity}:scan(c,f,c.idx-25,c.idx+400);
  if(m.off>Math.max(60,(f.acc||10)*1.5)){const g=scanForward(c,f,c.fresh?0:c.along-150);if(g.off<m.off)m=g}
  return m;
}
const commit=(c,m)=>{c.idx=m.i;c.along=m.along;c.fresh=false};
const active=()=>N.detour||N.main;
function remaining(){const m=N.main;if(!m)return null;if(N.detour)return Math.max(0,N.detour.length-N.detour.along)+Math.max(0,m.length-N.detour.rejoin);return Math.max(0,m.length-m.along)}
function nextCue(c){for(let k=0;k<c.cues.length;k++)if(c.cues[k].along>c.along+4)return k;return-1}
function cueSpeech(t){
  const s=String(t).toLowerCase(),[dir,street]=s.split(': ');let p;
  if(/u-turn/.test(dir))p='make a U-turn';else if(/roundabout/.test(dir))p=dir.replace('roundabout','at the roundabout,').replace('exit','take exit');
  else if(/^slight/.test(dir))p=dir.replace('slight','bear');else if(/^(keep|sharp|exit)/.test(dir))p=dir;else if(/^(left|right)/.test(dir))p='turn '+dir;else p=dir;
  return street?`${p} onto ${t.split(': ')[1]}`:p;
}
const cap=s=>s?s[0].toUpperCase()+s.slice(1):s;
function navUpdate(f){
  const c=N.main;if(!c)return;
  const acc=Math.min(f.acc||10,25),rec=S.status==='rec',thr=rp.offCourse;
  if(N.detour){
    const d=N.detour,mm=match(c,f);
    if(mm.off-acc<=25&&(!c.started||mm.along>=N.detour.rejoin-400)){commit(c,mm);c.started=true;N.detour=null;N.off=false;N.offCount=0;N.onCourse=true;if(rec){speak('Back on route');beep(1,1046)}}
    else{const dm_=match(d,f);N.offM=mm.off;const on=dm_.off-acc<=thr;if(on)commit(d,dm_);N.dOff=!on;N.onCourse=false;
      if(!on&&rec&&rp.autoReroute&&!N.rerouting&&now()-N.lastReroute>25000&&navigator.onLine)reroute(false);
      if(on)cueCheck(d);return}
  }else{
    const m=match(c,f);N.offM=m.off;
    if(m.off-acc<=thr){commit(c,m);c.started=true;N.offCount=0;N.onCourse=true;if(N.off){N.off=false;if(rec){speak('Back on course');beep(1,1046)}}}
    else{N.onCourse=false;N.offCount++;
      if(!N.off&&N.offCount>=3){N.off=true;N.offAt=now();if(rec&&c.started){beep(3,440);vib([300,150,300]);speak('Off course')}}
      if(N.off&&rec&&rp.autoReroute&&!N.rerouting&&now()-N.offAt>6000&&now()-N.lastReroute>25000&&navigator.onLine)reroute(false)}
  }
  if(N.onCourse&&!N.detour){cueCheck(c);wpCheck(c);climbCheck(c);
    if(rec&&!N.arrived&&c.started&&c.length-c.along<35){N.arrived=true;beep(3,1046);vib([200,100,200,100,400]);speak('You have arrived. Nice ride!');render()}}
}
function cueCheck(c){
  if(S.status!=='rec')return;const k=nextCue(c);if(k<0)return;const q=c.cues[k],d=q.along-c.along,v=Math.max(speedNow(),3),key=c.id+':'+k,far=imp()?322:300;
  if(d<=far+v*3&&d>Math.max(70,v*8)&&!N.said.has(key+'f')){N.said.add(key+'f');speak(`In ${spoken(d)}, ${cueSpeech(q.text)}`)}
  if(d<=Math.max(30,v*5)&&!N.said.has(key+'n')){N.said.add(key+'n');N.said.add(key+'f');beep(2);vib(250);speak(cap(cueSpeech(q.text))+' now')}
}
const WPLABEL=t=>WPTYPES[t]?WPTYPES[t][0]:'Waypoint';
function wpCheck(c){
  if(S.status!=='rec')return;
  for(const w of c.wps){const key='w'+w.id;if(N.said.has(key))continue;const ahead=w.along-c.along;
    if(ahead<-30){N.said.add(key);continue}
    if(ahead<=(w.type==='fact'?40:250)){N.said.add(key);
      if(w.type==='fact'){showCard('ℹ',w.name,w.note||'',30000);if(rp.factsAloud)speak(`Did you know? ${w.name}. ${w.note||''}`)}
      else{const off=w.off<40?'':` · ${fds(w.off,true)} off route`;showCard(WPTYPES[w.type]?.[1]||'★',w.name,`${WPLABEL(w.type)} ${w.side}${ahead>20?' in '+fds(ahead,true):''}${off}${w.note?' · '+w.note:''}`,20000);
        if(rp.stopAlerts){beep(1,660);speak(`${WPLABEL(w.type)} ${ahead>40?'ahead ':''}${w.side}: ${w.name}`)}}}}
}
function climbCheck(c){
  if(S.status!=='rec'||!rp.climbAlerts)return;
  c.climbs.forEach((k,i)=>{const to=k.start-c.along,key='c'+c.id+i;
    if(to>0&&to<=500&&!N.said.has(key)){N.said.add(key);speak(`Climb ahead. ${spoken(k.len)} at ${Math.round(k.grade)} percent, ${Math.round(eleC(k.gain))} ${imp()?'feet':'meters'} of climbing.`)}
    if(c.along>k.end&&c.along<k.end+60&&!N.said.has(key+'t')){N.said.add(key+'t');N.said.add(key);beep(2,1046);speak('Top of the climb')}});
}
function curClimb(){const c=N.main;if(!c||!N.onCourse||N.detour)return null;const i=c.climbs.findIndex(k=>c.along>=k.start-5&&c.along<=k.end);return i<0?null:{...c.climbs[i],n:i+1,of:c.climbs.length}}
function nextClimb(){const c=N.main;if(!c)return null;const i=c.climbs.findIndex(k=>k.start>c.along);return i<0?null:{...c.climbs[i],n:i+1,of:c.climbs.length}}
function nextWp(){const c=N.main;if(!c)return null;return c.wps.find(w=>w.type!=='fact'&&w.along>c.along+5)||null}
async function reroute(manual){
  const c=N.main;if(N.rerouting||!L.fix||!c)return;
  N.rerouting=true;N.lastReroute=now();render();
  const f=L.fix;let target=0;
  if(c.started){const g=scanForward(c,f,c.along-50);target=Math.min(c.length,Math.max(g.along,c.along)+150)}
  const tp=ptAt(c,target);
  try{
    let data;try{data=await brouter(f,tp,prefs.style)}catch{data=await osrm(f,tp)}
    const pts=[];let d=0;data.coords.forEach((q,k)=>{if(k)d+=dist(data.coords[k-1],q);pts.push({lon:q[0],lat:q[1],ele:q[2],d})});
    if(pts.length<2)throw new Error('no route');
    const det=makeCourse(pts,data.cues.map(q=>({along:pts[q.i].d,text:q.text,type:q.type})),null,c.started?'Back to your route':'To the start','detour');
    det.rejoin=target;det.fresh=false;N.detour=det;N.off=false;N.offCount=0;N.dOff=false;
    const q=det.cues[0];if(S.status==='rec'||manual)speak(c.started?`Rerouting. ${q?`In ${spoken(q.along)}, ${cueSpeech(q.text)}`:'Continue ahead'}`:`Route to the start: ${spoken(det.length)}`);
  }catch{toast(navigator.onLine?'Could not find a way back right now. Head back toward the pink line.':'Offline, so no reroute. Head back toward the pink line.',6000)}
  finally{N.rerouting=false;render()}
}

/* ---------- GPS ---------- */
let watchId=null,simTimer=null;
function gpsStart(){
  gpsStop();if(rp.sim)return simStart();
  if(!navigator.geolocation){L.gpsErr='This device has no GPS access';return}
  watchId=navigator.geolocation.watchPosition(p=>onFix({lat:p.coords.latitude,lon:p.coords.longitude,acc:p.coords.accuracy,alt:p.coords.altitude,spd:p.coords.speed,hdg:p.coords.heading,t:now()}),
    e=>{L.gpsErr=e.code===1?'Location permission is off':'Waiting for GPS…';render()},{enableHighAccuracy:true,maximumAge:0,timeout:30000});
}
function gpsStop(){if(watchId!=null)navigator.geolocation.clearWatch(watchId);watchId=null;clearInterval(simTimer);simTimer=null}
function simStart(){
  const st={along:N.main?Math.max(0,N.main.along):0,pos:null,brg:30,hr:92};
  st.pos=L.fix?{lat:L.fix.lat,lon:L.fix.lon}:N.main?ptAt(N.main,st.along):{lat:prefs.view.lat,lon:prefs.view.lon};
  simTimer=setInterval(()=>{
    const X=R.simX||1,moving=S.status==='rec',t=now();let v=0,p=st.pos,e=null,brg=st.brg;
    if(moving){v=(prefs.speed||12)*.44704;
      if(N.main){if(st.along<N.main.length){const g=((eleAt(N.main,st.along+30)??0)-(eleAt(N.main,st.along-30)??0))/60*100;v*=clamp(1-g*.07,.35,1.5);st.along=Math.min(N.main.length,st.along+v*X);p=ptAt(N.main,st.along);brg=brgAt(N.main,st.along);e=eleAt(N.main,st.along);if(R.simOff)p=dest(p,(brg+90)%360,R.simOff)}else v=0}
      else{brg=(brg+(Math.random()-.5)*6+360)%360;p=dest(st.pos,brg,v*X);e=45+Math.sin(t/90000)*25}
      st.hr+=(128+v*2.2-st.hr)*.05+(Math.random()-.5)*2}
    else{st.hr+=(85-st.hr)*.03;if(N.main)e=eleAt(N.main,st.along)}
    st.pos=p;st.brg=brg;
    SN.hr.v=Math.round(st.hr);SN.hr.at=t;
    const pw=moving&&v>0?Math.round(clamp(estPower(v)+(Math.random()-.5)*40,0,900)):0;SN.pwr.v=pw;SN.pwr.at=t;SN.pwr.buf.push([t,pw]);while(SN.pwr.buf.length>4)SN.pwr.buf.shift();
    SN.csc.cad=moving&&v>0?Math.round(86+(Math.random()-.5)*10):0;SN.csc.cadAt=t;
    onFix({lat:p.lat+(Math.random()-.5)*1.5e-5,lon:p.lon+(Math.random()-.5)*1.5e-5,acc:4+Math.random()*3,alt:e,spd:v,hdg:v>0?brg:null,t});
  },1000);
}
function onFix(f){
  const prev=L.fix;L.fix=f;L.gpsAt=f.t;L.gpsErr=null;
  const dt=prev?(f.t-prev.t)/1000:0,d=prev?dm(prev,f):0;
  let v=ok(f.spd)&&f.spd>=0?f.spd:(dt>.2?d/dt:0);if(f.acc>50&&!ok(f.spd))v=L.speed;
  L.speed=prev?L.speed*.25+v*.75:v;if(L.speed<.3)L.speed=0;
  if(ok(f.hdg)&&v>2)L.course=f.hdg;
  else if(f.acc<30){if(!L.anchor)L.anchor=f;else if(dm(L.anchor,f)>=12){if(!(ok(f.hdg)&&v>2))L.course=bearing(L.anchor,f);L.anchor=f}}
  navUpdate(f);
  const rec=S.status==='rec'&&!S.auto;
  if(f.acc<=40){
    if(!L.good)L.good=f;
    else{const dd=dm(L.good,f);
      if(dd>Math.max(2,f.acc*.3)||(v>1&&dd>.5)){if(rec&&!wheelOn())S.dist+=dd;if(v>.5||dd>f.acc)L.odo+=dd;L.good=f}
      else if(!rec)L.good=f}
  }
  let e=null,src=null;
  if(N.main&&!N.detour&&N.onCourse){const re=eleAt(N.main,N.main.along);if(re!=null){e=re;src='route'}}
  if(e==null&&ok(f.alt)){src='gps';e=L.eleSrc==='gps'&&L.ele!=null?L.ele*.8+f.alt*.2:f.alt}
  if(e!=null){
    if(src!==L.eleSrc){L.eleRef=e;L.eleSrc=src}
    if(rec){if(e-L.eleRef>=3){S.asc+=e-L.eleRef;L.eleRef=e}else if(L.eleRef-e>=3){S.desc+=L.eleRef-e;L.eleRef=e}}else L.eleRef=e;
    L.ele=e;
    if(src==='route'){const a=N.main.along,e1=eleAt(N.main,a-25),e2=eleAt(N.main,a+25);L.grade=e1!=null&&e2!=null?(e2-e1)/50*100:null}
    else{L.gh.push([L.odo,e]);while(L.gh.length>2&&L.odo-L.gh[1][0]>=60)L.gh.shift();const o=L.gh[0];L.grade=L.odo-o[0]>=40?(e-o[1])/(L.odo-o[0])*100:L.grade}
  }
  if(rec&&f.acc<25&&speedNow()<30)S.maxSpd=Math.max(S.maxSpd,speedNow());
  if(rec){const r6=x=>Math.round(x*1e6)/1e6;S.pts.push([f.t,r6(f.lat),r6(f.lon),L.ele==null?null:Math.round(L.ele*10)/10,hrNow(),cadNow()==null?null:Math.round(cadNow()),pwrNow(),Math.round(S.dist*10)/10])}
  render();
}

/* ---------- ride clock (1 Hz) ---------- */
function estPower(v){if(v<1)return 0;const m=rp.weight+rp.bike,gr=clamp((L.grade||0)/100,-.25,.25),va=v+(WX.headNow||0);return Math.max(0,(v*m*9.81*(.005+gr)+.5*1.2*.36*va*Math.abs(va)*v)/.976)}
function lapSnap(){return{t:now(),moving:S.moving,dist:S.dist,asc:S.asc,kj:S.kj,pSum:S.pSum,pN:S.pN,hrSum:S.hrSum,hrN:S.hrN,i:S.pts.length}}
function lapFrom(a,b){return{n:S.laps.length+1,start:a.t,end:b.t,moving:b.moving-a.moving,dist:b.dist-a.dist,asc:b.asc-a.asc,kj:b.kj-a.kj,avgP:b.pN-a.pN?(b.pSum-a.pSum)/(b.pN-a.pN):null,avgHr:b.hrN-a.hrN?(b.hrSum-a.hrSum)/(b.hrN-a.hrN):null,i0:a.i,i1:b.i}}
function doLap(auto){
  if(S.status==='idle')return;const b=lapSnap(),l=lapFrom(S.lap,b);if(l.moving<5&&l.dist<20)return toast('Lap is too short.');
  S.laps.push(l);S.lap=b;beep(2,988);vib(200);
  const sp=l.moving?spdC(l.dist/l.moving):0;
  showCard('⚑',`Lap ${l.n}${auto?' (auto)':''}`,`${fds(l.dist)} in ${hms(l.moving)} · avg ${n1(sp)} ${spdU()}${l.avgHr?` · ${Math.round(l.avgHr)} bpm`:''}${l.avgP?` · ${Math.round(l.avgP)} W`:''}`,12000);
  speak(`Lap ${l.n}. ${spoken(l.dist)} in ${dur(l.moving)}. Average ${n1(sp)} ${imp()?'miles per hour':'kilometers per hour'}.`);
}
function tick(){
  const t=now(),dt=S.lastTick?clamp((t-S.lastTick)/1000,0,5):1;S.lastTick=t;
  if(S.status==='rec'){
    const v=speedNow();
    if(rp.autoPause){if(v<.9){if(!S.slowSince)S.slowSince=t;if(!S.auto&&t-S.slowSince>=3000){S.auto=true;beep(1,520)}}else{S.slowSince=0;if(S.auto&&v>=1.2){S.auto=false;beep(1,780)}}}else S.auto=false;
    if(!S.auto){
      S.moving+=dt;const hr=hrNow(),cad=cadNow();let p=pwrNow();
      if(p==null){p=estPower(v);S.kjEst=true}else{S.pSum+=p;S.pN++;const b=S.np.buf;b.push(p);if(b.length>30)b.shift();if(b.length===30){const a=b.reduce((s,x)=>s+x,0)/30;S.np.s4+=a**4;S.np.n++}}
      S.kj+=p*dt/1000;
      if(hr){S.hrSum+=hr;S.hrN++;S.hrMax=Math.max(S.hrMax,hr)}if(cad>0){S.cadSum+=cad;S.cadN++}
      if(rp.autoLap&&S.dist-S.lap.dist>=rp.autoLap)doLap(true);
      if(rp.drink&&S.moving-S.lastDrink>=rp.drink*60){S.lastDrink=S.moving;remind('💧','Time to drink','Take a few sips.')}
      if(rp.eat&&S.moving-S.lastEat>=rp.eat*60){S.lastEat=S.moving;remind('🍌','Time to eat','A small snack keeps your energy up.')}
    }
    if(t-S.savedAt>15000)saveActive();
  }
  if(L.course!=null&&WX.cur){const w=WX.cur;WX.headNow=w.wind_speed_10m*Math.cos(angDiff(L.course,w.wind_direction_10m)*D2R)}
  if(!R.follow&&t-(R.panAt||0)>20000&&R.on){R.follow=true}
  wxMaybe(t);applyTheme();render();
}
function remind(i,t,m){beep(2,700);vib([150,80,150]);speak(t);showCard(i,t,m,15000)}

/* ---------- start / pause / end / save ---------- */
function startRide(){
  unlockAudio();S=newState();S.status='rec';S.startT=now();S.lastTick=now();S.lap=lapSnap();S.name=N.main?N.main.name:'';
  N.said.clear();N.arrived=false;L.good=null;wake();saveActive(true);beep(1,880);speak(N.main?`Ride started. ${spoken(remaining())} to go.`:'Ride started');render();
}
function pauseRide(){if(S.status!=='rec')return;S.status='paused';beep(1,520);speak('Paused');saveActive();render()}
function resumeRide(){if(S.status!=='paused')return;unlockAudio();S.status='rec';S.lastTick=now();L.good=null;beep(1,880);speak('Resumed');wake();render()}
function endSheet(){
  let armed=false;
  const discard=el('button',{className:'stop',textContent:'Discard ride',onclick:async()=>{if(!armed){armed=true;discard.textContent='Tap again to discard for good';return}sheetClose();await idb.del('kv','active').catch(()=>{});S=newState();toast('Ride discarded.');render()}});
  sheetOpen('End this ride?',[el('p',{textContent:`${fds(S.dist)} · ${hms(S.moving)} ride time · ${n0(eleC(S.asc))} ${eleU()} climbed`}),
    el('div',{className:'col'},el('button',{className:'go',textContent:'Save ride',onclick:()=>{sheetClose();saveRide()}}),discard,el('button',{textContent:'Keep riding',onclick:sheetClose}))]);
}
function summary(){
  const np=S.np.n?(S.np.s4/S.np.n)**.25:null;
  return{dist:S.dist,moving:S.moving,elapsed:(now()-S.startT)/1000,asc:S.asc,desc:S.desc,avgSpd:S.moving?S.dist/S.moving:0,maxSpd:S.maxSpd,
    avgHr:S.hrN?S.hrSum/S.hrN:null,maxHr:S.hrMax||null,avgCad:S.cadN?S.cadSum/S.cadN:null,avgP:S.pN?S.pSum/S.pN:null,np,kj:S.kj,kjEst:S.kjEst&&!S.pN};
}
async function saveRide(){
  if(S.status==='idle')return;
  const b=lapSnap(),l=lapFrom(S.lap,b);if(l.moving>=5||l.dist>=20||!S.laps.length)S.laps.push(l);
  const start=new Date(S.startT),rec={id:'r'+S.startT,name:S.name||`Ride ${start.toLocaleDateString([],{month:'short',day:'numeric'})}`,start:S.startT,end:now(),summary:summary(),laps:S.laps,pts:S.pts};
  try{await idb.put('rides',rec);await idb.del('kv','active');toast('Ride saved. Find it under Ride history in the planner.',5000)}
  catch{download(`${rec.name.replace(/[^\w\- ]+/g,'').trim().replace(/\s+/g,'-')||'ride'}.gpx`,rideGPX(rec),'application/gpx+xml');toast('This browser would not store the ride, so it was downloaded as a GPX file.',7000)}
  S=newState();N.said.clear();N.arrived=false;unwake();if(R.on&&rp.wake)wake();renderHistory();render();
}
async function saveActive(withNav){
  S.savedAt=now();
  try{await idb.put('kv',{S,ts:now()},'active');if(withNav)await idb.put('kv',N.main?{pts:N.main.pts,cues:N.main.cues,wps:N.main.wps,name:N.main.name,src:N.main.src}:null,'activeNav')}catch{}
}
addEventListener('pagehide',()=>{if(S.status!=='idle')saveActive()});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden'){if(S.status!=='idle'){saveActive();R.hiddenAt=now()}}
  else{if(R.on&&rp.wake)wake();if(R.hiddenAt&&S.status==='rec'&&now()-R.hiddenAt>15000)toast(`The app was in the background for ${dur((now()-R.hiddenAt)/1000)}. Your phone may have paused GPS; the gap is joined with a straight line.`,8000);R.hiddenAt=0}
});

/* ---------- exports ---------- */
const iso=t=>new Date(t).toISOString().replace(/\.\d{3}Z$/,'Z');
function rideGPX(r){
  const pts=r.pts.map(p=>`      <trkpt lat="${p[1]}" lon="${p[2]}">${p[3]!=null?`<ele>${p[3]}</ele>`:''}<time>${iso(p[0])}</time>${p[4]!=null||p[5]!=null||p[6]!=null?`<extensions>${p[6]!=null?`<power>${Math.round(p[6])}</power>`:''}${p[4]!=null||p[5]!=null?`<gpxtpx:TrackPointExtension>${p[4]!=null?`<gpxtpx:hr>${Math.round(p[4])}</gpxtpx:hr>`:''}${p[5]!=null?`<gpxtpx:cad>${p[5]}</gpxtpx:cad>`:''}</gpxtpx:TrackPointExtension>`:''}</extensions>`:''}</trkpt>`).join('\n');
  return`<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="PDX Bike Planner" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <metadata><name>${xml(r.name)}</name><time>${iso(r.start)}</time></metadata>
  <trk>
    <name>${xml(r.name)}</name>
    <type>cycling</type>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}
function rideTCX(r){
  const laps=r.laps.length?r.laps:[{start:r.start,moving:r.summary.moving,dist:r.summary.dist,kj:r.summary.kj,avgHr:r.summary.avgHr,i0:0,i1:r.pts.length}];
  const tp=p=>`          <Trackpoint><Time>${iso(p[0])}</Time><Position><LatitudeDegrees>${p[1]}</LatitudeDegrees><LongitudeDegrees>${p[2]}</LongitudeDegrees></Position>${p[3]!=null?`<AltitudeMeters>${p[3]}</AltitudeMeters>`:''}<DistanceMeters>${p[7]}</DistanceMeters>${p[4]!=null?`<HeartRateBpm><Value>${Math.round(p[4])}</Value></HeartRateBpm>`:''}${p[5]!=null?`<Cadence>${Math.min(254,p[5])}</Cadence>`:''}${p[6]!=null?`<Extensions><ns3:TPX><ns3:Watts>${Math.round(p[6])}</ns3:Watts></ns3:TPX></Extensions>`:''}</Trackpoint>`;
  const lx=laps.map((l,k)=>{const pts=r.pts.slice(l.i0,k===laps.length-1?r.pts.length:l.i1);return`      <Lap StartTime="${iso(l.start)}">
        <TotalTimeSeconds>${Math.round(l.moving)}</TotalTimeSeconds>
        <DistanceMeters>${l.dist.toFixed(1)}</DistanceMeters>
        <Calories>${Math.round(Math.min(65535,l.kj||0))}</Calories>${l.avgHr?`
        <AverageHeartRateBpm><Value>${Math.round(l.avgHr)}</Value></AverageHeartRateBpm>`:''}
        <Intensity>Active</Intensity>
        <TriggerMethod>Manual</TriggerMethod>
        <Track>
${pts.map(tp).join('\n')}
        </Track>
      </Lap>`}).join('\n');
  return`<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2" xmlns:ns3="http://www.garmin.com/xmlschemas/ActivityExtension/v2">
  <Activities>
    <Activity Sport="Biking">
      <Id>${iso(r.start)}</Id>
${lx}
    </Activity>
  </Activities>
</TrainingCenterDatabase>
`;
}
const rideFile=(r,ext)=>`${r.name.replace(/[^\w\- ]+/g,'').trim().replace(/\s+/g,'-')||'ride'}-${new Date(r.start).toISOString().slice(0,10)}.${ext}`;

/* ---------- weather ---------- */
const WX={at:0,busy:false,pos:null,brg:null,rows:[],ret:null,cur:null,alerts:[],extra:[],seen:{},headNow:null,sun:null,err:null,ver:0,ctx:null,aqi:null};
const WMO={0:'Clear',1:'Mostly clear',2:'Partly cloudy',3:'Overcast',45:'Fog',48:'Freezing fog',51:'Light drizzle',53:'Drizzle',55:'Heavy drizzle',56:'Freezing drizzle',57:'Freezing drizzle',61:'Light rain',63:'Rain',65:'Heavy rain',66:'Freezing rain',67:'Freezing rain',71:'Light snow',73:'Snow',75:'Heavy snow',77:'Snow grains',80:'Showers',81:'Showers',82:'Heavy showers',85:'Snow showers',86:'Snow showers',95:'Thunderstorm',96:'Thunderstorm, hail',99:'Thunderstorm, hail'};
const wIcon=c=>c<=1?'☀️':c===2?'⛅':c===3?'☁️':c<=48?'🌫️':c<=57?'🌦️':c<=67?'🌧️':c<=77?'🌨️':c<=82?'🌧️':c<=86?'🌨️':'⛈️';
const rideSpeed=()=>S.moving>300&&S.dist>500?S.dist/S.moving:(prefs.speed||12)*.44704;
function wxSamples(t0,o){
  const v=o.v;
  if(o.crs){const c=o.crs,a0=o.along,rem=c.length-a0,step=Math.max(3000,rem/8),out=[];
    for(let a=a0;;a+=step){const aa=Math.min(a,c.length),p=ptAt(c,aa);out.push({lat:p.lat,lon:p.lon,along:aa,ahead:aa-a0,t:t0+(aa-a0)/v*1000,brg:brgAt(c,aa)});if(aa>=c.length)break}
    return out}
  return[0,15,30,45,60,90].map(min=>{const m=Math.min(v*min*60,40000),p=dest(o.pos,o.brg,m);return{...p,ahead:m,t:t0+min*60000,brg:o.brg}});
}
async function wxFetch(samples,days){
  const q=new URLSearchParams({latitude:samples.map(s=>s.lat.toFixed(3)).join(','),longitude:samples.map(s=>s.lon.toFixed(3)).join(','),
    current:'temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day',
    minutely_15:'temperature_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly:'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    daily:'sunrise,sunset',timeformat:'unixtime',timezone:'auto',wind_speed_unit:'ms',forecast_days:String(days)});
  const j=await getJSON('https://api.open-meteo.com/v1/forecast?'+q),arr=Array.isArray(j)?j:[j];
  if(!arr[0]||!arr[0].hourly)throw new Error(j.reason||'Bad weather response');return arr;
}
const near=(arr,t)=>{let b=0,bd=Infinity;for(let i=0;i<arr.length;i++){const d=Math.abs(arr[i]-t);if(d<bd){bd=d;b=i}}return b};
function slot(loc,t){
  const ts=t/1000,H=loc.hourly,h=near(H.time,ts),pick=(k,i,src=H)=>src[k]?.[i];
  const w={temp:pick('temperature_2m',h),app:pick('apparent_temperature',h),pp:pick('precipitation_probability',h),pr:pick('precipitation',h)??0,code:pick('weather_code',h)??0,ws:pick('wind_speed_10m',h)??0,wd:pick('wind_direction_10m',h)??0,wg:pick('wind_gusts_10m',h)??0};
  const M=loc.minutely_15;
  if(M&&M.time&&M.time.length){const m=near(M.time,ts);if(Math.abs(M.time[m]-ts)<=900){
    const g=k=>M[k]?.[m];if(g('precipitation')!=null)w.pr=g('precipitation')*4;if(g('temperature_2m')!=null)w.temp=g('temperature_2m');if(g('weather_code')!=null)w.code=g('weather_code');
    if(g('wind_speed_10m')!=null){w.ws=g('wind_speed_10m');w.wd=g('wind_direction_10m')??w.wd}if(g('wind_gusts_10m')!=null)w.wg=g('wind_gusts_10m')}}
  return w;
}
const relWord=rel=>{const a=Math.abs(rel);return a<=45?'head':a>=135?'tail':'cross'};
const relText=rel=>{const a=Math.abs(rel);return a<=45?'headwind':a>=135?'tailwind':`crosswind from the ${rel<0?'left':'right'}`};
function wxEval(samples,data,t0,ctx,plan){
  const all=samples.map((s,k)=>{const w=slot(data[k],s.t),rel=angDiff(s.brg,w.wd);return{...s,w,rel,head:w.ws*Math.cos(rel*D2R),cross:w.ws*Math.sin(rel*D2R)}});
  const rows=all.filter(r=>!r.ret),ret=all.find(r=>r.ret)||null,cur=data[0].current||null,alerts=[];
  const add=(key,level,icon,title,msg,say)=>alerts.push({key,level,icon,title,msg,say:say||`${title}. ${msg}`});
  const when=r=>{const m=Math.round((r.t-t0)/60000);return plan||m>90?`around ${clock(r.t)}`:m<=5?'soon':`in about ${m} min`};
  const where=r=>r.ahead<300?'where you are':`${fds(r.ahead)} ahead${ctx==='route'?' on your route':ctx==='free'?' in the direction you are riding':''}`;
  const sp=ms=>`${n0(spdC(ms))} ${spdU()}`,head=ctx!=='nohead';
  const wet=r=>r.w.pr>=.3||(r.w.pp??0)>=rp.rain;
  const D=data[0].daily,sunAt=(arr,t)=>arr&&arr.length?arr[near(arr,t/1000)]*1000:null,end=rows.at(-1);
  const sun={rise:sunAt(D?.sunrise,t0),set:sunAt(D?.sunset,end.t)};
  const storm=rows.find(r=>r.w.code>=95);if(storm)add('storm','severe','⛈️','Thunderstorm risk',`Storms are forecast ${where(storm)}, ${when(storm)}. Plan shelter.`);
  const frz=rows.find(r=>[56,57,66,67].includes(r.w.code));if(frz)add('freezing','severe','🧊','Freezing rain',`Freezing rain ${where(frz)}, ${when(frz)}. Roads and paths may be icy.`);
  if(!wet(rows[0])){const r=rows.find((r,k)=>k>0&&wet(r));if(r)add('rain',r.w.pr>=2||(r.w.pp??0)>=85?'warn':'warn','🌧️','Rain ahead',`${cap(WMO[r.w.code]||'Rain')} likely ${when(r)}, ${where(r)}${r.w.pp!=null?` (${r.w.pp}% chance)`:''}.`,`Rain likely ${when(r)}, ${r.ahead<300?'here':spoken(r.ahead)+' ahead'}.`)}
  else{const dry=rows.find((r,k)=>k>0&&!wet(r));add('wetnow','info','🌧️','Wet now',dry?`It should ease ${where(dry)}, ${when(dry)}.`:'Expect rain for the rest of the way.')}
  const snow=rows.find(r=>(r.w.code>=71&&r.w.code<=77)||r.w.code===85||r.w.code===86);if(snow)add('snow','warn','🌨️','Snow',`Snow is forecast ${where(snow)}, ${when(snow)}.`);
  const ice=rows.find(r=>r.w.temp!=null&&r.w.temp<=1&&(r.w.pr>0||r.w.code===48));if(ice&&!frz)add('ice','warn','🧊','Possible ice',`Near freezing with moisture ${where(ice)}. Watch bridges and shady spots.`);
  const fog=rows.find(r=>r.w.code===45||r.w.code===48);if(fog)add('fog','info','🌫️','Fog',`Fog ${where(fog)}. Lights on.`);
  if(head){
    const thr=rp.headwind,k=rows.findIndex(r=>r.head>=thr);
    if(k>=0){let e=k;while(e+1<rows.length&&rows[e+1].head>=thr*.8)e++;const mx=Math.max(...rows.slice(k,e+1).map(r=>r.head)),turn=k>0&&rows[k-1].head<thr*.5&&Math.abs(angDiff(rows[k-1].brg,rows[k].brg))>40;
      const span=e===rows.length-1&&ctx==='route'?'to the finish':`for about ${fds(Math.max(rows[e].ahead-rows[k].ahead,3000))}`;
      add('headwind','warn','🌬️','Headwind',k===0?`About ${sp(mx)} in your face ${span}.`:`About ${sp(mx)} starting ${fds(rows[k].ahead)} ahead${turn?', where your route turns':''}, ${when(rows[k])}.`,k===0?`Headwind about ${sp(mx)}`:`Headwind of ${sp(mx)} starting in ${spoken(rows[k].ahead)}`)}
    const tw=rows.find(r=>r.head<=-thr);if(tw&&k<0)add('tailwind','info','💨','Tailwind',`About ${sp(-tw.head)} at your back ${where(tw)}.`);
    if(ret&&ret.head>=thr)add('return','warn','↩️','Headwind on the way back',`If you turn around in an hour, expect about ${sp(ret.head)} of headwind heading back.`);
  }
  const g=rows.find(r=>r.w.wg>=rp.gust);if(g)add('gust','warn','💨','Strong gusts',`Gusts to ${sp(g.w.wg)} ${where(g)}${head&&Math.abs(g.cross)>Math.abs(g.head)?' as a crosswind; hold your line':''}, ${when(g)}.`);
  const apps=rows.map(r=>r.w.app).filter(ok);
  if(apps.length){const a0=apps[0],lo=Math.min(...apps),hi=Math.max(...apps);
    if(hi>=32)add('heat','warn','🥵','Heat',`Feels like ${n0(tmpC(hi))}${tmpU()} on the way. Carry extra water.`);
    if(lo<=0)add('cold','warn','🥶','Cold',`Feels like ${n0(tmpC(lo))}${tmpU()} on the way. Cover hands and ears.`);
    else if(a0-lo>=6){const r=rows.find(r=>r.w.app===lo);add('drop','warn','🌡️','Getting colder',`Feels like ${n0(tmpC(lo))}${tmpU()} ${where(r)}, ${n0(imp()?(a0-lo)*1.8:a0-lo)}° colder than now.`)}}
  if(sun.set){if(ctx==='route'){if(end.t>sun.set-10*60000&&t0<sun.set+3600e3&&end.t-t0>0)add('sunset','warn','🌇','Lights on',`Sunset is at ${clock(sun.set)} and you should finish around ${clock(end.t)}.`,`Sunset is at ${clock(sun.set)}. You should finish around ${clock(end.t)}. Lights on.`)}
    else{const m=(sun.set-t0)/60000;if(m>0&&m<=45)add('sunset','warn','🌇','Sunset soon',`Sunset in ${Math.round(m)} min (${clock(sun.set)}). Lights on.`)}}
  return{rows,ret,cur,alerts,sun,headNow:cur&&head&&samples[0].brg!=null?cur.wind_speed_10m*Math.cos(angDiff(samples[0].brg,cur.wind_direction_10m)*D2R):null};
}
async function wxExtras(p){
  const out=[];
  if(rp.nws&&p.lat>18&&p.lat<72&&p.lon<-60&&p.lon>-180){try{const j=await getJSON(`https://api.weather.gov/alerts/active?point=${p.lat.toFixed(4)},${p.lon.toFixed(4)}`);
    for(const f of j.features||[]){const a=f.properties||{};if(!a.event)continue;const lvl=a.severity==='Extreme'||a.severity==='Severe'?'severe':a.severity==='Moderate'?'warn':'info';
      out.push({key:'nws:'+(a.id||a.event),level:lvl,icon:'⚠️',title:a.event,msg:clip(a.headline||a.description||'',220)+' (National Weather Service)',say:`Weather alert: ${a.event}`})}}catch{}}
  if(rp.aqi){try{const j=await getJSON(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${p.lat.toFixed(3)}&longitude=${p.lon.toFixed(3)}&current=us_aqi,pm2_5`);const a=j.current?.us_aqi;WX.aqi=a??null;
    if(a>=101)out.push({key:'aqi',level:a>=151?'severe':'warn',icon:'😷',title:a>=151?'Unhealthy air':'Air quality: unhealthy for sensitive groups',msg:`US AQI ${Math.round(a)}${j.current.pm2_5!=null?`, PM2.5 ${Math.round(j.current.pm2_5)} µg/m³`:''}. Consider an easier effort or a shorter ride.`,say:`Air quality alert. A Q I ${Math.round(a)}.`})}catch{}}
  return out;
}
async function wxRefresh(){
  if(WX.busy)return;const t0=now(),v=rideSpeed();let samples,ctx;
  if(N.main&&!N.arrived){samples=wxSamples(t0,{crs:N.main,along:N.main.along||0,v});ctx='route'}
  else{const pos=L.fix||{lat:prefs.view.lat,lon:prefs.view.lon},brg=L.course;samples=wxSamples(t0,{pos,brg:brg??0,v});if(brg!=null)samples.push({lat:pos.lat,lon:pos.lon,ahead:0,t:t0+3600e3,brg:(brg+180)%360,ret:true});ctx=brg==null?'nohead':'free'}
  WX.busy=true;
  try{const data=await wxFetch(samples,2),res=wxEval(samples,data,t0,ctx,false);
    Object.assign(WX,res,{at:t0,err:null,pos:L.fix?{lat:L.fix.lat,lon:L.fix.lon}:samples[0],brg:L.course,ctx});WX.ver++;dispatch(res.alerts);
    wxExtras(samples[0]).then(x=>{WX.extra=x;WX.ver++;dispatch(x);render()});
  }catch{WX.err=navigator.onLine?'Weather service unreachable. Retrying soon.':'Offline. Weather will update when you have signal.';WX.at=t0-8*60000}
  finally{WX.busy=false;render()}
}
function wxMaybe(t){
  if(!R.on&&S.status==='idle')return;if(WX.busy)return;const age=t-WX.at;
  if(!WX.at){if(L.fix||t-(R.enteredAt||0)>8000)wxRefresh();return}
  if(!navigator.onLine)return;
  if(age>10*60000)return wxRefresh();
  if(L.fix&&WX.pos&&dm(L.fix,WX.pos)>8000&&age>2*60000)return wxRefresh();
  if(!N.main&&L.course!=null&&age>3*60000&&(WX.brg==null||Math.abs(angDiff(WX.brg,L.course))>60))return wxRefresh();
}
function dispatch(list){
  const t=now();for(const a of list){if(a.level==='info')continue;const last=WX.seen[a.key];if(last&&t-last<45*60000)continue;WX.seen[a.key]=t;if(R.on||S.status!=='idle')showAlert(a)}
}
let alertTimer;
function showAlert(a){
  const box=$('#rideAlert');box.className=a.level==='severe'?'severe':'';
  box.replaceChildren(el('span',{className:'ai',textContent:a.icon}),el('div',{className:'am'},el('b',{textContent:a.title}),el('span',{textContent:a.msg})),el('button',{textContent:'×',ariaLabel:'Dismiss',onclick:()=>{box.hidden=true}}));
  box.hidden=false;vib(a.level==='severe'?[400,150,400,150,400]:[250,120,250]);beep(a.level==='severe'?3:2,620);if(S.status==='rec')speak(a.say);
  clearTimeout(alertTimer);alertTimer=setTimeout(()=>{box.hidden=true},a.level==='severe'?60000:25000);
}
function windSVG(rel,size=22){
  return`<svg viewBox="0 0 24 24" aria-hidden="true"><g transform="rotate(${rel} 12 12)"><path d="M12 3v15" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M6.5 13 12 20.5 17.5 13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
}
function wxTable(r,ctxRoute){
  const tb=el('table',{className:'wxt'});
  tb.innerHTML=`<tr><th>When</th><th>${ctxRoute?'Where':'Ahead'}</th><th></th><th>Temp</th><th>Rain</th><th>Wind</th></tr>`;
  for(const x of r.rows){const w=x.w,word=relWord(x.rel);
    tb.append(el('tr',{},el('td',{textContent:clock(x.t)}),el('td',{textContent:x.ahead<300?'Start':'+'+fds(x.ahead)}),el('td',{textContent:wIcon(w.code),title:WMO[w.code]||''}),
      el('td',{textContent:`${n0(tmpC(w.temp))}°`}),el('td',{textContent:`${w.pp!=null?w.pp+'%':'--'}${w.pr>=.1?` · ${imp()?(w.pr/25.4).toFixed(2)+'"':w.pr.toFixed(1)+' mm'}/h`:''}`}),
      el('td',{className:'w-'+word,textContent:`${n0(spdC(w.ws))} ${word}${w.wg>w.ws*1.3?` (g ${n0(spdC(w.wg))})`:''}`})))}
  return tb;
}
function alertList(list){return el('div',{className:'wxalerts'},...list.map(a=>el('div',{className:'wxa '+(a.level==='severe'?'severe':a.level==='info'?'info':'')},el('span',{className:'ai',textContent:a.icon}),el('div',{},el('b',{textContent:a.title}),el('span',{textContent:a.msg})))))}

/* ---------- map drawing ---------- */
window.drawRide=function(){
  const cv=$('#ridelayer');if(!cv)return;const x=ctxFor(cv);if(!R.on)return;
  const c=N.main;
  if(c&&c.along>0&&c.started){x.globalAlpha=.8;x.strokeStyle='#8c938f';x.lineWidth=prefs.width;const P=c.pts.slice(0,c.idx).map(p=>[p.lon,p.lat]),e=ptAt(c,c.along);P.push([e.lon,e.lat]);path(x,P);x.globalAlpha=1}
  if(N.detour){const P=N.detour.pts.map(p=>[p.lon,p.lat]);x.strokeStyle='#fff';x.lineWidth=prefs.width+4;path(x,P);x.strokeStyle='#7b2fbe';x.lineWidth=prefs.width;x.setLineDash([10,8]);path(x,P);x.setLineDash([])}
  if(S.pts.length>1){x.strokeStyle='#1565c0';x.lineWidth=3;x.globalAlpha=.9;const P=S.pts.length>4000?S.pts.filter((_,i)=>i%2===0||i===S.pts.length-1):S.pts;path(x,P.map(p=>[p[2],p[1]]));x.globalAlpha=1}
  if(c){const e=c.pts.at(-1),[fx,fy]=project(e.lon,e.lat);x.save();x.translate(fx,fy);x.rotate(-R.rotRad);x.fillStyle='#000';x.fillRect(0,-26,2,26);for(let i=0;i<3;i++)for(let j=0;j<2;j++){x.fillStyle=(i+j)%2?'#fff':'#000';x.fillRect(2+i*6,-26+j*6,6,6)}x.strokeStyle='#000';x.lineWidth=1;x.strokeRect(2,-26,18,12);x.restore()}
  if(L.fix){
    const[px,py]=project(L.fix.lon,L.fix.lat),mpp=40075016.686*Math.cos(L.fix.lat*D2R)/scale(),ar=L.fix.acc/mpp;
    if(ar>14){x.fillStyle='#1e88e522';x.strokeStyle='#1e88e566';x.lineWidth=1;x.beginPath();x.arc(px,py,ar,0,7);x.fill();x.stroke()}
    x.save();x.translate(px,py);
    if(L.course!=null){x.rotate(L.course*D2R);x.beginPath();x.moveTo(0,-17);x.lineTo(12,13);x.lineTo(0,6);x.lineTo(-12,13);x.closePath();x.fillStyle=fresh(L.gpsAt,10000)?'#1565c0':'#888';x.strokeStyle='#fff';x.lineWidth=3;x.stroke();x.fill()}
    else{x.beginPath();x.arc(0,0,10,0,7);x.fillStyle='#1565c0';x.strokeStyle='#fff';x.lineWidth=3;x.stroke();x.fill()}
    x.restore();
  }
};
function sizeMap(){mapEl.style.setProperty('--D',Math.ceil(Math.hypot(wrap.clientWidth,wrap.clientHeight))+'px')}
function applyOrient(){
  const on=R.on&&rp.orient==='heading';mapEl.classList.toggle('rot',on);
  if(!on){R.rotDeg=0;R.rotRad=0;mapEl.style.setProperty('--rot','0deg')}sizeMap();
}
function follow(){
  if(!R.on)return;const head=L.course??L.compass;
  if(rp.orient==='heading'&&head!=null){const target=-head,d=((target-R.rotDeg)%360+540)%360-180;if(Math.abs(d)>2){R.rotDeg+=d;R.rotRad=R.rotDeg*D2R;mapEl.style.setProperty('--rot',R.rotDeg+'deg')}}
  if(R.follow&&L.fix){let x0=mx(L.fix.lon),y0=my(L.fix.lat);
    if(rp.orient==='heading'){const off=wrap.clientHeight*.22/scale(),h=-R.rotDeg*D2R;x0+=Math.sin(h)*off;y0-=Math.cos(h)*off}
    view.x=x0;view.y=y0}
  draw();
}
R.panned=()=>{if(!R.on)return;R.follow=false;R.panAt=now();renderHud()};
R.zoomed=()=>{rp.zoom=view.z;saveRp()};

/* ---------- UI scaffolding ---------- */
const top=el('div',{id:'rideTop',className:'ride-only'});top.innerHTML='<div id="turnBox"></div><div id="rideAlert" role="alert" hidden></div>';
const fieldsBox=el('div',{id:'rideFields',className:'ride-only fields'});
const bar=el('nav',{id:'rideBar',className:'ride-only'});
bar.innerHTML=`<div class="tabs">${[['map','🗺','Map'],['data','▦','Data'],['climb','⛰','Climb'],['wx','🌦','Weather'],['more','⚙','More']].map(([k,i,l])=>`<button data-page="${k}"><span>${i}</span>${l}</button>`).join('')}</div><div class="acts" id="rideActs"></div>`;
const pageBox=el('div',{id:'ridePage',className:'ride-only',hidden:true});
const sheet=el('div',{id:'rideSheet',hidden:true});
$('#app').append(top,fieldsBox,bar,pageBox);document.body.append(sheet);
const hud=el('div',{id:'rideHud'});
hud.innerHTML=`<div id="gpsChip" class="chip"><i></i><span></span></div><div id="windChip" class="chip" hidden></div><div id="mapBtns"><button id="rzIn" aria-label="Zoom in">+</button><button id="rzOut" aria-label="Zoom out">−</button><button id="rOrient" aria-label="Map orientation"></button><button id="rCenter" aria-label="Recenter on me" hidden>◎</button></div><div id="climbCard" class="card" hidden></div><div id="infoCard" class="card" hidden></div>`;
wrap.append(hud);
mapEl.append(el('canvas',{id:'ridelayer',className:'layer'}));
bar.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{R.page=b.dataset.page;R.built=null;render()});
$('#rzIn').onclick=()=>{view.z=clamp(Math.round(view.z)+1,10,19);R.zoomed();follow()};
$('#rzOut').onclick=()=>{view.z=clamp(Math.round(view.z)-1,10,19);R.zoomed();follow()};
$('#rOrient').onclick=()=>{rp.orient=rp.orient==='heading'?'north':'heading';saveRp();applyOrient();render()};
$('#rCenter').onclick=()=>{R.follow=true;render()};
function sheetOpen(title,body){sheet.replaceChildren(el('div',{className:'sheet'},el('h3',{textContent:title}),...body));sheet.hidden=false;sheet.onclick=e=>{if(e.target===sheet)sheetClose()}}
function sheetClose(){sheet.hidden=true;sheet.replaceChildren()}
let cardTimer;
function showCard(icon,title,msg,ms=15000){
  const c=$('#infoCard');c.replaceChildren(el('span',{className:'ic',textContent:icon}),el('div',{className:'im'},el('b',{textContent:title}),el('span',{textContent:msg})),el('button',{textContent:'×',ariaLabel:'Close',onclick:()=>{c.hidden=true}}));
  c.hidden=false;clearTimeout(cardTimer);cardTimer=setTimeout(()=>{c.hidden=true},ms);
}

/* ---------- data fields ---------- */
const MET={
  speed:{l:'Speed',v:()=>[n1(spdC(speedNow())),spdU()]},
  avgSpeed:{l:'Avg speed',v:()=>[S.moving>0?n1(spdC(S.dist/S.moving)):'--',spdU()]},
  maxSpeed:{l:'Max speed',v:()=>[n1(spdC(S.maxSpd)),spdU()]},
  distance:{l:'Distance',v:()=>fd(S.dist)},
  movingTime:{l:'Ride time',v:()=>[hms(S.moving),S.auto?'auto-paused':S.status==='paused'?'paused':'']},
  elapsed:{l:'Elapsed',v:()=>[S.startT?hms((now()-S.startT)/1000):'--','']},
  clock:{l:'Time of day',v:()=>[clock(now()),'']},
  elevation:{l:'Elevation',v:()=>[n0(L.ele==null?null:eleC(L.ele)),eleU()]},
  ascent:{l:'Climbed',v:()=>[n0(eleC(S.asc)),eleU()]},
  descent:{l:'Descended',v:()=>[n0(eleC(S.desc)),eleU()]},
  grade:{l:'Grade',v:()=>[n1(L.grade),'%']},
  heading:{l:'Heading',v:()=>L.course==null?['--','']:[compass(L.course),Math.round(L.course)+'°']},
  hr:{l:'Heart rate',v:()=>[n0(hrNow()),'bpm']},
  avgHr:{l:'Avg HR',v:()=>[S.hrN?n0(S.hrSum/S.hrN):'--','bpm']},
  maxHr:{l:'Max HR',v:()=>[S.hrMax?n0(S.hrMax):'--','bpm']},
  hrZone:{l:'HR zone',v:()=>{const h=hrNow();if(!h)return['--',''];const p=h/rp.hrMax;return['Z'+(p<.6?1:p<.7?2:p<.8?3:p<.9?4:5),Math.round(p*100)+'% max']}},
  cadence:{l:'Cadence',v:()=>[n0(cadNow()),'rpm']},
  avgCad:{l:'Avg cadence',v:()=>[S.cadN?n0(S.cadSum/S.cadN):'--','rpm']},
  power:{l:'Power',v:()=>[n0(pwrNow()),'W']},
  power3s:{l:'Power 3s',v:()=>[n0(p3()),'W']},
  avgPower:{l:'Avg power',v:()=>[S.pN?n0(S.pSum/S.pN):'--','W']},
  np:{l:'Norm. power',v:()=>[S.np.n?n0((S.np.s4/S.np.n)**.25):'--','W']},
  pwrZone:{l:'Power zone',v:()=>{const p=p3();if(p==null)return['--',''];const f=p/rp.ftp;return['Z'+(f<.55?1:f<.75?2:f<.9?3:f<1.05?4:f<1.2?5:f<1.5?6:7),Math.round(f*100)+'% FTP']}},
  wkg:{l:'W/kg (3s)',v:()=>{const p=p3();return[p==null?'--':(p/rp.weight).toFixed(1),'W/kg']}},
  kj:{l:'Work',v:()=>[n0(S.kj),'kJ']},
  calories:{l:'Calories',v:()=>[n0(S.kj),S.pN?'kcal':'kcal est.']},
  lapTime:{l:'Lap time',v:()=>[S.lap?hms(S.moving-S.lap.moving):'--','']},
  lapDist:{l:'Lap distance',v:()=>S.lap?fd(S.dist-S.lap.dist):['--','']},
  lapSpeed:{l:'Lap avg speed',v:()=>{const m=S.lap?S.moving-S.lap.moving:0;return[m>0?n1(spdC((S.dist-S.lap.dist)/m)):'--',spdU()]}},
  lapNum:{l:'Lap',v:()=>[String(S.laps.length+1),'']},
  destDist:{l:'To finish',v:()=>N.main?fd(remaining()):['--','no route']},
  destTime:{l:'Time to finish',v:()=>N.main?[hms(remaining()/rideSpeed()),'']:['--','']},
  eta:{l:'Arrive at',v:()=>N.main?[clock(now()+remaining()/rideSpeed()*1000),'']:['--','']},
  turnDist:{l:'Next turn',v:()=>{const c=active();if(!c)return['--',''];const k=nextCue(c);return k<0?['--','']:fd(c.cues[k].along-c.along,true)}},
  climbLeft:{l:'Climb left',v:()=>{const k=curClimb();return k?fd(k.end-N.main.along,true):['--','']}},
  climbGain:{l:'Climb gain left',v:()=>{const k=curClimb();if(!k)return['--',''];const a=eleAt(N.main,N.main.along),b=eleAt(N.main,k.end);return[n0(eleC(Math.max(0,b-a))),eleU()]}},
  nextStop:{l:'Next stop',v:()=>{const w=nextWp();return w?[fd(w.along-N.main.along,true)[0],fd(w.along-N.main.along,true)[1]+' '+(WPTYPES[w.type]?.[1]||'')]:['--','']}},
  wind:{l:'Wind',v:()=>WX.headNow==null?['--','']:[n0(spdC(Math.abs(WX.headNow))),`${spdU()} ${WX.headNow>=0?'head':'tail'}`]},
  temp:{l:'Temperature',v:()=>[WX.cur?n0(tmpC(WX.cur.temperature_2m)):'--',tmpU()]},
  rain:{l:'Rain chance',v:()=>{const r=WX.rows.filter(r=>r.t-WX.at<=3600e3).map(r=>r.w.pp).filter(ok);return[r.length?Math.max(...r)+'':'--','% next hr']}},
  sunset:{l:'To sunset',v:()=>WX.sun?.set?[WX.sun.set>now()?dur((WX.sun.set-now())/1000):'after',clock(WX.sun.set)]:['--','']},
  gps:{l:'GPS accuracy',v:()=>L.fix?[n0(imp()?L.fix.acc*3.28084:L.fix.acc),imp()?'ft':'m']:['--','']},
  battery:{l:'Phone battery',v:()=>[BAT?Math.round(BAT.level*100)+'':'--','%']}
};
function fieldGrid(keys,cls,pageKey){
  const box=el('div',{className:'fields '+cls});box.style.display='grid';
  keys.forEach((k,i)=>{const b=el('button',{className:'fld',onclick:()=>pickField(pageKey,i)},el('span',{className:'fl'}),el('b',{className:'fv'}),el('span',{className:'fu'}));box.append(b)});
  return box;
}
function fillFields(box,keys){keys.forEach((k,i)=>{const m=MET[k]||MET.speed,[v,u]=m.v(),c=box.children[i];if(!c)return;c.children[0].textContent=m.l;c.children[1].textContent=v;c.children[2].textContent=u||' '})}
function pickField(pageKey,i){
  const cur=rp.pages[pageKey][i];
  sheetOpen('Show in this box',[el('div',{className:'opts'},...Object.entries(MET).map(([k,m])=>el('button',{className:k===cur?'on':'',textContent:m.l,onclick:()=>{rp.pages[pageKey][i]=k;saveRp();sheetClose();R.built=null;render()}})))]);
}

/* ---------- rendering ---------- */
const turnAngle=t=>{t=String(t).toLowerCase();if(/u-turn/.test(t))return 180;if(/roundabout/.test(t))return'r';const s=/right/.test(t)?1:/left/.test(t)?-1:0;return s?s*(/slight|keep|exit/.test(t)?45:/sharp/.test(t)?135:90):0};
function arrowSVG(a){
  const st='fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"';
  if(a==='r')return`<svg viewBox="0 0 64 64"><circle cx="32" cy="28" r="12" ${st}/><path d="M32 60V40M44 28h12M50 22l6 6-6 6" ${st}/></svg>`;
  if(a===180)return`<svg viewBox="0 0 64 64"><path d="M42 60V26a10 10 0 0 0-20 0v20" ${st}/><path d="M13 37l9 10 9-10" ${st}/></svg>`;
  const r=a*D2R,cx=32,cy=32,ex=cx+Math.sin(r)*22,ey=cy-Math.cos(r)*22,h=(s)=>[ex-Math.sin(r+s)*11,ey+Math.cos(r+s)*11];
  const[h1x,h1y]=h(.6),[h2x,h2y]=h(-.6);
  return`<svg viewBox="0 0 64 64"><path d="M32 60V${a?32:8}${a?`L${ex.toFixed(1)} ${ey.toFixed(1)}`:''}" ${st}/><path d="M${h1x.toFixed(1)} ${h1y.toFixed(1)}L${ex.toFixed(1)} ${(a?ey:6).toFixed(1)}L${h2x.toFixed(1)} ${h2y.toFixed(1)}" ${st}/></svg>`;
}
function renderTop(){
  const box=$('#turnBox'),c=N.main,thr=rp.offCourse;let cls='turn',html='',act=null;
  const t=(icon,big,title,sub)=>`${icon}<div class="tx"><div class="td">${big}</div><div class="tt">${title}</div>${sub?`<div class="ts">${sub}</div>`:''}</div>`;
  const D=(m,s)=>{const[v,u]=fd(m,s);return`${v}<small>${u}</small>`};
  if(!c){cls+=' calm';html=t(arrowSVG(0),L.course!=null?`${compass(L.course)} <small>${Math.round(L.course)}°</small>`:'Free ride',S.status==='idle'?'Ready when you are':'Recording',`${clock(now())}${WX.cur?` · ${n0(tmpC(WX.cur.temperature_2m))}${tmpU()} ${wIcon(WX.cur.weather_code)}`:''}`)}
  else if(N.rerouting){html=t(arrowSVG(0),'…','Finding a way back','Using the bike router')}
  else if(!N.detour&&!c.started&&L.fix&&N.offM>thr){cls+=' calm';html=t(arrowSVG(0),D(dm(L.fix,c.pts[0]),true),'to the start of your route',c.name);act=['Route to start',()=>reroute(true)]}
  else if(N.off&&!N.detour){cls+=' bad';html=t(arrowSVG(180),D(N.offM,true),'Off course','Head back to the pink line');act=['Route back',()=>reroute(true)]}
  else if(N.arrived){cls+=' done';html=t('<svg viewBox="0 0 64 64"><path d="M14 60V6" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><path d="M14 8h36l-8 12 8 12H14" fill="currentColor"/></svg>','You made it!',c.name,`${fds(S.dist)} · ${hms(S.moving)}`);if(S.status!=='idle')act=['End ride',endSheet]}
  else{const a=active(),k=nextCue(a);
    if(N.detour)cls+=' detour';
    if(k>=0){const q=a.cues[k],nx=a.cues[k+1];html=t(arrowSVG(turnAngle(q.text)),D(q.along-a.along,true),cap(q.text),N.detour?'Rerouting to your route':nx&&nx.along-q.along<200?`Then ${nx.text.toLowerCase()}`:`${fds(remaining())} to finish`)}
    else html=t(arrowSVG(0),D(N.detour?a.length-a.along:remaining()),N.detour?'to rejoin your route':'to the finish',N.detour?'':c.name)}
  if(box.dataset.h!==html+cls+(act?act[0]:'')){box.className=cls;box.innerHTML=html;if(act)box.append(el('button',{textContent:act[0],onclick:act[1]}));box.dataset.h=html+cls+(act?act[0]:'')}
}
function renderActs(){
  const box=$('#rideActs'),key=S.status;if(box.dataset.k===key)return;box.dataset.k=key;
  const b=(t,cls,fn)=>el('button',{textContent:t,className:cls,onclick:fn});
  box.replaceChildren(...(S.status==='idle'?[b('▶  Start ride','go',startRide)]:S.status==='rec'?[b('❚❚  Pause','',pauseRide),b('⚑  Lap','',()=>doLap(false))]:[b('▶  Resume','go',resumeRide),b('■  End','stop',endSheet)]));
}
function renderHud(){
  const g=$('#gpsChip'),txt=g.querySelector('span');let cls='bad',s;
  if(rp.sim){cls='ok';s='Practice GPS'}else if(!L.fix)s=L.gpsErr||'Finding GPS…';else if(!fresh(L.gpsAt,10000))s='GPS signal lost';else{const a=L.fix.acc;cls=a<=15?'ok':a<=40?'meh':'bad';s=`GPS ±${n0(imp()?a*3.28084:a)} ${imp()?'ft':'m'}`}
  if(S.status==='paused')s+=' · Paused';else if(S.auto)s+=' · Auto-paused';
  g.className='chip '+cls;txt.textContent=s;
  const w=$('#windChip');
  if(WX.cur&&L.course!=null){const rel=angDiff(L.course,WX.cur.wind_direction_10m),word=relWord(rel);w.className='chip '+word;w.innerHTML=`${windSVG(rel)}<span>${n0(spdC(WX.cur.wind_speed_10m))} ${spdU()} ${word}</span>${[...WX.alerts,...WX.extra].some(a=>a.level!=='info')?'<i class="dot"></i>':''}`;w.hidden=false;w.onclick=()=>{R.page='wx';R.built=null;render()}}
  else if(WX.cur){w.className='chip';w.innerHTML=`<span>${wIcon(WX.cur.weather_code)} ${n0(tmpC(WX.cur.temperature_2m))}${tmpU()}</span>`;w.hidden=false;w.onclick=()=>{R.page='wx';R.built=null;render()}}
  else w.hidden=true;
  $('#rOrient').textContent=rp.orient==='heading'?'⬆':'N';$('#rOrient').title=rp.orient==='heading'?'Direction of travel up (tap for north up)':'North up (tap for direction of travel up)';
  $('#rCenter').hidden=R.follow;
  const cc=$('#climbCard'),k=curClimb(),nk=!k&&nextClimb();
  if(k){const a=N.main.along,left=k.end-a,gl=Math.max(0,(eleAt(N.main,k.end)??0)-(eleAt(N.main,a)??0)),pct=clamp((a-k.start)/k.len,0,1);
    cc.innerHTML=`<b>⛰ Climb ${k.n} of ${k.of}</b> · ${fds(left,true)} left · ${n0(eleC(gl))} ${eleU()} to go · ${n1(L.grade)}% now<div class="bar"><i style="width:${(pct*100).toFixed(0)}%"></i></div>`;cc.hidden=false}
  else if(nk&&nk.start-N.main.along<400&&N.onCourse){cc.innerHTML=`<b>⛰ Climb in ${fds(nk.start-N.main.along,true)}</b> · ${fds(nk.len,true)} at ${n1(nk.grade)}% · ${n0(eleC(nk.gain))} ${eleU()}`;cc.hidden=false}
  else cc.hidden=true;
}
function applyTheme(){
  let dark=rp.theme==='dark';
  if(rp.theme==='auto'&&WX.sun&&WX.sun.rise&&WX.sun.set){const t=now(),d=new Date(t);const rise=new Date(WX.sun.rise),set=new Date(WX.sun.set);rise.setFullYear(d.getFullYear(),d.getMonth(),d.getDate());set.setFullYear(d.getFullYear(),d.getMonth(),d.getDate());dark=t<rise.getTime()||t>set.getTime()+15*60000}
  document.body.classList.toggle('ride-dark',R.on&&dark);
}
function render(){
  if(!R.on)return;
  renderTop();renderActs();renderHud();
  bar.querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('on',b.dataset.page===R.page));
  const pk=R.page;
  if(pk==='map'){pageBox.hidden=true;fieldsBox.style.display='';const ks=rp.pages.map.join();if(fieldsBox.dataset.k!==ks){const g=fieldGrid(rp.pages.map,'','map');fieldsBox.replaceChildren(...g.children);fieldsBox.dataset.k=ks}fillFields(fieldsBox,rp.pages.map)}
  else{fieldsBox.style.display='none';pageBox.hidden=false;
    if(pk==='data'){if(R.built!=='data'){pageBox.replaceChildren(fieldGrid(rp.pages.data,'big','data'));R.built='data'}fillFields(pageBox.firstChild,rp.pages.data)}
    else if(pk==='climb')renderClimb();
    else if(pk==='wx'){if(R.built!=='wx'+WX.ver+rp.units+(WX.busy?1:0)){renderWx();R.built='wx'+WX.ver+rp.units+(WX.busy?1:0)}}
    else if(pk==='more'){if(R.built!=='more'){renderMore();R.built='more'}}}
  follow();
}
let moreTimer;function refreshMore(){clearTimeout(moreTimer);moreTimer=setTimeout(()=>{if(R.page==='more'){R.built=null;render()}},50)}

/* climb page */
const gradeColor=g=>g<3?'#43a047':g<6?'#f2c200':g<9?'#f08c00':g<12?'#d9381e':'#7a1020';
function drawProfile(cv,c,a0,a1,marker,climbs){
  const r=devicePixelRatio||1,w=cv.clientWidth||300,h=cv.clientHeight||130;cv.width=w*r;cv.height=h*r;const x=cv.getContext('2d');x.setTransform(r,0,0,r,0,0);x.clearRect(0,0,w,h);
  const ink=getComputedStyle(document.body).getPropertyValue('--rink')||'#000';x.font='11px system-ui';
  if(a1-a0<20)return;const st=Math.max(5,(a1-a0)/w*2),S_=[];for(let a=a0;a<=a1+.01;a+=st)S_.push([Math.min(a,a1),eleAt(c,Math.min(a,a1))]);
  if(S_.some(s=>s[1]==null)){x.fillStyle=ink;x.fillText('No elevation data for this route.',6,h/2);return}
  let lo=Infinity,hi=-Infinity;for(const s of S_){lo=Math.min(lo,s[1]);hi=Math.max(hi,s[1])}const span=Math.max(hi-lo,25),X=a=>(a-a0)/(a1-a0)*w,Y=e=>h-16-(e-lo)/span*(h-34);
  for(let k=1;k<S_.length;k++){const[a,e]=S_[k-1],[b,f]=S_[k],gw=Math.max(40,st),g=((eleAt(c,Math.min(c.length,(a+b)/2+gw))??f)-(eleAt(c,Math.max(0,(a+b)/2-gw))??e))/(2*gw)*100;
    x.fillStyle=climbs===false?'#14694a66':gradeColor(g);x.beginPath();x.moveTo(X(a),h-16);x.lineTo(X(a),Y(e));x.lineTo(X(b),Y(f));x.lineTo(X(b),h-16);x.fill()}
  x.strokeStyle=ink;x.lineWidth=1.5;x.beginPath();S_.forEach(([a,e],i)=>i?x.lineTo(X(a),Y(e)):x.moveTo(X(a),Y(e)));x.stroke();
  if(climbs&&climbs.length)for(const k of climbs){if(k.end<a0||k.start>a1)continue;x.fillStyle=ink;x.globalAlpha=.25;x.fillRect(X(k.start),h-14,X(k.end)-X(k.start),3);x.globalAlpha=1}
  if(marker!=null&&marker>=a0&&marker<=a1){const e=eleAt(c,marker);x.strokeStyle='#1565c0';x.lineWidth=2;x.beginPath();x.moveTo(X(marker),4);x.lineTo(X(marker),h-16);x.stroke();x.fillStyle='#1565c0';x.beginPath();x.arc(X(marker),Y(e),5,0,7);x.fill()}
  x.fillStyle=ink;x.fillText(`${n0(eleC(hi))} ${eleU()}`,4,11);x.fillText(`${n0(eleC(lo))}`,4,h-20);x.fillText(fds(a0-(marker??a0)>=0?a0:a0),4,h-3);const e1=fds(a1);x.fillText(e1,w-x.measureText(e1).width-4,h-3);
}
function renderClimb(){
  const c=N.main;
  if(!c){pageBox.replaceChildren(el('h3',{textContent:'Climbing'}),el('div',{className:'kv'},...[['grade','Grade'],['ascent','Climbed'],['elevation','Elevation'],['descent','Descended']].map(([k,l])=>{const[v,u]=MET[k].v();return el('div',{},el('span',{textContent:l}),el('b',{textContent:`${v} ${u}`}))})),el('p',{className:'muted',textContent:'Climb previews need a route with elevation. Plan one in the planner or follow a GPX file.'}));return}
  const k=curClimb(),nk=nextClimb(),a=c.along,kids=[];
  if(k||nk){const z=k||nk,cv=el('canvas',{style:'height:150px'}),left=k?z.end-a:z.len,gl=k?Math.max(0,(eleAt(c,z.end)??0)-(eleAt(c,a)??0)):z.gain;
    kids.push(el('h3',{textContent:k?`On climb ${z.n} of ${z.of}`:`Next climb (${z.n} of ${z.of}) in ${fds(z.start-a,true)}`}),
      el('div',{className:'kv'},...[[k?'Distance left':'Length',fds(left,true)],[k?'Climbing left':'Elevation gain',`${n0(eleC(gl))} ${eleU()}`],['Average grade',`${n1(z.grade)}%`],[k?'Grade now':'Steepest',`${n1(k?L.grade:z.maxGrade)}%`]].map(([l,v])=>el('div',{},el('span',{textContent:l}),el('b',{textContent:v})))),cv);
    requestAnimationFrame(()=>drawProfile(cv,c,Math.max(0,z.start-100),Math.min(c.length,z.end+100),a,null))}
  else kids.push(el('h3',{textContent:'No more climbs on this route'}),el('p',{className:'muted',textContent:'Climbs are stretches of at least 200 m that gain 15 m or more at 3% or steeper.'}));
  const ahead=el('canvas',{style:'height:110px'}),full=el('canvas',{style:'height:110px'}),A1=Math.min(c.length,a+(imp()?8046.72:8000));
  kids.push(el('h3',{textContent:`Next ${imp()?'5 miles':'8 km'}`}),ahead,el('h3',{textContent:'Whole route'}),full);
  if(c.climbs.length){const tb=el('table',{});tb.innerHTML=`<tr><th>#</th><th>Starts</th><th>Length</th><th>Gain</th><th>Avg</th><th>Max</th></tr>`;
    c.climbs.forEach((z,i)=>tb.append(el('tr',{style:z.end<a?'opacity:.45':''},...[i+1,z.start<=a&&z.end>=a?'now':z.end<a?'done':'in '+fds(z.start-a),fds(z.len,true),`${n0(eleC(z.gain))} ${eleU()}`,`${n1(z.grade)}%`,`${n1(z.maxGrade)}%`].map(v=>el('td',{textContent:String(v)})))));kids.push(el('h3',{textContent:`Climbs (${c.climbs.length})`}),tb)}
  pageBox.replaceChildren(...kids);
  requestAnimationFrame(()=>{drawProfile(ahead,c,a,Math.max(A1,a+50),a,c.climbs);drawProfile(full,c,0,c.length,a,c.climbs)});
}
/* weather page */
function renderWx(){
  const kids=[];
  if(WX.cur){const cur=WX.cur,rel=L.course!=null?angDiff(L.course,cur.wind_direction_10m):null;
    const dial=rel==null?'':`<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="54" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2"/><path d="M60 40l12 32-12-7-12 7z" fill="#1565c0"/><g transform="rotate(${rel} 60 60)"><path d="M60 8v28" stroke="${relWord(rel)==='head'?'#c62828':relWord(rel)==='tail'?'#0b7a3b':'#b45f00'}" stroke-width="7" stroke-linecap="round"/><path d="M50 26l10 12 10-12" fill="none" stroke="${relWord(rel)==='head'?'#c62828':relWord(rel)==='tail'?'#0b7a3b':'#b45f00'}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
    const d=el('div',{className:'dial'});d.innerHTML=`${dial}<div><div class="big">${rel==null?`${n0(spdC(cur.wind_speed_10m))} ${spdU()} wind from ${compass(cur.wind_direction_10m)}`:`${n0(spdC(cur.wind_speed_10m))} ${spdU()} ${relText(rel)}`}</div><div class="muted">Gusts ${n0(spdC(cur.wind_gusts_10m))} ${spdU()} · from ${compass(cur.wind_direction_10m)}${rel==null?' · start riding to see it relative to you':''}</div><div style="margin-top:6px;font-size:18px">${wIcon(cur.weather_code)} ${WMO[cur.weather_code]||''} · ${n0(tmpC(cur.temperature_2m))}${tmpU()} <span class="muted">(feels ${n0(tmpC(cur.apparent_temperature))}${tmpU()})</span></div>${WX.aqi!=null?`<div class="muted">Air quality (US AQI): ${Math.round(WX.aqi)}</div>`:''}</div>`;
    kids.push(d)}
  const al=[...WX.extra,...WX.alerts];
  kids.push(el('h3',{textContent:'Alerts'}),al.length?alertList(al.sort((a,b)=>({severe:0,warn:1,info:2})[a.level]-({severe:0,warn:1,info:2})[b.level])):el('p',{className:'muted',textContent:WX.at?'Nothing to worry about on the way you are heading.':'Checking…'}));
  if(WX.rows.length){kids.push(el('h3',{textContent:WX.ctx==='route'?'Along your route':'Ahead in your direction'}),wxTable(WX,WX.ctx==='route'));
    if(WX.ret)kids.push(el('p',{className:'muted',textContent:`Way back in an hour: ${n0(spdC(WX.ret.w.ws))} ${spdU()} ${relText(WX.ret.rel)}.`}))}
  if(WX.sun?.set)kids.push(el('p',{className:'muted',textContent:`Sunrise ${clock(WX.sun.rise)} · Sunset ${clock(WX.sun.set)}`}));
  if(WX.err)kids.push(el('p',{className:'muted',textContent:WX.err}));
  kids.push(el('div',{className:'row',style:'margin-top:10px'},el('button',{textContent:WX.busy?'Updating…':'Update now',disabled:WX.busy,onclick:()=>{WX.at=0;wxRefresh();R.built=null;render()}}),el('span',{className:'muted',textContent:WX.at?`Updated ${clock(WX.at)}`:''})));
  kids.push(el('p',{className:'muted',textContent:'Forecast for where you will be and when, using your direction of travel at each point. Weather: Open-Meteo. US alerts: National Weather Service. Alerts are a guide, so keep an eye on the sky.'}));
  pageBox.replaceChildren(...kids);
}
/* more page */
function setRow(label,ctrl){return el('label',{className:'set'},el('span',{textContent:label}),ctrl)}
function sel(label,key,opts,after){const s=el('select',{onchange:e=>{rp[key]=JSON.parse(e.target.value);saveRp();after&&after();R.built=null;render()}},...opts.map(([v,l])=>el('option',{value:JSON.stringify(v),textContent:l})));s.value=JSON.stringify(rp[key]);return setRow(label,s)}
function chk(label,key,after){return setRow(label,el('input',{type:'checkbox',checked:!!rp[key],onchange:e=>{rp[key]=e.target.checked;saveRp();after&&after();render()}}))}
function num(label,key,o){const toU=o.toU||(v=>v),fromU=o.fromU||(v=>v);const i=el('input',{type:'number',min:o.min,max:o.max,step:o.step||1,value:String(Math.round(toU(rp[key])*10)/10),onchange:e=>{const v=+e.target.value;if(Number.isFinite(v)){rp[key]=fromU(clamp(v,o.min,o.max));saveRp();render()}}});return setRow(label+(o.unit?` (${o.unit})`:''),i)}
function renderMore(){
  const k=[],h=t=>k.push(el('h3',{textContent:t})),btn=(t,cls,fn)=>el('button',{textContent:t,className:cls||'',onclick:fn});
  h('Ride');
  k.push(el('p',{className:'muted',textContent:N.main?`Following: ${N.main.name} (${fds(N.main.length)})`:'Free ride: no route to follow.'}));
  k.push(el('div',{className:'row'},S.status!=='idle'?btn('■ End ride','stop',endSheet):'',btn('← Planner','',exitRide),btn('Follow a GPX…','',()=>$('#rsGpxFile').click()),
    N.main&&N.main.src==='planner'?btn('Reload route from planner','',()=>{try{const c=courseFromPlanner();if(c){N.main=c;N.detour=null;N.said.clear();toast('Route reloaded.')}}catch(e){toast(e.message)}R.built=null;render()}):'',
    N.main?btn('Stop following route','',()=>{N.main=null;N.detour=null;R.built=null;draw();render()}):''));
  h('Sensors');
  if(!navigator.bluetooth)k.push(el('p',{className:'muted',textContent:'Bluetooth sensors need Chrome on Android (or a computer). Safari and other iPhone/iPad browsers do not let web apps use Bluetooth.'}));
  for(const key of['hr','csc','pwr']){const s=SN[key],live=key==='hr'?hrNow():key==='pwr'?pwrNow():cadNow();
    k.push(el('div',{className:'sensor'},el('div',{className:'grow'},el('b',{textContent:s.name}),el('small',{textContent:s.st==='on'?`${s.devName||'Connected'}${live!=null?` · ${Math.round(live)} ${key==='hr'?'bpm':key==='pwr'?'W':'rpm'}`:''}`:s.st==='off'?'Not connected':s.st==='connecting'?'Connecting…':'Reconnecting…'})),
      s.st==='off'?btn('Connect','',()=>pair(key)):btn('Disconnect','',()=>unpair(key))))}
  k.push(num('Wheel circumference','wheel',{min:1200,max:2500,unit:'mm'}));
  h('Navigation');
  k.push(sel('Off-course warning','offCourse',[[30,imp()?'100 ft':'30 m'],[50,imp()?'160 ft':'50 m'],[100,imp()?'330 ft':'100 m']]),chk('Reroute automatically','autoReroute'),chk('Stop alerts (restrooms, coffee…)','stopAlerts'),chk('Read facts aloud','factsAloud'),chk('Climb alerts','climbAlerts'));
  h('Alerts & sounds');
  k.push(chk('Voice prompts','voice'),chk('Beeps','beep'),chk('Vibration (Android)','vibrate'),sel('Drink reminder','drink',[[0,'Off'],[15,'Every 15 min'],[20,'Every 20 min'],[30,'Every 30 min']]),sel('Food reminder','eat',[[0,'Off'],[30,'Every 30 min'],[45,'Every 45 min'],[60,'Every 60 min']]));
  h('Weather alerts');
  k.push(num('Warn at headwind of','headwind',{min:2,max:60,unit:spdU(),toU:spdC,fromU:spdIn}),num('Warn at gusts of','gust',{min:5,max:90,unit:spdU(),toU:spdC,fromU:spdIn}),num('Warn at rain chance of','rain',{min:10,max:100,step:5,unit:'%'}),chk('US weather service alerts','nws'),chk('Air quality alerts (smoke)','aqi'));
  h('Recording');
  k.push(chk('Auto-pause when stopped','autoPause'),sel('Auto-lap','autoLap',[[0,'Off'],[1609.344,'Every mile'],[8046.72,'Every 5 miles'],[16093.44,'Every 10 miles'],[1000,'Every km'],[5000,'Every 5 km'],[10000,'Every 10 km']]));
  h('Display');
  k.push(sel('Units','units',[['imperial','Miles, feet, °F'],['metric','Kilometers, meters, °C']]),sel('Map orientation','orient',[['heading','Direction of travel up'],['north','North up']],applyOrient),sel('Theme','theme',[['auto','Auto (dark after sunset)'],['light','Light (best in sun)'],['dark','Dark']],applyTheme),chk('Keep screen on','wake',()=>rp.wake?wake():unwake()));
  k.push(el('p',{className:'muted',textContent:'Tip: tap any data box on the Map or Data page to choose what it shows.'}));
  h('You');
  const kgU=imp()?'lb':'kg',toKg=v=>imp()?v/2.20462:v,fromKg=v=>imp()?v*2.20462:v;
  k.push(num('Your weight','weight',{min:30,max:400,unit:kgU,toU:fromKg,fromU:toKg}),num('Bike weight','bike',{min:3,max:60,unit:kgU,toU:fromKg,fromU:toKg}),num('Max heart rate','hrMax',{min:120,max:230,unit:'bpm'}),num('FTP','ftp',{min:50,max:600,unit:'W'}));
  h('Practice');
  k.push(chk('Practice ride (simulated GPS)','sim',()=>{L.fix=null;L.good=null;gpsStart()}),el('p',{className:'muted',textContent:'Rides your route at your planner speed with fake sensors, so you can try everything from the couch. Turn it off before a real ride.'}));
  h('Good to know');
  k.push(el('p',{className:'muted',textContent:'Keep this app open with the screen on while you ride. Phones pause GPS for web apps that are in the background or have the screen off, especially iPhones. Use a phone mount and a battery pack on long rides. Map tiles you have already viewed work offline; routing, rerouting and weather need signal.'}));
  pageBox.replaceChildren(...k);
}

/* ---------- entering / leaving ride mode ---------- */
let compassOn=false;
function compassStart(){
  if(compassOn)return;compassOn=true;
  const h=e=>{let c=null;if(Number.isFinite(e.webkitCompassHeading))c=e.webkitCompassHeading;else if(e.absolute&&Number.isFinite(e.alpha))c=(360-e.alpha+(screen.orientation?.angle||0))%360;if(c!=null)L.compass=c};
  try{if(typeof DeviceOrientationEvent!=='undefined'&&typeof DeviceOrientationEvent.requestPermission==='function')DeviceOrientationEvent.requestPermission().then(s=>{if(s==='granted')addEventListener('deviceorientation',h)}).catch(()=>{});
    else addEventListener('deviceorientationabsolute',h)}catch{}
}
let ticker=null;
function enterRide(course){
  if(course!==undefined){N.main=course;N.detour=null;N.off=false;N.offCount=0;N.said.clear();N.arrived=false;N.onCourse=false;WX.at=0}
  if(!R.on){R.pv={...prefs.view}}
  R.on=true;R.enteredAt=now();R.page='map';R.built=null;R.follow=true;select(null);
  document.body.classList.add('riding');$('#rsBack').hidden=true;
  view.z=rp.zoom;applyOrient();unlockAudio();compassStart();wake();
  if(watchId==null&&!simTimer)gpsStart();
  if(!ticker)ticker=setInterval(tick,1000);
  if(!L.fix&&N.main){const p=N.main.pts[0];view.x=mx(p.lon);view.y=my(p.lat)}
  fieldsBox.dataset.k='';render();
  if(prefs.network)setTimeout(scheduleNet,1500);
}
function exitRide(){
  R.on=false;document.body.classList.remove('riding','ride-dark');mapEl.classList.remove('rot');mapEl.style.setProperty('--rot','0deg');R.rotDeg=0;R.rotRad=0;
  if(S.status==='idle'){gpsStop();clearInterval(ticker);ticker=null;unwake();L.fix=null;L.good=null}else $('#rsBack').hidden=false;
  const v=R.pv||prefs.view;setTimeout(()=>{setView(v.lat,v.lon,v.z);changed()},50);
}
function rideRoute(){
  let c;try{c=courseFromPlanner()}catch(e){return toast(e.message,6000)}
  if(!c)return toast('Draw a route first, or choose Free ride.');
  enterRide(c);
}
new ResizeObserver(()=>{if(R.on){sizeMap();follow()}}).observe(wrap);

/* ---------- planner panel ---------- */
const sec=el('section',{id:'rideSec'});
sec.innerHTML=`<h2>Ride</h2>
<div id="resumeBox" class="resume" hidden></div>
<div class="row"><button class="primary" id="rsRoute">🚴 Ride this route</button><button id="rsFree">Free ride</button><button id="rsGpx">Follow a GPX…</button></div>
<input type="file" id="rsGpxFile" accept=".gpx,application/gpx+xml,application/xml,text/xml" hidden>
<p class="hint">Turns your phone into a bike computer: live map, voice turn-by-turn, climbs, Bluetooth sensors, ride recording, and weather alerts for the direction you are riding.</p>
<details id="rsWx"><summary>Weather along this route</summary>
<div class="row nowrap"><label for="rsDepart" class="hint" style="margin:0">Leaving</label><input type="datetime-local" id="rsDepart" class="grow"><button id="rsWxGo">Check</button></div>
<div id="rsWxOut"></div></details>
<details id="rsHist"><summary>Ride history (<span id="rsHistN">0</span>)</summary><ul class="list" id="rsHistList"></ul></details>`;
$('#sDist').closest('section').after(sec);
$('#panel header').append(el('button',{id:'rsBack',hidden:true,textContent:'● Recording · back to ride',onclick:()=>enterRide()}));
$('#tools').append(el('button',{id:'rsTool',textContent:'🚴 Ride',onclick:()=>doc.points.length>1?rideRoute():enterRide(null)}));
$('#rsRoute').onclick=rideRoute;$('#rsFree').onclick=()=>enterRide(null);$('#rsGpx').onclick=()=>$('#rsGpxFile').click();
$('#rsGpxFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{const c=parseGPX(await f.text());toast(`Following ${c.name} (${fds(c.length)}, ${c.cues.length} turns)`,5000);if(R.on){N.main=c;N.detour=null;N.said.clear();N.arrived=false;WX.at=0;R.built=null;render()}else enterRide(c)}catch(err){toast(err.message,6000)}};
const pad=n=>String(n).padStart(2,'0'),local=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
{const d=new Date(Date.now()+15*60000);d.setMinutes(Math.ceil(d.getMinutes()/15)*15,0,0);$('#rsDepart').value=local(d)}
$('#rsWxGo').onclick=async()=>{
  const out=$('#rsWxOut');let c;try{c=courseFromPlanner()}catch(e){out.textContent=e.message;return}
  if(!c){out.textContent='Draw a route first.';return}
  let t0=new Date($('#rsDepart').value).getTime();if(!Number.isFinite(t0))t0=now();
  if(t0>now()+6.5*86400e3){out.textContent='Forecasts reach about a week ahead. Pick an earlier time.';return}
  out.replaceChildren(el('p',{className:'hint',textContent:'Checking the forecast along your route…'}));
  const samples=wxSamples(Math.max(t0,now()-3600e3),{crs:c,along:0,v:(prefs.speed||12)*.44704});
  try{const data=await wxFetch(samples,7),r=wxEval(samples,data,t0,'route',true);const x=t0<now()+86400e3?await wxExtras(samples[0]):[];
    const al=[...x,...r.alerts];out.replaceChildren(al.length?alertList(al):el('p',{className:'hint',textContent:'No weather concerns for this ride.'}),wxTable(r,true),
      el('p',{className:'hint',textContent:`Wind is shown relative to your direction of travel at each point, at your ${prefs.speed} mph planning speed. Sunset ${r.sun.set?clock(r.sun.set):'--'}. Weather: Open-Meteo${x.length?'; alerts: National Weather Service':''}.`}))}
  catch{out.replaceChildren(el('p',{className:'hint',textContent:'Weather is unavailable right now. Check your connection.'}))}
};
async function renderHistory(){
  let rides=[];try{rides=(await idb.all('rides')).sort((a,b)=>b.start-a.start)}catch{}
  $('#rsHistN').textContent=rides.length;
  const list=$('#rsHistList');
  if(!rides.length){list.replaceChildren(el('li',{className:'hint',textContent:'Rides you record appear here, ready to export to Strava, Garmin Connect or the Wahoo app.'}));return}
  list.replaceChildren(...rides.map(r=>{const s=r.summary,d=new Date(r.start);
    const share=navigator.canShare?el('button',{className:'small',textContent:'Share',onclick:async()=>{const f=new File([rideGPX(r)],rideFile(r,'gpx'),{type:'application/gpx+xml'});try{await navigator.share({files:[f]})}catch(e){if(e.name!=='AbortError')download(f.name,rideGPX(r),f.type)}}}):'';
    return el('li',{},el('div',{className:'grow'},el('div',{textContent:`${r.name} · ${d.toLocaleDateString([],{month:'short',day:'numeric'})} ${clock(r.start)}`}),
      el('div',{className:'hint',style:'margin:0',textContent:`${fds(s.dist)} · ${hms(s.moving)} · ${n1(spdC(s.avgSpd))} ${spdU()} avg · ${n0(eleC(s.asc))} ${eleU()}${s.avgHr?` · ${Math.round(s.avgHr)} bpm`:''}${s.avgP?` · ${Math.round(s.avgP)} W`:''}`})),
      el('button',{className:'small',textContent:'GPX',onclick:()=>download(rideFile(r,'gpx'),rideGPX(r),'application/gpx+xml')}),
      el('button',{className:'small',textContent:'TCX',onclick:()=>download(rideFile(r,'tcx'),rideTCX(r),'application/vnd.garmin.tcx+xml')}),share,
      el('button',{className:'small',textContent:'Delete',onclick:async()=>{if(confirm(`Delete the ride “${r.name}”?`)){await idb.del('rides',r.id).catch(()=>{});renderHistory()}}}))}));
}
async function checkResume(){
  let a=null;try{a=await idb.get('kv','active')}catch{}
  if(!a||!a.S||a.S.status==='idle')return;
  const box=$('#resumeBox'),st=a.S;box.hidden=false;
  box.replaceChildren(el('div',{textContent:`Unfinished ride from ${clock(st.startT)}: ${fds(st.dist)}, ${hms(st.moving)}.`}),
    el('div',{className:'row',style:'margin-top:6px'},
      el('button',{className:'primary',textContent:'Resume',onclick:async()=>{let nav=null;try{nav=await idb.get('kv','activeNav')}catch{}S=Object.assign(newState(),st,{status:'paused',lastTick:now()});box.hidden=true;enterRide(nav&&nav.pts?makeCourse(nav.pts,nav.cues,nav.wps,nav.name,nav.src):null);toast('Ride restored. Tap Resume when you roll.',5000)}}),
      el('button',{textContent:'Save it',onclick:async()=>{S=Object.assign(newState(),st,{status:'paused'});box.hidden=true;await saveRide()}}),
      el('button',{textContent:'Discard',onclick:async()=>{if(confirm('Discard the unfinished ride?')){await idb.del('kv','active').catch(()=>{});box.hidden=true}}})));
}
renderHistory();checkResume();
if(location.hash==='#ride')setTimeout(()=>doc.points.length>1?rideRoute():enterRide(null),300);

/* expose internals for testing */
Object.assign(R,{S:()=>S,N,L,WX,SN,rp:()=>rp,onFix,tick,wxEval,wxSamples,makeCourse,parseGPX,findClimbs,enterRide,exitRide,startRide,pauseRide,resumeRide,saveRide,doLap,reroute,render,rideGPX,rideTCX,courseFromPlanner,dispatch});
})();
