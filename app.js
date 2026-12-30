"use strict";
const $ = (id) => document.getElementById(id);
const LS = { videos:"clickhub_videos", history:"clickhub_history", admin:"clickhub_admin",
  session:"clickhub_admin_session", historian:"clickhub_historian" };
const CATEGORIES = ["All","General","Music","Funny","Education","Islamic","Sports","News","Other"];
let catalog = [], activeCategory = "All", currentVideo = null;

function loadJSON(key, fallback){ try{ const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }catch(e){ return fallback; } }
function saveJSON(key, value){ localStorage.setItem(key, JSON.stringify(value)); }
function esc(s){ return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function toast(text){ const t=$("toast"); t.textContent=text; t.hidden=false; setTimeout(()=>{t.hidden=true;},2600); }
function fmtDate(ts){ try{ return new Date(ts).toLocaleDateString("bn-BD",{day:"numeric",month:"short",year:"numeric"}); }catch(e){ return ""; } }
function fmtSize(n){ if(!n && n!==0) return ""; const u=["B","KB","MB","GB"]; let i=0; while(n>=1024 && i<3){n/=1024;i++;} return n.toFixed(i?1:0)+" "+u[i]; }
async function sha256(text){
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
}

/* ---------- Catalog ---------- */
async function loadCatalog(){
  let remote = [];
  try{
    const res = await fetch("videos.json", {cache:"no-store"});
    if(res.ok){ const data = await res.json(); remote = Array.isArray(data) ? data : (data.videos || []); }
  }catch(e){ /* file:// or offline — local catalog only */ }
  const local = loadJSON(LS.videos, []);
  const seen = new Set(); catalog = [];
  for(const v of [...local, ...remote]){
    if(!v || !v.src || seen.has(v.id)) continue;
    seen.add(v.id); catalog.push(v);
  }
  renderChips(); renderGrid(); renderContinue(); renderMyVideos();
  const params = new URLSearchParams(location.search);
  const vid = params.get("v");
  if(vid){ const v = catalog.find(x=>x.id===vid); if(v) openPlayer(v); }
}
function localVideos(){ return loadJSON(LS.videos, []); }
function addLocalVideo(v){ const list = localVideos(); list.unshift(v); saveJSON(LS.videos, list); }
function removeLocalVideo(id){ saveJSON(LS.videos, localVideos().filter(v=>v.id!==id)); }

function visibleVideos(){
  const q = $("searchInput").value.trim().toLowerCase();
  let list = catalog.filter(v =>
    (activeCategory==="All" || (v.category||"General")===activeCategory) &&
    (!q || (v.title+" "+(v.description||"")+" "+(v.tags||[]).join(" ")).toLowerCase().includes(q)));
  const sort = $("sortSelect").value;
  list.sort((a,b)=>{
    if(sort==="oldest") return (a.createdAt||0)-(b.createdAt||0);
    if(sort==="title") return String(a.title).localeCompare(String(b.title));
    if(sort==="views") return (b.views||0)-(a.views||0);
    return (b.createdAt||0)-(a.createdAt||0);
  });
  return list;
}
function cardHTML(v){
  const thumb = v.thumbnail
    ? `<img src="${esc(v.thumbnail)}" alt="" loading="lazy">`
    : `<span class="initial">${esc((v.title||"C").trim().charAt(0).toUpperCase())}</span>`;
  return `<button class="card" type="button" data-video-id="${esc(v.id)}">
    <span class="thumb">${thumb}<span class="play">▶</span></span>
    <span class="cardbody"><h3>${esc(v.title)}</h3>
    <p class="cardmeta">${esc(v.category||"General")} • ${fmtDate(v.createdAt)}${v.views?` • ${v.views} views`:""}</p></span>
  </button>`;
}
function bindCards(container){
  container.querySelectorAll("[data-video-id]").forEach(el=>{
    el.addEventListener("click",()=>{
      const v = catalog.find(x=>x.id===el.dataset.videoId);
      if(v) openPlayer(v);
    });
  });
}
function renderChips(){
  $("categoryChips").innerHTML = CATEGORIES.map(c =>
    `<button type="button" class="chip${c===activeCategory?" active":""}" data-cat="${c}">${c}</button>`).join("");
  $("categoryChips").querySelectorAll("[data-cat]").forEach(el=>{
    el.addEventListener("click",()=>{ activeCategory = el.dataset.cat; renderChips(); renderGrid(); });
  });
}
function renderGrid(){
  const list = visibleVideos();
  $("videoGrid").innerHTML = list.map(cardHTML).join("");
  $("emptyState").hidden = list.length > 0;
  $("gridTitle").textContent = activeCategory==="All" ? "সব video" : activeCategory + " video";
  bindCards($("videoGrid"));
}
function renderContinue(){
  const history = loadJSON(LS.history, []);
  const items = history.map(h=>catalog.find(v=>v.id===h.id)).filter(Boolean).slice(0,12);
  $("continueSection").hidden = items.length === 0;
  $("continueRow").innerHTML = items.map(cardHTML).join("");
  bindCards($("continueRow"));
}

/* ---------- Player ---------- */
function openPlayer(v){
  currentVideo = v;
  const video = $("playerVideo");
  video.src = v.src;
  $("playerTitle").textContent = v.title;
  $("playerDesc").textContent = v.description || "";
  $("playerMeta").textContent = [v.category||"General", fmtDate(v.createdAt),
    (v.tags||[]).map(t=>"#"+t).join(" ")].filter(Boolean).join(" • ");
  $("playerModal").hidden = false;
  document.body.style.overflow = "hidden";
  v.views = (v.views||0) + 1;
  const local = localVideos(); const lv = local.find(x=>x.id===v.id);
  if(lv){ lv.views = v.views; saveJSON(LS.videos, local); }
  const prev = loadJSON(LS.history, []).find(h=>h.id===v.id);
  const saved = prev ? {position: prev.position || 0} : null;
  let history = loadJSON(LS.history, []).filter(h=>h.id!==v.id);
  history.unshift({id:v.id, at:Date.now(), position: saved ? saved.position : 0});
  saveJSON(LS.history, history.slice(0,50));
  video.addEventListener("loadedmetadata", function resume(){
    video.removeEventListener("loadedmetadata", resume);
    if(saved && saved.position > 5 && saved.position < video.duration - 10) video.currentTime = saved.position;
  });
  video.play().catch(()=>{});
  const related = catalog.filter(x=>x.id!==v.id).slice(0,10);
  $("relatedRow").innerHTML = related.length ? related.map(cardHTML).join("") : "<p class='note'>আর কোনো video নেই।</p>";
  bindCards($("relatedRow"));
  renderGrid(); renderContinue();
}
function closePlayer(){
  const video = $("playerVideo");
  if(currentVideo && video.currentTime > 0){
    let history = loadJSON(LS.history, []);
    const h = history.find(x=>x.id===currentVideo.id);
    if(h){ h.position = Math.floor(video.currentTime); saveJSON(LS.history, history); }
  }
  video.pause(); video.removeAttribute("src"); video.load();
  $("playerModal").hidden = true;
  document.body.style.overflow = "";
  currentVideo = null;
}
$("playerClose").addEventListener("click", closePlayer);
$("playerModal").addEventListener("click", e=>{ if(e.target.id==="playerModal") closePlayer(); });
$("shareBtn").addEventListener("click", async ()=>{
  if(!currentVideo) return;
  const url = location.origin + location.pathname + "?v=" + encodeURIComponent(currentVideo.id);
  try{
    if(navigator.share){ await navigator.share({title:currentVideo.title, url}); }
    else{ await navigator.clipboard.writeText(url); toast("Link copy হয়ে গেছে ✓"); }
  }catch(e){ toast(url); }
});
$("searchInput").addEventListener("input", renderGrid);
$("sortSelect").addEventListener("change", renderGrid);
$("clearHistoryBtn").addEventListener("click", ()=>{ localStorage.removeItem(LS.history); renderContinue(); toast("History মুছে গেছে"); });
$("logoHome").addEventListener("click", e=>{ e.preventDefault(); activeCategory="All"; $("searchInput").value=""; renderChips(); renderGrid(); window.scrollTo({top:0,behavior:"smooth"}); });
document.addEventListener("keydown", e=>{ if(e.key==="Escape"){ closePlayer(); $("loginModal").hidden=true; } });

/* ---------- Admin auth (frontend gate, hashed in localStorage) ---------- */
function adminRecord(){ return loadJSON(LS.admin, null); }
function isLoggedIn(){ return sessionStorage.getItem(LS.session) === "1" && !!adminRecord(); }
function refreshAdminUI(){
  const logged = isLoggedIn();
  $("adminPanel").hidden = !logged;
  $("adminDot").hidden = !logged;
  if(logged){ renderMyVideos(); loadHistorianSettings(); }
}
$("adminIconBtn").addEventListener("click", ()=>{
  if(isLoggedIn()){
    $("adminPanel").hidden = false;
    $("adminPanel").scrollIntoView({behavior:"smooth"});
    return;
  }
  const rec = adminRecord();
  $("loginTitle").textContent = rec ? "Admin login" : "প্রথমবার admin setup";
  $("loginHint").textContent = rec
    ? "Admin ID আর password দিয়ে login করুন।"
    : "প্রথমবার নিজের admin ID আর password set করুন — পরেরবার থেকে এইটা দিয়েই login হবে। Password শুধু এই browserএ hash হয়ে থাকবে।";
  $("loginPass2Wrap").hidden = !!rec;
  $("loginSubmit").textContent = rec ? "Login" : "Setup করে login করুন";
  $("loginMsg").textContent = "";
  if(rec) $("loginId").value = rec.id;
  $("loginModal").hidden = false;
  $("loginPass").focus();
});
$("loginClose").addEventListener("click", ()=>{ $("loginModal").hidden = true; });
$("loginForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const id = $("loginId").value.trim(), pass = $("loginPass").value;
  const msg = $("loginMsg"); msg.className = "msg err";
  if(!id || pass.length < 6){ msg.textContent = "Admin ID দিন, password কমপক্ষে ৬ অক্ষর।"; return; }
  const rec = adminRecord();
  if(!rec){
    if(pass !== $("loginPass2").value){ msg.textContent = "দুইবার password মিলছে না।"; return; }
    saveJSON(LS.admin, { id, hash: await sha256(id + ":" + pass) });
  }else{
    if(id !== rec.id || (await sha256(id + ":" + pass)) !== rec.hash){
      msg.textContent = "Admin ID বা password ভুল। আবার চেষ্টা করুন।"; return;
    }
  }
  sessionStorage.setItem(LS.session, "1");
  $("loginModal").hidden = true; $("loginPass").value = ""; $("loginPass2").value = "";
  refreshAdminUI();
  toast("Admin login হয়ে গেছে ✓");
  $("adminPanel").scrollIntoView({behavior:"smooth"});
});
$("logoutBtn").addEventListener("click", ()=>{
  sessionStorage.removeItem(LS.session); refreshAdminUI(); toast("Logout হয়ে গেছে");
});
document.querySelectorAll(".tab").forEach(tab=>{
  tab.addEventListener("click", ()=>{
    document.querySelectorAll(".tab").forEach(t=>t.classList.toggle("active", t===tab));
    ["upload","historian","myvideos","settings"].forEach(name=>{
      $("tab-"+name).hidden = name !== tab.dataset.tab;
    });
  });
});
$("changePassForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const id = $("newAdminId").value.trim(), pass = $("newAdminPass").value;
  const msg = $("settingsMsg");
  if(!id || pass.length < 6){ msg.className="msg err"; msg.textContent="নতুন ID দিন, password কমপক্ষে ৬ অক্ষর।"; return; }
  saveJSON(LS.admin, { id, hash: await sha256(id + ":" + pass) });
  msg.className="msg ok"; msg.textContent="Admin ID/password বদলে গেছে ✓ পরের loginএ নতুনটা লাগবে।";
  $("newAdminPass").value = "";
});

