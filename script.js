// Optional: hard-code your Client ID here. Otherwise the page asks once.
const CLIENT_ID = "";
const SCOPES = "user-read-playback-state user-read-currently-playing user-modify-playback-state";
const REDIRECT = location.origin + location.pathname;
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const $ = id => document.getElementById(id), $$ = s => document.querySelectorAll(s);
const LS = {get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}},del:k=>{try{localStorage.removeItem(k)}catch(e){}}};
const cid = () => CLIENT_ID || LS.get("cid") || "";
const displayName = () => LS.get("displayName") || "you";
function updateClock(){ const n = new Date(), a = $("localClock"), b = $("dateLine"); if(a) a.textContent = n.toLocaleTimeString("en-US-u-nu-latn", {hour:"2-digit", minute:"2-digit"}); if(b) b.textContent = n.toLocaleDateString("en-IN-u-nu-latn", {weekday:"long", day:"numeric", month:"long", year:"numeric"}); }
function editName(){ const value = prompt("Name to show on the player:", displayName()); if(value === null) return; const clean = value.trim().slice(0,32); if(clean) LS.set("displayName", clean); else LS.del("displayName"); $("who").textContent = displayName(); if($("nameInput")) $("nameInput").value = clean; }

/* ---- auth (PKCE) ---- */
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
async function login(){
  const id = CLIENT_ID || $("cid").value.trim();
  if(!id){ $("msg").textContent = "Enter your Client ID first."; return; }
  LS.set("cid", id);
  const v = b64url(crypto.getRandomValues(new Uint8Array(48)));
  LS.set("verifier", v); const sv = b64url(crypto.getRandomValues(new Uint8Array(16))); LS.set("state", sv);
  const ch = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
  location.href = "https://accounts.spotify.com/authorize?" + new URLSearchParams({response_type:"code",client_id:id,scope:SCOPES,redirect_uri:REDIRECT,code_challenge_method:"S256",code_challenge:ch,state:sv});
}
async function tokenReq(body){
  const r = await fetch("https://accounts.spotify.com/api/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:cid(),...body})});
  if(!r.ok) throw new Error("token " + r.status);
  const j = await r.json();
  LS.set("at", j.access_token); LS.set("sc", j.scope || "");
  if(j.refresh_token) LS.set("rt", j.refresh_token);
  LS.set("exp", String(Date.now() + j.expires_in*1000 - 60000));
}
async function ensureToken(){
  if(Number(LS.get("exp")||0) > Date.now()) return LS.get("at");
  const rt = LS.get("rt"); if(!rt) throw new Error("no session");
  await tokenReq({grant_type:"refresh_token",refresh_token:rt});
  return LS.get("at");
}
function logout(){ ["at","rt","exp","verifier","sc","state"].forEach(LS.del); location.href = REDIRECT; }

/* ---- state ---- */
let pollT, st = null, trackId = undefined, seed = 0, A1 = "#ff4d8d", A2 = "#20c4d8", curTitle = "Insert tape";
const fmt = ms => { const s = Math.max(0,Math.floor(ms/1000)); return Math.floor(s/60) + ":" + String(s%60).padStart(2,"0"); };
const getPos = () => st ? Math.min(st.dur || 1e12, st.base + (st.playing ? performance.now() - st.at : 0)) : 0;

async function poll(){
  let wait = 3000;
  try{
    const token = await ensureToken();
    const r = await fetch("https://api.spotify.com/v1/me/player?additional_types=episode",{headers:{Authorization:"Bearer " + token}});
    if(r.status === 204){ st = null; $("msg").textContent = ""; }
    else if(r.status === 200){
      const j = await r.json(), it = j.item;
      st = it ? {
        id: it.id || it.uri, title: it.name,
        artist: it.artists ? it.artists.map(a=>a.name).join(", ") : (it.show ? it.show.name : ""),
        art: ((it.album && it.album.images) || it.images || [])[0]?.url || "",
        dur: it.duration_ms, base: j.progress_ms || 0, at: performance.now(),
        playing: !!j.is_playing, dev: j.device ? j.device.name : ""
      } : null;
      $("msg").textContent = "";
    }
    else if(r.status === 401){ LS.set("exp","0"); wait = 500; }
    else if(r.status === 403){ $("msg").textContent = "Spotify refused access. Add your account under User Management in the app dashboard."; wait = 15000; }
    else if(r.status === 429){ wait = (Number(r.headers.get("Retry-After"))||5)*1000; }
    else $("msg").textContent = "Spotify error " + r.status;
    render();
  }catch(e){
    if(/token|session/.test(e.message)) return logout();
    $("msg").textContent = "Connection lost. Retrying…";
  }
  if(document.hidden) wait = Math.max(wait, 10000);
  clearTimeout(pollT); pollT = setTimeout(poll, wait);
}

/* ---- rendering ---- */
function setTitle(text){
  curTitle = text;
  $$(".t-title").forEach(s => { const w = s.parentElement; s.textContent = text; w.classList.remove("scroll"); });
  requestAnimationFrame(() => $$(".t-title").forEach(s => {
    const w = s.parentElement, over = s.scrollWidth - w.clientWidth;
    if(w.offsetParent && over > 4){ w.style.setProperty("--d", over + "px"); w.classList.add("scroll"); }
  }));
}
const lift = ([r,g,b]) => { const l = (r+g+b)/765; if(l < .42){ const k = .42/Math.max(l,.05); r=Math.min(255,r*k+20); g=Math.min(255,g*k+20); b=Math.min(255,b*k+20); } return `rgb(${r|0},${g|0},${b|0})`; };
function palette(url){
  const im = new Image(); im.crossOrigin = "anonymous";
  im.onload = () => { try{
    const c = document.createElement("canvas"); c.width = c.height = 24;
    const x = c.getContext("2d"); x.drawImage(im,0,0,24,24);
    const d = x.getImageData(0,0,24,24).data, bk = {};
    for(let i=0;i<d.length;i+=4){
      const r=d[i],g=d[i+1],b=d[i+2], mx=Math.max(r,g,b), mn=Math.min(r,g,b), l=(r+g+b)/765;
      if(l<.1||l>.93) continue;
      const k=(r>>6)+","+(g>>6)+","+(b>>6), o=bk[k]||(bk[k]={n:0,r:0,g:0,b:0}), w=.25+(mx-mn)/(mx||1);
      o.n+=w; o.r+=r*w; o.g+=g*w; o.b+=b*w;
    }
    const col = Object.values(bk).sort((p,q)=>q.n-p.n).map(o=>[o.r/o.n,o.g/o.n,o.b/o.n]);
    if(!col.length) return;
    const dist = (p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
    const c1 = col[0], c2 = col.find(c=>dist(c,c1)>110) || [255-c1[0]*.5,255-c1[1]*.3,255-c1[2]*.2];
    A1 = lift(c1); A2 = lift(c2);
    document.body.style.setProperty("--a1",A1); document.body.style.setProperty("--a2",A2);
  }catch(e){} };
  im.src = url;
}
function render(){
  const id = st ? st.id : null;
  if(id !== trackId){
    const first = trackId === undefined;
    trackId = id;
    seed = id ? [...id].reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,7) : 0;
    const th = document.body.dataset.theme, d = 0;
    const apply = () => {
      setTitle(st ? st.title : "Insert tape");
      $$(".t-artist").forEach(e => e.textContent = st ? st.artist : "Press play on any Spotify device");
      const url = st && st.art ? st.art : "";
      $$(".t-art").forEach(i => i.src = url || BLANK);
      document.body.style.setProperty("--art", url ? `url("${url}")` : "none");
      if(url) palette(url);
      document.title = st ? st.title + " – " + st.artist : "Now Playing";
      loadLyrics(st ? st.title : "", st ? (st.artist || "").split(",")[0] : "", st ? st.dur : 0);
    };
    d ? setTimeout(apply, d) : apply();
    if(!first){ const ej = th === "term"; $$(".unit").forEach(u => { u.classList.remove("swap","ej"); void u.offsetWidth; u.classList.add(ej ? "ej" : "swap"); }); }
  }
  document.body.classList.toggle("playing", !!(st && st.playing));
  $$(".t-dev").forEach(e => e.textContent = st && st.dev ? st.dev : "no device");
  $$(".t-st").forEach(e => e.textContent = !st ? "IDLE" : st.playing ? "PLAYING" : "PAUSED");
  { const on = !!(st && st.playing), pp = $("pp"); if(pp.dataset.on !== String(on)){ pp.dataset.on = String(on); pp.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="'+(on ? "M6 5h4v14H6zM14 5h4v14h-4z" : "M7 5v14l12-7z")+'"/></svg>'; pp.setAttribute("aria-label", on ? "Pause" : "Play"); } }
  tick();
}
const TT = [...$$(".t-time")], TP = [...$$(".t-prog")], TR = [...$$(".t-ring")], TB = [...$$(".t-bar")];
function tick(){
  const pos = getPos(), dur = st ? st.dur : 0, p = dur ? pos/dur : 0, dk = $("deck").style;
  const t = (!st ? "■" : st.playing ? "▶" : "▮▮") + " " + fmt(pos) + " / " + fmt(dur);
  TT.forEach(e => { if(e.textContent !== t) e.textContent = t; });
  TP.forEach(e => e.style.transform = `scaleX(${p})`);
  TR.forEach(e => e.style.strokeDashoffset = 100 - p*100);
  const n = Math.round(p*14), bar = "█".repeat(n) + "░".repeat(14-n);
  TB.forEach(e => { if(e.textContent !== bar) e.textContent = bar; });
  if(LR.length){ const ms = pos + 150; let i = -1; for(let k = 0; k < LR.length && LR[k].t <= ms; k++) i = k;
    if(i !== li){ li = i; const e = $("lyr"); e.style.opacity = 0; setTimeout(() => { const g = k => LR[k] ? (LR[k].s || "♪") : ""; setLy(i > 0 ? g(i-1) : "", i >= 0 ? g(i) : "♪", g(i+1)); e.style.opacity = 1; }, 120); } }
}

/* ---- simulated visualiser (Spotify no longer exposes audio analysis to new apps) ---- */
const N = 20, lv = new Array(N).fill(0), EQ = [...$$("canvas.eq")]; let curK = 1;
function frame(){
  requestAnimationFrame(frame);
  if(document.hidden || $("deck").hidden) return;
  const t = getPos()/1000, play = st && st.playing;
  const bpm = 84 + seed % 70, ph = (t*bpm/60) % 1, beat = play ? Math.exp(-ph*5) : 0;
  for(let i=0;i<N;i++){
    const w = Math.abs(Math.sin(t*(1.3+i*.31+(seed%5)*.2)+i*1.9) * (.6+.4*Math.sin(t*.7+i*.5)));
    const tgt = play ? (.16+.84*w) * (1-i/N*.4) * (.6+.4*beat) : .03;
    lv[i] += (tgt-lv[i]) * .35;
  }
  
  if(document.body.dataset.theme === "star") drawSky(performance.now()/1e3, beat, play);
  else if(["storm","maple"].includes(document.body.dataset.theme)) stormTick(performance.now()/1e3, beat, play);
  EQ.forEach(c => {
    if(!c.offsetParent) return;
    const dpr = (devicePixelRatio || 1) * curK, w = c.clientWidth*dpr, h = c.clientHeight*dpr;
    if(c.width !== w || c.height !== h){ c.width = w; c.height = h; }
    const g = c.getContext("2d"); g.clearRect(0,0,w,h);
    const gr = g.createLinearGradient(0,h,0,0); gr.addColorStop(0,A2); gr.addColorStop(1,A1);
    g.fillStyle = gr;
    const bw = w/N, seg = 5*dpr;
    for(let i=0;i<N;i++){
      const n = Math.max(1, Math.floor(lv[i]*h/seg));
      for(let k=0;k<n;k++) g.fillRect(i*bw+bw*.12, h-(k+1)*seg+dpr, bw*.76, seg-2*dpr);
    }
  });
}

/* ---- stargazing sky ---- */
const sky = $("sky"), sg = sky.getContext("2d"); let stars = [], shoot = [], SW = 0, SH = 0, SD = 1, lastS = 0;
function sizeSky(){
  SD = Math.min(devicePixelRatio || 1, 1.5); SW = sky.width = Math.round(innerWidth*SD); SH = sky.height = Math.round(innerHeight*SD);
  stars = Array.from({length: Math.min(260, Math.round(innerWidth*innerHeight/6000))}, () => ({x:Math.random()*SW, y:Math.random()*SH, r:(Math.random()*1.4+.5)*SD, p:Math.random()*6.3, s:.5+Math.random()*1.8, b:Math.floor(Math.random()*N)}));
}
function drawSky(t, beat, play){
  sg.globalAlpha = 1; sg.fillStyle = "#04050d"; sg.fillRect(0,0,SW,SH);
  [[.15,.2,A2],[.85,.85,A1]].forEach(([fx,fy,c]) => { const g = sg.createRadialGradient(SW*fx,SH*fy,0,SW*fx,SH*fy,Math.max(SW,SH)*.65); g.addColorStop(0,c); g.addColorStop(1,"#0000"); sg.globalAlpha = .2 + .12*beat; sg.fillStyle = g; sg.fillRect(0,0,SW,SH); });
  sg.fillStyle = "#fff";
  for(const s of stars){ s.x = (s.x + s.s*.06*SD) % SW; sg.globalAlpha = Math.min(1, .3 + .5*Math.sin(t*s.s+s.p)**2 + lv[s.b]*.5); sg.fillRect(s.x, s.y, s.r, s.r); }
  if(play && beat > .92 && t - lastS > 2.5 && Math.random() < .4){ lastS = t; shoot.push({x:Math.random()*SW*.7, y:Math.random()*SH*.4, l:1}); }
  shoot = shoot.filter(m => m.l > 0); sg.strokeStyle = "#fff"; sg.lineWidth = 1.5*SD;
  for(const m of shoot){ m.x += 16*SD; m.y += 7*SD; m.l -= .02; sg.globalAlpha = Math.max(0, m.l); sg.beginPath(); sg.moveTo(m.x,m.y); sg.lineTo(m.x-110*SD, m.y-48*SD); sg.stroke(); }
}

/* ---- fit to any screen, wake lock, next ---- */
function fit(){
  const d = $("deck"); if(d.hidden) return;
  const u = $("u-" + document.body.dataset.theme), cs = getComputedStyle(document.body);
  d.style.transform = "none"; d.style.marginBottom = "0";
  const h = d.offsetHeight, w = u.offsetWidth, px = parseFloat(cs.paddingLeft), py = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const ah = innerHeight - py - $("ui").offsetHeight - $("msg").offsetHeight - $("lyr").offsetHeight - $("hud").offsetHeight - 110;
  curK = Math.max(.5, Math.min(1.1, (innerWidth - px*2)/w, ah/h));
  d.style.transformOrigin = "top center"; d.style.transform = `scale(${curK})`; d.style.marginBottom = (h*(curK-1)) + "px";
}
let wl; async function lock(){ try{ if("wakeLock" in navigator && !document.hidden) wl = await navigator.wakeLock.request("screen"); }catch(e){} }
async function next(){
  try{
    const r = await fetch("https://api.spotify.com/v1/me/player/next",{method:"POST",headers:{Authorization:"Bearer " + await ensureToken()}});
    if(r.ok){ $("msg").textContent = ""; clearTimeout(pollT); pollT = setTimeout(poll, 700); }
    else $("msg").textContent = r.status === 403 ? "Next needs Spotify Premium." : r.status === 404 ? "No active Spotify device." : "Next failed (" + r.status + ").";
  }catch(e){ $("msg").textContent = "Couldn't skip. Check your connection."; }
}

/* ---- thunderstorm 3D ---- */
const SP = 14; let S = null, sOn = false;
const hsh = i => ((i*2654435761) >>> 0)/4294967296;
function stormStart(mode, retry){
  mode = mode || "storm";
  if(!window.THREE){
    if(!retry){ setTimeout(() => { if(document.body.dataset.theme === mode) stormStart(mode, 1); }, 2000); return; }
    $("msg").textContent = "3D themes need internet. Switched back."; setTheme("crt"); return;
  }
  if(!S) stormInit();
  const mp = mode === "maple";
  S.mode = mode; S.gS.visible = !mp; S.y0 = mp ? -1.4 : 0; S.rx0 = mp ? .1 : 0;
  S.fa.setHex(mp ? 0x4a1a0c : 0x070b14); S.fb.setHex(mp ? 0xb85a22 : 0x35507f); S.sc.fog.color.copy(S.fa); S.sc.fog.density = mp ? .032 : .03;
  if(mp && !S.M) mapleBuild(); if(S.gM) S.gM.visible = mp;
  S.bolts.forEach(b => S.sc.remove(b.grp)); S.bolts = []; S.ref = null; S.init = 0; sOn = true; stormResize();
  if(document.fonts){ document.fonts.load("italic 500 40px Poppins"); document.fonts.load("italic 500 40px Poppins", "अआकखग"); document.fonts.ready.then(() => { if(S) S.ref = null; }); }
  const v = $("stormvid");
  if(!mp && !v.dataset.tried){ v.dataset.tried = "1"; v.src = "storm.mp4"; v.onloadeddata = () => { v.play().catch(() => {}); document.body.classList.add("hasvid"); }; v.onerror = () => v.removeAttribute("src"); }
}
function stormStop(){ sOn = false; }
function stormResize(){
  if(!S) return; const a = innerWidth/innerHeight;
  S.r.setSize(innerWidth, innerHeight, false); S.cam.aspect = a; S.cam.fov = a < 1 ? 82 : 65; S.cam.updateProjectionMatrix();
}
function stormInit(){
  const T = THREE, mob = matchMedia("(pointer:coarse)").matches || innerWidth < 700;
  const r = new T.WebGLRenderer({canvas:$("storm"), alpha:true, antialias:false, powerPreference:"high-performance"});
  r.setPixelRatio(Math.min(devicePixelRatio || 1, mob ? 1 : 1.5)); r.setClearColor(0x000000, 0);
  const sc = new T.Scene(); sc.fog = new T.FogExp2(0x070b14, .03); const gS = new T.Group(); sc.add(gS);
  const cam = new T.PerspectiveCamera(65, 1, .1, 220);
  const mk = (n, f) => { const c = document.createElement("canvas"); c.width = c.height = n; f(c.getContext("2d"), n); return new T.CanvasTexture(c); };
  const cloudTex = mk(256, (g, n) => { for(let i = 0; i < 14; i++){ const x = n*(.2 + .6*Math.random()), y = n*(.3 + .4*Math.random()), rr = n*(.15 + .2*Math.random()), q = g.createRadialGradient(x,y,0,x,y,rr); q.addColorStop(0,"rgba(255,255,255,.35)"); q.addColorStop(1,"rgba(255,255,255,0)"); g.fillStyle = q; g.fillRect(0,0,n,n); } });
  const glowTex = mk(128, (g, n) => { const q = g.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2); q.addColorStop(0,"rgba(255,255,255,1)"); q.addColorStop(.3,"rgba(160,190,255,.35)"); q.addColorStop(1,"rgba(120,160,255,0)"); g.fillStyle = q; g.fillRect(0,0,n,n); });
  const clouds = Array.from({length: mob ? 14 : 28}, () => { const s = new T.Sprite(new T.SpriteMaterial({map:cloudTex, color:0x0e1627, transparent:true, opacity:.55, depthWrite:false, fog:false})); s.scale.set(60 + Math.random()*50, 30 + Math.random()*20, 1); s.position.set((Math.random()-.5)*110, 12 + Math.random()*12, -Math.random()*110); gS.add(s); return s; });
  const N = mob ? 600 : 1600, rp = new Float32Array(N*6), drops = Array.from({length:N}, () => ({x:(Math.random()-.5)*50, y:Math.random()*30 - 8, z:-Math.random()*60, v:22 + Math.random()*14}));
  const rg = new T.BufferGeometry(); rg.setAttribute("position", new T.BufferAttribute(rp, 3));
  const rain = new T.LineSegments(rg, new T.LineBasicMaterial({color:0x9db8e8, transparent:true, opacity:.32, fog:true})); rain.frustumCulled = false; gS.add(rain);
  S = {T, r, sc, cam, gS, clouds, y0:0, rx0:0, wind:0, mvx:0, mode:"storm", fa:new T.Color(0x070b14), fb:new T.Color(0x35507f), M:null, gM:null, drops, rp, rg, glowTex, bolts:[], lines:[], fl:0, next:0, last:0, lastT:0, mx:0, my:0, cx:0, cy:0, camZ:0, init:0, ref:null, track:null, nm:"", tmp:new T.Vector3(),
       dark:new T.Color(0x070b14), lit:new T.Color(0x35507f), cd:new T.Color(0x0e1627), cl:new T.Color(0x6f94d6), flEl:$("flash"), rm:matchMedia("(prefers-reduced-motion:reduce)").matches};
  addEventListener("pointermove", e => { const nx = e.clientX/innerWidth*2 - 1; S.mvx = Math.max(-.5, Math.min(.5, S.mvx + nx - S.mx)); S.mx = nx; S.my = -(e.clientY/innerHeight*2 - 1); });
  addEventListener("pointerdown", e => { if(sOn && !e.target.closest("button,input")) strike(S.mx, S.my); });
}
function stormLines(){
  if(LR.length) return LR.map(l => ({t:l.t, s:l.s || "♪", m:null}));
  const n = (st && st.dur) || 60000, it = st ? [st.title, st.artist] : ["Waiting for music"], c = Math.max(4, Math.floor(n/15000));
  return Array.from({length:c}, (_, i) => ({t:i*n/c, s:i < it.length ? it[i] : "♪", m:null}));
}
function dropLine(l){ if(!l.m) return; S.sc.remove(l.m); l.m.material.map.dispose(); l.m.material.dispose(); l.m.geometry.dispose(); l.m = null; }
function lineMesh(L, i){
  const T = S.T, c = document.createElement("canvas"); c.width = 1024; c.height = 160; const g = c.getContext("2d");
  const FF = x => "italic 500 " + x + "px Poppins, 'Noto Sans Devanagari', Hind, sans-serif"; let fs = 80; g.font = FF(fs); const w = g.measureText(L.s).width; if(w > 960) fs = Math.floor(fs*960/w);
  g.font = FF(fs); g.textAlign = "center"; g.textBaseline = "middle"; const mp = S.mode === "maple"; g.shadowColor = mp ? "#2a0600" : A1; g.shadowBlur = mp ? 22 : 28; g.fillStyle = "#fff"; g.fillText(L.s, 512, 84); g.fillText(L.s, 512, 84);
  const m = new T.Mesh(new T.PlaneGeometry(9, 9*160/1024), new T.MeshBasicMaterial({map:new T.CanvasTexture(c), transparent:true, depthWrite:false, fog:true})), side = hsh(i) > .5 ? 1 : -1;
  m.scale.setScalar(Math.min(1, 2*8*Math.tan(S.cam.fov*Math.PI/360)*S.cam.aspect*.85/9));
  m.userData = {bx:side*(1.2 + hsh(i+7)*2.6)*Math.min(1, S.cam.aspect), by:(hsh(i+3) - .5)*1.6, ox:0, oy:0};
  m.position.set(m.userData.bx, m.userData.by, -i*SP); m.rotation.y = -side*.12; S.sc.add(m); return m;
}
function strike(nx, ny){
  if(!S) return; if(S.mode === "maple") return gust(nx, ny); const T = S.T, cam = S.cam; let x, z;
  if(nx === undefined){ x = cam.position.x + (Math.random()-.5)*60; z = S.camZ - 16 - Math.random()*60; }
  else { const v = new T.Vector3(nx, ny, .5).unproject(cam).sub(cam.position).normalize(), k = 32/Math.max(.2, -v.z); x = cam.position.x + v.x*k; z = cam.position.z + v.z*k; }
  const mat = new T.LineBasicMaterial({color:0xdce9ff, transparent:true, blending:T.AdditiveBlending, fog:false, depthWrite:false}), grp = new T.Group();
  const path = (x0, y0, z0, y1, w) => { const p = []; let px = x0, py = y0, pz = z0; while(py > y1){ p.push(px, py, pz); py -= 1 + Math.random()*1.6; px += (Math.random()-.5)*w; pz += (Math.random()-.5)*w*.4; } p.push(px, y1, pz); return p; };
  const add = p => { const gm = new T.BufferGeometry(); gm.setAttribute("position", new T.Float32BufferAttribute(p, 3)); grp.add(new T.Line(gm, mat)); };
  const main = path(x, 26, z, -5, 2.6);
  [[0,0],[.16,0],[-.16,0],[0,.16],[.08,.08]].forEach(([a, b]) => add(main.map((v, j) => v + (j%3 === 0 ? a : j%3 === 1 ? b : 0))));
  for(let b = 0; b < 3; b++){ const j = 3*(2 + Math.floor(Math.random()*(main.length/3 - 5))); add(path(main[j], main[j+1], main[j+2], main[j+1] - 8 - Math.random()*6, 3.2)); }
  const sp = new T.Sprite(new T.SpriteMaterial({map:S.glowTex, blending:T.AdditiveBlending, transparent:true, depthWrite:false, fog:false, opacity:.5}));
  sp.scale.set(34, 34, 1); sp.position.set(x, 8, z); grp.add(sp); S.sc.add(grp); S.bolts.push({grp, mat, sp, born:S.lastT, life:.7}); S.fl = 1; S.last = S.lastT;
}
function stormTick(t, beat, play){
  if(!sOn || !S) return;
  const {cam, sc} = S, dt = Math.min(.05, t - (S.lastT || t)); S.lastT = t;
  if(S.ref !== LR || S.track !== trackId || (!LR.length && S.nm !== (st ? st.title : ""))){ S.lines.forEach(dropLine); S.lines = stormLines(); S.ref = LR; S.track = trackId; S.nm = st ? st.title : ""; }
  const L = S.lines, n = L.length, pos = getPos(); let i = -1;
  while(i + 1 < n && L[i+1].t <= pos) i++;
  const t0 = i < 0 ? 0 : L[i].t, t1 = i + 1 < n ? L[i+1].t : Math.max((st && st.dur) || 0, t0 + 6000);
  const fr = Math.min(1, Math.max(0, (pos - t0)/Math.max(1, t1 - t0))), q = Math.min(1, Math.max(0, (fr - .6)/.4)), e = q*q*(3 - 2*q);
  const tz = -i*SP + 8 - e*SP - 1.2*fr*(1 - e);
  if(!S.init){ S.camZ = tz; S.init = 1; }
  S.camZ += (tz - S.camZ)*Math.min(1, dt*5);
  S.cx += (S.mx - S.cx)*Math.min(1, dt*4); S.cy += (S.my - S.cy)*Math.min(1, dt*4);
  const sh = S.rm ? 0 : .012 + S.fl*.05; S.mvx *= .9;
  cam.position.set(S.cx*.9 + Math.sin(t*.3)*.25 + (Math.random()-.5)*sh, S.cy*.4 + S.y0 + (Math.random()-.5)*sh, S.camZ);
  cam.rotation.set(S.cy*.12 + S.rx0, -S.cx*.25, Math.sin(t*.2)*.01);
  const lo = Math.max(0, i - 2), hi = Math.min(n - 1, i + 9);
  for(let k = 0; k < n; k++){
    const l = L[k]; if(k < lo || k > hi){ dropLine(l); continue; }
    if(!l.m) l.m = lineMesh(l, k);
    const m = l.m, u = m.userData, d = S.camZ - m.position.z;
    let a = d < 1.4 ? Math.max(0, (d + .4)/1.8) : 1; a *= Math.min(1, Math.max(0, (46 - d)/16));
    m.material.opacity = a*(k === i ? 1 : .62); m.material.color.setScalar(1 + S.fl*.8);
    S.tmp.set(u.bx, u.by, m.position.z).project(cam);
    let tx = 0, ty = 0;
    if(S.tmp.z < 1){ const dx = S.tmp.x - S.mx, dy = S.tmp.y - S.my, dd = Math.hypot(dx, dy); if(dd < .5){ const f = 1 - dd/.5; tx = dx/(dd + .01)*f*1.2; ty = dy/(dd + .01)*f*1.2; } }
    u.ox += (tx - u.ox)*.12; u.oy += (ty - u.oy)*.12; m.position.x = u.bx + u.ox; m.position.y = u.by + u.oy;
  }
  if(S.mode === "storm") S.clouds.forEach(c => { if(c.position.z > S.camZ + 20 || c.position.z < S.camZ - 140){ c.position.z = S.camZ - 40 - Math.random()*90; c.position.x = (Math.random()-.5)*110; } c.material.color.copy(S.cd).lerp(S.cl, Math.min(1, S.fl)); });
  let mf = 0;
  S.bolts = S.bolts.filter(b => {
    const a = (S.lastT - b.born)/b.life;
    if(a >= 1){ sc.remove(b.grp); b.grp.traverse(o => { if(o.geometry) o.geometry.dispose(); }); b.mat.dispose(); b.sp.material.dispose(); return false; }
    const f = (a < .12 || (a > .2 && a < .3)) ? 1 : Math.max(0, 1 - a)*.6; b.mat.opacity = f; b.sp.material.opacity = f*.5; mf = Math.max(mf, f); return true;
  });
  S.fl = Math.max(S.fl*Math.pow(.015, dt), mf*.9);
  if(S.mode !== "storm"){} else if(t > S.next){ strike(); S.next = t + 2.2 + Math.random()*5.5; }
  else if(play && beat > .97 && t - S.last > 2.4 && Math.random() < .2) strike();
  sc.fog.color.copy(S.fa).lerp(S.fb, Math.min(1, S.fl*.7)); S.flEl.style.opacity = (S.fl*(S.mode === "storm" ? .12 : .2)).toFixed(3);
  const {drops, rp, rg} = S; let k = 0;
  if(S.mode === "maple") mapleStep(t, dt, beat);
  else for(const d of drops){ d.y -= d.v*dt; if(d.y < -8){ d.y = 22; d.x = (Math.random()-.5)*50; } if(d.z > S.camZ + 4) d.z -= 64; else if(d.z < S.camZ - 60) d.z += 64;
    rp[k++] = d.x; rp[k++] = d.y; rp[k++] = d.z; rp[k++] = d.x + .04; rp[k++] = d.y - .9; rp[k++] = d.z + .08; }
  rg.attributes.position.needsUpdate = true; S.r.render(sc, cam);
}

/* ---- maple grove (3D) ---- */
function mapleBuild(){
  const T = THREE, mob = matchMedia("(pointer:coarse)").matches || innerWidth < 700, g = new T.Group(); S.gM = g; S.sc.add(g);
  const mk = (n, f) => { const c = document.createElement("canvas"); c.width = c.height = n; f(c.getContext("2d"), n); return new T.CanvasTexture(c); };
  const leafTex = mk(64, (c, n) => { c.fillStyle = "#fff"; c.beginPath(); for(let k = 0; k < 20; k++){ const a = k*Math.PI/10 - Math.PI/2, rr = k%4 === 0 ? 29 : k%4 === 2 ? 11 : 19; c.lineTo(n/2 + Math.cos(a)*rr, n/2 + Math.sin(a)*rr); } c.closePath(); c.fill(); c.fillRect(n/2 - 1, n/2, 2, 26); });
  const sunTex = mk(256, (c, n) => { const q = c.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2); q.addColorStop(0,"rgba(255,250,225,1)"); q.addColorStop(.12,"rgba(255,220,140,.8)"); q.addColorStop(.4,"rgba(255,150,60,.25)"); q.addColorStop(1,"rgba(255,120,40,0)"); c.fillStyle = q; c.fillRect(0,0,n,n); c.strokeStyle = "rgba(255,240,200,.7)"; c.lineWidth = 2; for(let k = 0; k < 8; k++){ const a = k*Math.PI/4 + .2; c.beginPath(); c.moveTo(n/2,n/2); c.lineTo(n/2 + Math.cos(a)*n/2, n/2 + Math.sin(a)*n/2); c.stroke(); } });
  const rayTex = mk(64, (c, n) => { const q = c.createLinearGradient(0,0,0,n); q.addColorStop(0,"rgba(255,220,150,.9)"); q.addColorStop(1,"rgba(255,160,60,0)"); c.fillStyle = q; c.fillRect(n*.3, 0, n*.4, n); });
  const mossTex = mk(256, (c, n) => { c.fillStyle = "#2b4a18"; c.fillRect(0,0,n,n); for(let i = 0; i < 900; i++){ c.fillStyle = `hsla(${90 + Math.random()*30},${40 + Math.random()*30}%,${18 + Math.random()*20}%,.5)`; c.fillRect(Math.random()*n, Math.random()*n, 2 + Math.random()*4, 2 + Math.random()*4); } for(let i = 0; i < 60; i++){ c.fillStyle = `hsl(${8 + Math.random()*30},85%,${40 + Math.random()*15}%)`; c.fillRect(Math.random()*n, Math.random()*n, 4, 3); } });
  mossTex.wrapS = mossTex.wrapT = T.RepeatWrapping; mossTex.repeat.set(26, 26);
  const ground = new T.Mesh(new T.PlaneGeometry(320, 320), new T.MeshBasicMaterial({map:mossTex, fog:true})); ground.rotation.x = -Math.PI/2; ground.position.y = -4.5; g.add(ground);
  const sun = new T.Sprite(new T.SpriteMaterial({map:sunTex, blending:T.AdditiveBlending, transparent:true, depthWrite:false, fog:false})); sun.scale.set(30, 30, 1); g.add(sun);
  const rays = Array.from({length:4}, (_, k) => { const m = new T.Mesh(new T.PlaneGeometry(3 + k, 34), new T.MeshBasicMaterial({map:rayTex, blending:T.AdditiveBlending, transparent:true, depthWrite:false, fog:false, opacity:.1, side:T.DoubleSide})); g.add(m); return m; });
  const TN = mob ? 6 : 8, GAP = 18, trees = [], bark = new T.MeshBasicMaterial({color:0x1d120d, fog:true});
  const lm = new T.PointsMaterial({size:.85, map:leafTex, vertexColors:true, alphaTest:.4, fog:true, sizeAttenuation:true});
  const pal = [0xc8180c, 0xe8381a, 0xff5a1c, 0xff8a28, 0xd62a10, 0xffb03a], c3 = new T.Color();
  for(let k = 0; k < TN; k++){
    const tg = new T.Group(), rnd = j => hsh(k*131 + j), pos = [], col = [], per = mob ? 140 : 320;
    const put = v => { pos.push(v.x, v.y, v.z); c3.setHex(pal[Math.floor(Math.random()*pal.length)]).multiplyScalar(.75 + Math.random()*.5); col.push(c3.r, c3.g, c3.b); };
    tg.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([new T.Vector3(0,-4.6,0), new T.Vector3(.7,-2.2,.2), new T.Vector3(-.4,.6,-.2), new T.Vector3(.5,3.2,.1), new T.Vector3(0,5.2,0)]), 12, .45, 6), bark));
    for(let b = 0; b < 7; b++){
      const sy = 1.2 + rnd(b)*3.4, ang = Math.PI*(.55 + rnd(b + 20)*.9), dx = Math.cos(ang), dz = Math.sin(ang)*.8;
      const cv = new T.CatmullRomCurve3([new T.Vector3(.2, sy, 0), new T.Vector3(.2 + dx*2, sy + 1.2, dz*2), new T.Vector3(.2 + dx*4.6, sy + 2.4 + rnd(b + 40), dz*4.6), new T.Vector3(.2 + dx*7, sy + 3 + rnd(b + 60)*1.5, dz*7)]);
      tg.add(new T.Mesh(new T.TubeGeometry(cv, 10, .12, 5), bark));
      for(let i = 0; i < per; i++){ const p = cv.getPoint(.35 + Math.random()*.65); put(new T.Vector3(p.x + (Math.random()-.5)*4.8, p.y + (Math.random()-.5)*3.6, p.z + (Math.random()-.5)*4.8)); }
    }
    for(let i = 0; i < (mob ? 180 : 520); i++) put(new T.Vector3(-3 + (Math.random()-.5)*9, 6.5 + Math.random()*3.5, (Math.random()-.5)*8));
    const gm = new T.BufferGeometry(); gm.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); gm.setAttribute("color", new T.Float32BufferAttribute(col, 3));
    tg.add(new T.Points(gm, lm)); g.add(tg); trees.push({g:tg, k});
  }
  const LN = mob ? 260 : 520, lp = new Float32Array(LN*3), lc = new Float32Array(LN*3), lv = Array.from({length:LN}, () => ({vx:0, vy:0, vz:0, vb:.7 + Math.random()*.9, ph:Math.random()*6.3, s:.6 + Math.random()}));
  for(let i = 0; i < LN; i++){ c3.setHex(pal[Math.floor(Math.random()*pal.length)]).multiplyScalar(.9 + Math.random()*.4); lc.set([c3.r, c3.g, c3.b], i*3); }
  const lg = new T.BufferGeometry(); lg.setAttribute("position", new T.BufferAttribute(lp, 3)); lg.setAttribute("color", new T.BufferAttribute(lc, 3));
  const leaves = new T.Points(lg, new T.PointsMaterial({size:.5, map:leafTex, vertexColors:true, alphaTest:.4, fog:true, sizeAttenuation:true})); leaves.frustumCulled = false; g.add(leaves);
  S.M = {sun, rays, ground, mossTex, trees, TN, GAP, lp, lg, lv, LN, init:0};
}
function mapleStep(t, dt, beat){
  const M = S.M, cz = S.camZ, cx = S.cam.position.x, P = M.TN*M.GAP;
  S.wind += (S.mvx*14 - S.wind)*Math.min(1, dt*2.5);
  if(beat > .97) S.fl = Math.max(S.fl, .25);
  M.ground.position.z = cz; M.mossTex.offset.y = -cz/320*26;
  M.trees.forEach(tr => {
    const a = -tr.k*M.GAP, m = Math.floor((cz + 14 - a)/P), side = hsh(tr.k*7 + m*13) > .5 ? 1 : -1;
    tr.g.position.set(side*(4 + hsh(tr.k*5 + m*3)*4), 0, a + P*m); tr.g.scale.x = side; tr.g.rotation.y = (hsh(tr.k + m*17) - .5)*.6;
  });
  M.sun.position.set(cx*.4, 11 + Math.sin(t*.2), cz - 70); M.sun.material.opacity = Math.min(1, .85 + .15*Math.sin(t*.9) + S.fl*.2); M.sun.scale.setScalar(30 + S.fl*8);
  M.rays.forEach((m, k) => { m.position.set(M.sun.position.x + (k - 1.5)*5, 11 - 17, cz - 70); m.rotation.z = (k - 1.5)*.12; m.material.opacity = .07 + .05*Math.sin(t*.5 + k*1.7) + S.fl*.08; });
  const {lp, lv} = M;
  for(let i = 0; i < M.LN; i++){
    const v = lv[i], j = i*3;
    if(!M.init || lp[j+1] < -4.4 || lp[j+2] > cz + 6 || lp[j+2] < cz - 48 || Math.abs(lp[j] - cx) > 18){ lp[j] = cx + (Math.random()-.5)*30; lp[j+1] = M.init ? 12 + Math.random()*4 : -4 + Math.random()*16; lp[j+2] = cz - Math.random()*44; v.vx = v.vz = 0; v.vy = -v.vb; }
    v.ph += dt*(1.5 + v.s); v.vy += (-v.vb - v.vy)*Math.min(1, dt*1.2);
    lp[j] += (Math.sin(v.ph)*.9*v.s + S.wind + v.vx)*dt; lp[j+1] += v.vy*dt; lp[j+2] += (Math.cos(v.ph*.7)*.5 + v.vz)*dt; v.vx *= .98; v.vz *= .98;
  }
  M.init = 1; M.lg.attributes.position.needsUpdate = true;
}
function gust(nx, ny){
  if(!S || !S.M) return; const M = S.M, v3 = S.tmp;
  for(let i = 0; i < M.LN; i++){
    v3.set(M.lp[i*3], M.lp[i*3+1], M.lp[i*3+2]).project(S.cam); if(v3.z > 1) continue;
    const dx = v3.x - nx, dy = v3.y - ny, d = Math.hypot(dx, dy);
    if(d < .5){ const f = 1 - d/.5, l = M.lv[i]; l.vx += dx/(d + .05)*f*6; l.vy += 3.5*f; l.vz -= 1.5*f; }
  }
  S.fl = Math.max(S.fl, .6);
}