/* ---------- Historian ---------- */
const HISTORIAN_PUBLIC_URL = "https://historian-production-f18cb34b.up.railway.app";
function historianSettings(){ const s = loadJSON(LS.historian, {url:"", key:""}); if(!s.url) s.url = HISTORIAN_PUBLIC_URL; return s; }
function loadHistorianSettings(){
  const s = historianSettings();
  $("histUrl").value = s.url || "";
  $("histKey").value = s.key || "";
  const rec = adminRecord(); if(rec) $("newAdminId").value = rec.id;
}
function histBase(){ return (historianSettings().url || "").replace(/\/+$/,""); }
async function histFetch(path, options = {}){
  const s = historianSettings();
  if(!s.url) throw new Error("আগে Historian base URL বসান।");
  const headers = Object.assign({}, options.headers || {});
  if(s.key) headers["X-API-Key"] = s.key;
  let res;
  try{ res = await fetch(histBase() + path, Object.assign({}, options, {headers})); }
  catch(e){
    throw new Error("Historian serverএ পৌঁছানো যাচ্ছে না। Phone চালু আছে তো? Historian appএ local server ▶ চালু করে একই Wi-Fiতে আছেন তো? Public সবার জন্য deployed public Historian URL লাগবে।");
  }
  let data = null; try{ data = await res.json(); }catch(e){}
  if(!res.ok) throw new Error((data && data.error) || ("Historian error: " + res.status));
  return data;
}
$("historianForm").addEventListener("submit", (e)=>{
  e.preventDefault();
  saveJSON(LS.historian, { url: $("histUrl").value.trim(), key: $("histKey").value.trim() });
  const msg = $("histMsg"); msg.className="msg ok";
  msg.textContent = "Save হয়ে গেছে ✓ (শুধু এই browserএ, GitHub repoতে না)";
});
$("histClearBtn").addEventListener("click", ()=>{
  saveJSON(LS.historian, {url: $("histUrl").value.trim(), key:""});
  $("histKey").value = "";
  const msg = $("histMsg"); msg.className="msg ok"; msg.textContent="API key মুছে গেছে।";
});
$("histTestBtn").addEventListener("click", async ()=>{
  saveJSON(LS.historian, { url: $("histUrl").value.trim(), key: $("histKey").value.trim() });
  const msg = $("histMsg"); msg.className="msg"; msg.textContent="Test হচ্ছে…";
  try{
    await histFetch("/health");
    msg.className="msg ok"; msg.textContent="✓ Historian connected! Server ready আছে।";
  }catch(err){ msg.className="msg err"; msg.textContent = "✗ " + err.message; }
});
$("histListBtn").addEventListener("click", async ()=>{
  const box = $("histFiles"); box.innerHTML = "<p class='note'>Loading…</p>";
  try{
    const q = encodeURIComponent($("histSearch").value.trim());
    const data = await histFetch("/api/files?q=" + q + "&limit=100");
    const files = data.files || data || [];
    if(!files.length){ box.innerHTML = "<p class='note'>কোনো file পাওয়া যায়নি।</p>"; return; }
    box.innerHTML = files.map(f=>`
      <div class="fileitem">
        <div><strong>${esc(f.name)}</strong><small>${fmtSize(f.size)} • ${esc(f.mime||"")}</small></div>
        <button class="btn" type="button" data-import="${esc(f.id)}">Video হিসেবে যোগ করুন</button>
      </div>`).join("");
    box.querySelectorAll("[data-import]").forEach(btn=>{
      btn.addEventListener("click", ()=>{
        const f = files.find(x=>x.id===btn.dataset.import);
        if(!f) return;
        const src = f.public_url
          ? (f.public_url.startsWith("http") ? f.public_url : histBase() + f.public_url)
          : histBase() + "/api/files/" + f.id + "/download";
        const title = f.name.replace(/\.[^.]+$/,"").replace(/[-_]+/g," ");
        addLocalVideo({ id:"h_"+f.id, title, description:"", category:"General", tags:[],
          src, historianId:f.id, size:f.size, createdAt:Date.now(), views:0 });
        loadCatalog(); toast("Video যোগ হয়ে গেছে ✓");
      });
    });
  }catch(err){ box.innerHTML = "<p class='msg err'>✗ " + esc(err.message) + "</p>"; }
});

async function historianUpload(file, onProgress){
  const CHUNK = 47185920; // 45 MiB
  if(file.size <= CHUNK){
    onProgress(10, "Historianএ upload হচ্ছে…");
    const form = new FormData(); form.append("file", file);
    const data = await histFetch("/api/files", {method:"POST", body:form});
    onProgress(100, "Upload শেষ ✓");
    return data;
  }
  const init = await histFetch("/api/uploads/init", {
    method:"POST", headers:{"Content-Type":"application/json"},
    body: JSON.stringify({name:file.name, size:file.size, mime:file.type||"video/mp4", chunk_size:CHUNK})
  });
  const total = init.chunk_count;
  const received = new Set(init.received || []);
  for(let n=0; n<total; n++){
    if(received.has(n)) continue;
    const blob = file.slice(n*CHUNK, Math.min(file.size,(n+1)*CHUNK));
    let lastErr = null;
    for(let attempt=0; attempt<3; attempt++){
      try{
        await histFetch(`/api/uploads/${init.upload_id}/chunk/${n}`, {method:"PUT", body:blob});
        lastErr = null; break;
      }catch(err){ lastErr = err; }
    }
    if(lastErr) throw lastErr;
    onProgress(Math.round(((n+1)/total)*95), `Chunk ${n+1}/${total} upload হয়েছে…`);
  }
  const data = await histFetch(`/api/uploads/${init.upload_id}/complete`, {method:"POST"});
  onProgress(100, "Upload শেষ ✓");
  return data;
}