/* ---- synced lyrics (LRCLIB) ---- */
let LR = [], li = -1, lyrOn = LS.get("lyr") !== "0";
function setLy(p, c, n){ $("lp").textContent = p; $("lc").textContent = c; $("ln").textContent = n; }
async function ctl(path, method){
  try{
    const r = await fetch("https://api.spotify.com/v1/me/player/" + path, {method, headers:{Authorization:"Bearer " + await ensureToken()}});
    if(r.ok){ $("msg").textContent = ""; clearTimeout(pollT); pollT = setTimeout(poll, 500); }
    else $("msg").textContent = r.status === 403 ? "Playback controls need Spotify Premium." : r.status === 404 ? "No active Spotify device." : "Control failed (" + r.status + ").";
  }catch(e){ $("msg").textContent = "Couldn't reach Spotify."; }
}
const playPause = () => st && st.playing ? ctl("pause", "PUT") : ctl("play", "PUT");
async function loadLyrics(t, a, d){
  LR = []; li = -1; setLy("","",""); const mine = trackId;
  if(!lyrOn || !t) return;
  try{
    const j = await (await fetch("https://lrclib.net/api/search?" + new URLSearchParams({track_name:t, artist_name:a}))).json();
    const c = j.filter(x => x.syncedLyrics), m = c.find(x => Math.abs(x.duration - d/1000) <= 3) || c[0];
    if(!m || trackId !== mine) return;
    LR = m.syncedLyrics.split("\n").map(l => { const k = l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/); return k ? {t:(+k[1]*60 + +k[2])*1000, s:k[3]} : null; }).filter(Boolean);
  }catch(e){}
}
function toggleLyrics(){
  lyrOn = !lyrOn; LS.set("lyr", lyrOn ? "1" : "0"); $("ly").setAttribute("aria-pressed", String(lyrOn)); $("lyr").classList.toggle("off", !lyrOn);
  if(lyrOn && st) loadLyrics(st.title, (st.artist || "").split(",")[0], st.dur); else { LR = []; setLy("","",""); }
  fit();
}

/* ---- ui ---- */
function setTheme(n){
  document.body.dataset.theme = n; LS.set("theme", n);
  $$("[data-t]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.t === n)));
  setTitle(curTitle); fit();
  if(n === "storm" || n === "maple") stormStart(n); else stormStop();
}
let idleT;
function wake(){ document.body.classList.remove("idle"); clearTimeout(idleT); idleT = setTimeout(()=>document.body.classList.add("idle"), 4000); }
async function init(){
  const q = new URLSearchParams(location.search), code = q.get("code");
  $("redir").textContent = REDIRECT;
  if(!document.documentElement.requestFullscreen) $("fs").hidden = true;
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { sizeSky(); stormResize(); setTitle(curTitle); fit(); }, 150); });
  if(matchMedia("(hover:hover) and (pointer:fine)").matches){
    document.body.classList.add("cc"); const c = $("cur"), dot = $("cdot"); let mx = 0, my = 0, x = 0, y = 0;
    addEventListener("mousemove", e => { mx = e.clientX; my = e.clientY; c.classList.add("on"); dot.classList.add("on"); dot.style.transform = `translate(${mx}px,${my}px)`; c.classList.toggle("hv", !!e.target.closest("button,input")); });
    document.addEventListener("mouseleave", () => { c.classList.remove("on"); dot.classList.remove("on"); });
    (function m(){ x += (mx-x)*.6; y += (my-y)*.6; c.style.transform = `translate(${x}px,${y}px)`; requestAnimationFrame(m); })();
  }
  $("go").onclick = login; $("out").onclick = logout; $("who").textContent = displayName(); $("nameInput").value = LS.get("displayName") || ""; updateClock(); setInterval(updateClock, 5000); $("who").onclick = editName;
  $$("[data-t]").forEach(b => b.onclick = () => setTheme(b.dataset.t));
  $("fs").onclick = () => document.fullscreenElement ? document.exitFullscreen() : (document.documentElement.requestFullscreen || (()=>{})).call(document.documentElement);
  document.addEventListener("keydown", e => {
    if(e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if(e.key==="t"){ const o=["crt","star","term","storm","maple"]; setTheme(o[(o.indexOf(document.body.dataset.theme)+1)%5]); }
    if(e.key==="l") toggleLyrics();
    if(e.key==="n") next();
    if(e.key==="p") $("pv").click();
    if(e.key===" " && e.target.tagName !== "BUTTON"){ e.preventDefault(); playPause(); }
  });
  ["mousemove","touchstart","keydown"].forEach(ev => addEventListener(ev, wake, {passive:true}));
  if(q.get("error")){ $("msg").textContent = "Spotify login was cancelled."; history.replaceState({},"",REDIRECT); }
  if(code){
    try{ if(q.get("state") !== LS.get("state")) throw 0; await tokenReq({grant_type:"authorization_code",code,redirect_uri:REDIRECT,code_verifier:LS.get("verifier")||""}); LS.del("verifier"); LS.del("state"); }
    catch(e){ $("msg").textContent = "Login failed. Check the Client ID and Redirect URI."; }
    history.replaceState({},"",REDIRECT);
  }
  if((LS.get("rt") || LS.get("at")) && !(LS.get("sc") || "").includes("modify")){ ["at","rt","exp","sc"].forEach(LS.del); $("msg").textContent = "Added a Next button. Reconnect once to allow it."; }
  if(LS.get("rt") || LS.get("at")){
    $("deck").hidden = false; $("ui").hidden = false;
    $$(".t-art").forEach(i => i.src = BLANK);
    $("nx").onclick = next; $("pv").onclick = () => ctl("previous", "POST"); $("pp").onclick = playPause; $("tr").hidden = false; $("ly").hidden = false; $("ly").onclick = toggleLyrics; $("ly").setAttribute("aria-pressed", String(lyrOn)); $("lyr").classList.toggle("off", !lyrOn); sizeSky();
    { const t0 = LS.get("theme"); setTheme(["crt","star","term","storm","maple"].includes(t0) ? t0 : "crt"); }
    tick(); setInterval(tick, 250); frame(); poll(); wake(); lock();
    addEventListener("click", lock, {once:true});
    document.addEventListener("visibilitychange", () => { if(!document.hidden){ lock(); clearTimeout(pollT); poll(); } });
    if(document.fonts) document.fonts.ready.then(fit);
  } else {
    $("setup").hidden = false;
    if(CLIENT_ID) $("cid").hidden = true; else $("cid").value = LS.get("cid") || ""; $("nameInput").value = LS.get("displayName") || "";
  }
}
init();