/* ---------- Upload form ---------- */
let thumbDataUrl = "";
$("upThumb").addEventListener("change", ()=>{
  const f = $("upThumb").files[0]; thumbDataUrl = "";
  $("thumbPreview").hidden = true;
  if(!f) return;
  if(f.size > 600*1024){ toast("Thumbnail 600KBএর ছোট দিন"); return; }
  const reader = new FileReader();
  reader.onload = ()=>{ thumbDataUrl = reader.result; $("thumbPreview").src = thumbDataUrl; $("thumbPreview").hidden = false; };
  reader.readAsDataURL(f);
});
$("upFile").addEventListener("change", ()=>{
  const f = $("upFile").files[0];
  if(f && !$("upTitle").value.trim())
    $("upTitle").value = f.name.replace(/\.[^.]+$/,"").replace(/[-_]+/g," ");
});
$("uploadForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const msg = $("uploadMsg"); msg.className = "msg";
  const title = $("upTitle").value.trim();
  const file = $("upFile").files[0];
  const url = $("upUrl").value.trim();
  if(!title){ msg.className="msg err"; msg.textContent="Title লিখুন।"; return; }
  if(!file && !url){ msg.className="msg err"; msg.textContent="Video file select করুন অথবা direct video URL দিন।"; return; }
  const base = {
    id: "v_" + Date.now().toString(36),
    title, description: $("upDesc").value.trim(),
    category: $("upCategory").value,
    tags: $("upTags").value.split(",").map(t=>t.trim()).filter(Boolean),
    thumbnail: thumbDataUrl || "", createdAt: Date.now(), views: 0
  };
  try{
    if(file){
      const s = historianSettings();
      if(!s.url || !s.key){
        msg.className="msg err";
        msg.textContent="File uploadএর জন্য আগে Historian tabএ base URL + API key বসিয়ে test করুন। অথবা full ClickHub platformএ upload করুন — ওখানে platform storageএ সবার জন্য চলবে।";
        return;
      }
      $("uploadProgressWrap").hidden = false;
      const data = await historianUpload(file, (pct, text)=>{
        $("uploadProgressBar").style.width = pct + "%";
        $("uploadProgressText").textContent = text;
      });
      base.src = data.public_url
        ? (data.public_url.startsWith("http") ? data.public_url : histBase() + data.public_url)
        : histBase() + (data.download_url || ("/api/files/" + data.id + "/download"));
      base.historianId = data.id; base.size = data.size;
    }else{
      base.src = url;
    }
    addLocalVideo(base);
    msg.className="msg ok";
    msg.textContent="✓ Video যোগ হয়ে গেছে! এখন সবাই দেখতে পারবে" +
      (base.historianId ? " (Historian link চললে)।" : "।");
    e.target.reset(); thumbDataUrl=""; $("thumbPreview").hidden=true;
    $("uploadProgressWrap").hidden = true;
    loadCatalog();
  }catch(err){
    $("uploadProgressWrap").hidden = true;
    msg.className="msg err"; msg.textContent="✗ " + err.message;
  }
});

/* ---------- My videos / export ---------- */
function renderMyVideos(){
  const box = $("myVideoList"); if(!box) return;
  const list = localVideos();
  if(!list.length){ box.innerHTML = "<p class='note'>এই browser থেকে এখনো কোনো video যোগ হয়নি।</p>"; return; }
  box.innerHTML = list.map(v=>`
    <div class="myitem">
      <div><strong>${esc(v.title)}</strong>
      <small>${esc(v.category||"General")} • ${fmtDate(v.createdAt)}${v.size?" • "+fmtSize(v.size):""}${v.historianId?" • Historian":""}</small></div>
      <span class="btnrow">
        <button class="btn" type="button" data-play="${esc(v.id)}">▶ দেখুন</button>
        <button class="btn ghost" type="button" data-del="${esc(v.id)}">Delete</button>
      </span>
    </div>`).join("");
  box.querySelectorAll("[data-play]").forEach(b=>b.addEventListener("click",()=>{
    const v = catalog.find(x=>x.id===b.dataset.play); if(v) openPlayer(v);
  }));
  box.querySelectorAll("[data-del]").forEach(b=>b.addEventListener("click", async ()=>{
    const v = localVideos().find(x=>x.id===b.dataset.del);
    if(!confirm("এই videoটা delete করবেন?")) return;
    if(v && v.historianId && historianSettings().url){
      try{ await histFetch("/api/files/" + v.historianId, {method:"DELETE"}); }
      catch(err){ toast("Historian থেকে delete হয়নি: " + err.message); }
    }
    removeLocalVideo(b.dataset.del);
    loadCatalog(); toast("Video delete হয়ে গেছে");
  }));
}
$("exportCatalogBtn").addEventListener("click", ()=>{
  const blob = new Blob([JSON.stringify({videos: localVideos()}, null, 2)], {type:"application/json"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "videos.json"; a.click();
  URL.revokeObjectURL(a.href);
  toast("videos.json download হয়ে গেছে");
});

loadCatalog();
refreshAdminUI();
