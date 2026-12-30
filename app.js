"use strict";
/* ClickHub — নিজের storage: video file browser-এর IndexedDB-তে থাকে,
   catalog/history/admin localStorage-এ। কোনো বাইরের service লাগে না। */
const $ = (id) => document.getElementById(id);
const LS = { videos:"clickhub_videos", history:"clickhub_history", admin:"clickhub_admin",
  session:"clickhub_admin_session", github:"clickhub_github",
  historian:"clickhub_historian", stories:"clickhub_stories" };
const GH_MAX_BYTES = 95 * 1024 * 1024; // GitHub Contents API practical limit
const CATEGORIES = ["All","General","Music","Funny","Education","Islamic","Sports","News","Other"];
let catalog = [], activeCategory = "All", currentVideo = null, editingId = null;
const blobUrls = new Map(); // video id -> object URL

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

/* ---------- ClickHub storage (IndexedDB) ---------- */
const DB_NAME = "clickhub-storage", DB_STORE = "videos";
let dbPromise = null;
function openDB(){
  if(dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject)=>{
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = ()=>{ req.result.createObjectStore(DB_STORE, {keyPath:"id"}); };
    req.onsuccess = ()=>resolve(req.result);
    req.onerror = ()=>reject(req.error || new Error("Storage খোলা যাচ্ছে না"));
  });
  return dbPromise;
}
function idbTx(mode, run){
  return openDB().then(db => new Promise((resolve, reject)=>{
    const tx = db.transaction(DB_STORE, mode);
    const req = run(tx.objectStore(DB_STORE));
    tx.oncomplete = ()=>resolve(req ? req.result : undefined);
    tx.onerror = ()=>reject(tx.error || new Error("Storage error"));
    tx.onabort = ()=>reject(tx.error || new Error("Storage error"));
  }));
}
const storePut = (record) => idbTx("readwrite", s => s.put(record));
const storeGet = (id) => idbTx("readonly", s => s.get(id));
const storeDelete = (id) => idbTx("readwrite", s => s.delete(id));
const storeAll = () => idbTx("readonly", s => s.getAll());

async function saveVideoFile(id, file, onProgress){
  /* টুকরো টুকরো পড়ে progress দেখিয়ে storage-এ রাখা হয় */
  const CHUNK = 8 * 1024 * 1024, parts = [];
  for(let off = 0; off < file.size; off += CHUNK){
    parts.push(await file.slice(off, Math.min(file.size, off + CHUNK)).arrayBuffer());
    onProgress(Math.min(90, Math.round(((off + CHUNK) / file.size) * 90)),
      "Storageএ save হচ্ছে… " + fmtSize(Math.min(file.size, off + CHUNK)) + " / " + fmtSize(file.size));
  }
  const blob = new Blob(parts, {type: file.type || "video/mp4"});
  try{
    await storePut({id, blob, name:file.name, type:blob.type, size:file.size, addedAt:Date.now()});
  }catch(err){
    if(err && (err.name === "QuotaExceededError" || /quota/i.test(err.message || "")))
      throw new Error("এই deviceএর storage ভরে গেছে। পুরোনো video delete করে জায়গা খালি করুন, তারপর আবার upload করুন।");
    throw err;
  }
  if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(()=>{});
  onProgress(100, "Upload শেষ ✓");
}
async function videoSrc(v){
  /* এই deviceএ file থাকলে সঙ্গে সঙ্গে সেটাই চলবে (Pages rebuildএর অপেক্ষা ছাড়া) */
  if(blobUrls.has(v.id)) return blobUrls.get(v.id);
  try{
    const rec = await storeGet(v.id);
    if(rec && rec.blob){
      const url = URL.createObjectURL(rec.blob);
      blobUrls.set(v.id, url);
      return url;
    }
  }catch(e){}
  return v.src || "";
}
function youtubeId(url){
  const m = String(url || "").match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : "";
}
async function refreshStorageUsage(){
  const el = $("storageText"); if(!el) return;
  let stored = [], total = 0;
  try{ stored = await storeAll(); total = stored.reduce((sum,r)=>sum+(r.size||0),0); }catch(e){}
  let text = stored.length + "টা video • মোট " + fmtSize(total);
  let pct = 0;
  try{
    if(navigator.storage && navigator.storage.estimate){
      const est = await navigator.storage.estimate();
      if(est.quota){
        text += " • browser storage ব্যবহার " + fmtSize(est.usage||0) + " / " + fmtSize(est.quota);
        pct = Math.min(100, Math.round(((est.usage||0) / est.quota) * 100));
      }
    }
  }catch(e){}
  el.textContent = text +
    (historianConnected() ? " • 🗄 Historian connected" : " • Historian connect করা নেই") +
    (githubConnected() ? " • 🌐 GitHub connected (public তালিকা)" : " • GitHub connect করা নেই");
  $("storageBar").style.width = pct + "%";
}

/* ---------- GitHub free public storage (repo = storage) ---------- */
function githubSettings(){
  return loadJSON(LS.github, {token:"", owner:"mdtamimhasan4375-prog", repo:"clickhub", branch:"main"});
}
function githubConnected(){ const s = githubSettings(); return !!(s.token && s.owner && s.repo); }
async function ghApi(path, options = {}){
  const s = githubSettings();
  const headers = Object.assign({
    "Authorization": "Bearer " + s.token,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  }, options.headers || {});
  let res;
  try{ res = await fetch("https://api.github.com" + path, Object.assign({}, options, {headers})); }
  catch(e){ throw new Error("GitHubএ পৌঁছানো যাচ্ছে না — internet connection check করুন।"); }
  let data = null; try{ data = await res.json(); }catch(e){}
  if(!res.ok){
    const err = new Error(
      res.status === 401 ? "GitHub tokenটা কাজ করছে না — নতুন token বানিয়ে আবার connect করুন।" :
      res.status === 403 ? "Tokenএর permission নেই — Contents: Read and write দিয়ে token বানান।" :
      res.status === 404 ? "Repo পাওয়া যাচ্ছে না — username/repository নাম আর tokenএর repository access check করুন।" :
      res.status === 409 ? "Catalog বদলে গেছে, আবার চেষ্টা হচ্ছে…" :
      res.status === 422 ? "GitHub fileটা নেয়নি — fileটা হয়তো বেশি বড়, ছোট করে আবার চেষ্টা করুন।" :
      "GitHub error: " + res.status + (data && data.message ? " (" + data.message + ")" : ""));
    err.status = res.status;
    throw err;
  }
  return data;
}
function ghRepoPath(suffix){
  const s = githubSettings();
  return "/repos/" + encodeURIComponent(s.owner) + "/" + encodeURIComponent(s.repo) + suffix;
}
function bufferToBase64(buffer, onProgress){
  const bytes = new Uint8Array(buffer), CHUNK = 0x8000;
  let binary = "";
  for(let i = 0; i < bytes.length; i += CHUNK){
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    if(onProgress) onProgress(Math.round(((i + CHUNK) / bytes.length) * 100));
  }
  return btoa(binary);
}
function base64ToText(b64){
  const binary = atob(String(b64 || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for(let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
function textToBase64(text){
  const bytes = new TextEncoder().encode(text);
  return bufferToBase64(bytes.buffer);
}
async function ghGetFile(path){
  try{
    const data = await ghApi(ghRepoPath("/contents/" + path.split("/").map(encodeURIComponent).join("/")));
    return {sha: data.sha, text: base64ToText(data.content)};
  }catch(err){
    if(err.status === 404) return null;
    throw err;
  }
}
async function ghPutFile(path, base64, message, sha){
  const s = githubSettings();
  const body = {message, content: base64, branch: s.branch || "main"};
  if(sha) body.sha = sha;
  return ghApi(ghRepoPath("/contents/" + path.split("/").map(encodeURIComponent).join("/")), {
    method: "PUT",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(body)
  });
}
function publicEntry(v){
  const out = {id:v.id, title:v.title, description:v.description||"", category:v.category||"General",
    tags:v.tags||[], thumbnail:v.thumbnail||"", createdAt:v.createdAt, views:v.views||0,
    storage:v.storage, src:v.src||""};
  if(v.repoPath) out.repoPath = v.repoPath;
  if(v.historianId) out.historianId = v.historianId;
  if(v.thumbHistorianId) out.thumbHistorianId = v.thumbHistorianId;
  if(v.size) out.size = v.size;
  return out;
}
async function ghUpdateJsonFile(path, key, mutator){
  for(let attempt = 0; attempt < 2; attempt++){
    const current = await ghGetFile(path);
    let items = [];
    if(current && current.text){
      try{ const parsed = JSON.parse(current.text); items = Array.isArray(parsed) ? parsed : (parsed[key] || []); }catch(e){}
    }
    items = mutator(items.slice());
    try{
      await ghPutFile(path,
        textToBase64(JSON.stringify({[key]: items}, null, 2)),
        "Update ClickHub " + key, current ? current.sha : undefined);
      return items;
    }catch(err){
      if(err.status === 409 && attempt === 0) continue; // অন্য কেউ বদলেছে — fresh sha নিয়ে আবার
      throw err;
    }
  }
}
function ghUpdateCatalog(mutator){ return ghUpdateJsonFile("videos.json", "videos", mutator); }
function safeFileName(name){
  return String(name || "video.mp4").replace(/[^\w.\-]+/g, "-").replace(/^-+|-+$/g, "") || "video.mp4";
}
async function publishToGitHub(entry, fileBlob, fileName, onProgress){
  if(fileBlob.size > GH_MAX_BYTES)
    throw new Error("Videoটা " + fmtSize(fileBlob.size) + " — GitHubএ সর্বোচ্চ 95MB পর্যন্ত upload হয়। Videoটা compress করে ছোট করুন, অথবা YouTube link দিয়ে যোগ করুন।");
  const repoPath = "videos/" + entry.id + "-" + safeFileName(fileName);
  onProgress(15, "GitHubএ upload হচ্ছে… (" + fmtSize(fileBlob.size) + ")");
  const buffer = await fileBlob.arrayBuffer();
  const base64 = bufferToBase64(buffer, pct =>
    onProgress(15 + Math.round(pct * 0.5), "GitHubএ upload হচ্ছে…"));
  await ghPutFile(repoPath, base64, "Add video: " + entry.title);
  entry.storage = "github"; entry.repoPath = repoPath; entry.src = repoPath;
  if(entry.thumbnail && entry.thumbnail.startsWith("data:")){
    try{
      onProgress(78, "Thumbnail upload হচ্ছে…");
      const thumbPath = "thumbs/" + entry.id + ".jpg";
      await ghPutFile(thumbPath, entry.thumbnail.split(",")[1] || "", "Add thumbnail: " + entry.title);
      entry.thumbnail = thumbPath;
    }catch(e){ entry.thumbnail = ""; }
  }
  onProgress(88, "Catalog update হচ্ছে…");
  await ghUpdateCatalog(videos => [publicEntry(entry), ...videos.filter(v => v.id !== entry.id)]);
  onProgress(100, "Public হয়ে গেছে ✓ Website update হতে ~১ মিনিট লাগতে পারে।");
  return entry;
}
async function ghDeleteVideo(entry){
  if(entry.repoPath){
    const current = await ghGetFile(entry.repoPath);
    if(current){
      const s = githubSettings();
      await ghApi(ghRepoPath("/contents/" + entry.repoPath.split("/").map(encodeURIComponent).join("/")), {
        method: "DELETE",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({message: "Delete video: " + entry.title, sha: current.sha, branch: s.branch || "main"})
      });
    }
  }
  await ghUpdateCatalog(videos => videos.filter(v => v.id !== entry.id));
}
function loadGitHubSettings(){
  const s = githubSettings();
  $("ghToken").value = s.token || "";
  $("ghOwner").value = s.owner || "";
  $("ghRepo").value = s.repo || "";
  const msg = $("ghMsg");
  if(githubConnected()){ msg.className = "msg ok"; msg.textContent = "✓ GitHub connected — upload সরাসরি public হবে।"; }
}
function saveGitHubSettings(){
  saveJSON(LS.github, {
    token: $("ghToken").value.trim(),
    owner: $("ghOwner").value.trim() || "mdtamimhasan4375-prog",
    repo: $("ghRepo").value.trim() || "clickhub",
    branch: "main"
  });
}
async function testGitHub(){
  saveGitHubSettings();
  const msg = $("ghMsg"); msg.className = "msg"; msg.textContent = "Test হচ্ছে…";
  if(!githubConnected()){ msg.className="msg err"; msg.textContent="আগে tokenটা বসান।"; return false; }
  try{
    const repo = await ghApi(ghRepoPath(""));
    if(repo.permissions && repo.permissions.push === false)
      throw new Error("এই token দিয়ে repoতে লেখা যাবে না — Contents: Read and write permission দিন।");
    msg.className = "msg ok";
    msg.textContent = "✓ Connected! এখন upload করলেই video সবার জন্য public হয়ে যাবে।";
    refreshStorageUsage();
    return true;
  }catch(err){ msg.className = "msg err"; msg.textContent = "✗ " + err.message; return false; }
}


/* ---------- Historian storage (key শুধু এই browserএ) ---------- */
const HIST_DEFAULT_URL = "https://historian-production-f18cb34b.up.railway.app";
const HIST_SINGLE_MAX = 40 * 1024 * 1024; // এর বড় হলে chunked
function historianSettings(){
  return loadJSON(LS.historian, {baseUrl:HIST_DEFAULT_URL, apiKey:""});
}
function historianConnected(){ const s = historianSettings(); return !!(s.baseUrl && s.apiKey); }
function histBase(){ return String(historianSettings().baseUrl || HIST_DEFAULT_URL).replace(/\/+$/,""); }
async function histApi(path, options = {}){
  const s = historianSettings();
  const headers = Object.assign({"X-API-Key": s.apiKey}, options.headers || {});
  let res;
  try{ res = await fetch(histBase() + path, Object.assign({}, options, {headers})); }
  catch(e){ throw new Error("Historian serverএ পৌঁছানো যাচ্ছে না — internet connection আর base URL check করুন।"); }
  let data = null; try{ data = await res.json(); }catch(e){}
  if(!res.ok){
    const apiErr = data && data.error ? String(data.error) : "";
    const err = new Error(
      res.status === 401 || res.status === 403 ? "Historian API keyটা কাজ করছে না — ঠিক keyটা বসিয়ে আবার connect করুন।" :
      res.status === 404 ? "Historianএ fileটা পাওয়া যাচ্ছে না।" :
      res.status === 413 ? "Fileটা Historianএর সীমার চেয়ে বড় (একবারে প্রায় 50MB, মোট প্রায় 400MB)। ছোট করে আবার চেষ্টা করুন।" + (apiErr ? " (" + apiErr + ")" : "") :
      "Historian error: " + res.status + (apiErr ? " (" + apiErr + ")" : ""));
    err.status = res.status;
    throw err;
  }
  return data;
}
async function histMakePublic(fileId){
  return histApi("/api/files/" + encodeURIComponent(fileId), {
    method: "PATCH",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({public: true})
  });
}
async function histUpload(blob, fileName, mime, onProgress){
  /* ছোট file: একবারে public=1 দিয়ে; বড় file: chunked, শেষে public */
  const progress = onProgress || (()=>{});
  if(blob.size <= HIST_SINGLE_MAX){
    progress(20, "Historian storageএ upload হচ্ছে… (" + fmtSize(blob.size) + ")");
    const form = new FormData();
    form.append("file", blob, fileName);
    form.append("public", "1");
    const data = await histApi("/api/files", {method: "POST", body: form});
    progress(90, "Historianএ save হয়ে গেছে…");
    return data;
  }
  progress(5, "বড় file — টুকরো টুকরো করে Historianএ upload হচ্ছে…");
  const session = await histApi("/api/uploads", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({name: fileName, size: blob.size, mime: mime || blob.type || "application/octet-stream"})
  });
  const uploadId = session.upload_id || session.id;
  const chunkSize = session.chunk_size || (8 * 1024 * 1024);
  const totalChunks = session.total_chunks || Math.ceil(blob.size / chunkSize);
  for(let i = 0; i < totalChunks; i++){
    const chunk = blob.slice(i * chunkSize, Math.min(blob.size, (i + 1) * chunkSize));
    let lastErr = null;
    for(let attempt = 0; attempt < 2; attempt++){
      try{
        await histApi("/api/uploads/" + encodeURIComponent(uploadId) + "/chunks/" + i, {
          method: "PUT",
          headers: {"Content-Type": "application/octet-stream"},
          body: chunk
        });
        lastErr = null; break;
      }catch(err){ lastErr = err; }
    }
    if(lastErr) throw lastErr;
    progress(5 + Math.round(((i + 1) / totalChunks) * 80),
      "Historianএ upload হচ্ছে… টুকরো " + (i + 1) + " / " + totalChunks);
  }
  progress(88, "Upload শেষ হচ্ছে…");
  let data = await histApi("/api/uploads/" + encodeURIComponent(uploadId) + "/complete", {method: "POST"});
  if(data && data.id && !data.public){
    try{ data = await histMakePublic(data.id); }catch(e){ /* public_url থাকলে চলবে */ }
  }
  progress(95, "Historianএ save হয়ে গেছে…");
  return data;
}
function histPublicUrl(data){
  if(data && data.public_url) return data.public_url;
  if(data && data.id) return histBase() + "/f/" + data.id;
  return "";
}
async function dataUrlToBlob(dataUrl){
  const res = await fetch(dataUrl);
  return res.blob();
}
async function publishToHistorian(entry, fileBlob, fileName, onProgress){
  const data = await histUpload(fileBlob, fileName, fileBlob.type, (pct, text)=>
    onProgress(Math.round(pct * 0.8), text));
  entry.storage = "historian";
  entry.historianId = data.id;
  entry.src = histPublicUrl(data);
  delete entry.repoPath;
  if(entry.thumbnail && entry.thumbnail.startsWith("data:")){
    try{
      onProgress(85, "Thumbnail Historianএ upload হচ্ছে…");
      const thumbBlob = await dataUrlToBlob(entry.thumbnail);
      const thumb = await histUpload(thumbBlob, entry.id + ".jpg", "image/jpeg", ()=>{});
      entry.thumbHistorianId = thumb.id;
      entry.thumbnail = histPublicUrl(thumb);
    }catch(e){ /* thumbnail এই deviceএই থাকবে */ }
  }
  return entry;
}
async function syncCatalogToGitHub(entry, onProgress){
  /* GitHub connected থাকলে তালিকা সবার জন্য public; না থাকলে শুধু এই deviceএর তালিকায় */
  if(!githubConnected()) return false;
  onProgress(92, "সবার তালিকায় যোগ হচ্ছে…");
  await ghUpdateCatalog(videos => [publicEntry(entry), ...videos.filter(v => v.id !== entry.id)]);
  onProgress(100, "Public হয়ে গেছে ✓ Website update হতে ~১ মিনিট লাগতে পারে।");
  return true;
}
function loadHistorianSettings(){
  const s = historianSettings();
  $("histBaseUrl").value = s.baseUrl || HIST_DEFAULT_URL;
  $("histApiKey").value = s.apiKey || "";
  const msg = $("histMsg");
  if(historianConnected()){ msg.className = "msg ok"; msg.textContent = "✓ Historian connected — upload সরাসরি Historian storageএ যাবে।"; }
  updateStorageChoiceDefault();
}
function saveHistorianSettings(){
  saveJSON(LS.historian, {
    baseUrl: $("histBaseUrl").value.trim().replace(/\/+$/,"") || HIST_DEFAULT_URL,
    apiKey: $("histApiKey").value.trim()
  });
}
async function testHistorian(){
  saveHistorianSettings();
  const msg = $("histMsg"); msg.className = "msg"; msg.textContent = "Test হচ্ছে…";
  if(!historianConnected()){ msg.className="msg err"; msg.textContent="আগে API keyটা বসান।"; return false; }
  try{
    await histApi("/api/files?limit=1");
    msg.className = "msg ok";
    msg.textContent = "✓ Historian connected! এখন upload করলেই video/story Historian storageএ যাবে, সবাই দেখতে পারবে।";
    refreshStorageUsage(); updateStorageChoiceDefault(); renderMyVideos();
    return true;
  }catch(err){ msg.className = "msg err"; msg.textContent = "✗ " + err.message; return false; }
}
function updateStorageChoiceDefault(){
  const sel = $("upStorage"); if(!sel) return;
  sel.value = historianConnected() ? "historian" : githubConnected() ? "github" : "device";
  const note = $("upStorageNote");
  if(note) note.textContent = historianConnected()
    ? "Historian connected আছে — videoটা Historian storageএ upload হয়ে public linkএ চলবে।" +
      (githubConnected() ? " তালিকাটাও সবার জন্য public হবে।" : " সবার তালিকায় দেখাতে GitHubও connect করে রাখুন, অথবা videoর public linkটা সরাসরি share করুন।")
    : githubConnected()
      ? "GitHub connected আছে — videoটা GitHub repoতে upload হয়ে সবার জন্য public হবে (সর্বোচ্চ 95MB)।"
      : "কিছুই connect করা নেই — videoটা শুধু এই deviceএ থাকবে। সবার জন্য public করতে Settings থেকে Historian অথবা GitHub connect করুন।";
}

/* ---------- Stories (২৪ ঘণ্টা, Historian storage) ---------- */
let stories = [], storyIndex = 0;
function localStories(){ return loadJSON(LS.stories, []); }
function addLocalStory(st){ const list = localStories(); list.unshift(st); saveJSON(LS.stories, list); }
function removeLocalStory(id){ saveJSON(LS.stories, localStories().filter(s=>s.id!==id)); }
function publicStoryEntry(st){
  return {id:st.id, src:st.src, type:st.type, caption:st.caption||"",
    historianId:st.historianId||"", createdAt:st.createdAt, expiresAt:st.expiresAt};
}
async function syncStoriesToGitHub(){
  if(!githubConnected()) return false;
  const now = Date.now();
  const pub = localStories().filter(s=>s.src && s.expiresAt > now).map(publicStoryEntry);
  await ghUpdateJsonFile("stories.json", "stories", () => pub);
  return true;
}
async function loadStories(){
  let remote = [];
  try{
    const res = await fetch("stories.json", {cache:"no-store"});
    if(res.ok){ const data = await res.json(); remote = Array.isArray(data) ? data : (data.stories || []); }
  }catch(e){}
  const now = Date.now(), seen = new Set();
  stories = [];
  for(const st of [...localStories(), ...remote]){
    if(!st || seen.has(st.id) || !st.expiresAt || st.expiresAt <= now) continue;
    if(st.storage !== "device" && !st.src) continue;
    seen.add(st.id); stories.push(st);
  }
  stories.sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
  renderStories(); renderMyStories();
}
async function storySrc(st){
  if(st.src) return st.src;
  try{
    const rec = await storeGet(st.id);
    if(rec && rec.blob) return URL.createObjectURL(rec.blob);
  }catch(e){}
  return "";
}
function renderStories(){
  const row = $("storiesRow"); if(!row) return;
  $("storiesSection").hidden = stories.length === 0;
  row.innerHTML = stories.map((st,i)=>`
    <button class="storycircle" type="button" data-story="${i}" aria-label="Story দেখুন">
      <span class="storyring">${st.type==="image" && st.src
        ? `<img src="${esc(st.src)}" alt="" loading="lazy">`
        : `<span class="storyinitial">${st.type==="video" ? "▶" : "⭕"}</span>`}</span>
      <small>${esc(st.caption || "Story")}</small>
    </button>`).join("");
  row.querySelectorAll("[data-story]").forEach(el=>{
    el.addEventListener("click", ()=>openStory(Number(el.dataset.story)));
  });
}
async function openStory(i){
  if(!stories.length) return;
  storyIndex = Math.max(0, Math.min(i, stories.length - 1));
  const st = stories[storyIndex];
  const src = await storySrc(st);
  const img = $("storyImg"), video = $("storyVideo");
  img.hidden = st.type !== "image";
  video.hidden = st.type !== "video";
  if(st.type === "image") img.src = src;
  if(st.type === "video"){ video.src = src; video.play().catch(()=>{}); }
  $("storyCaptionView").textContent = st.caption || "";
  const hoursLeft = Math.max(0, Math.round((st.expiresAt - Date.now()) / 3600000));
  $("storyMeta").textContent = "আরো প্রায় " + hoursLeft + " ঘণ্টা থাকবে • " + (storyIndex + 1) + " / " + stories.length;
  $("storyModal").hidden = false;
  document.body.style.overflow = "hidden";
}
function closeStory(){
  const video = $("storyVideo");
  video.pause(); video.removeAttribute("src"); video.load();
  $("storyImg").removeAttribute("src");
  $("storyModal").hidden = true;
  document.body.style.overflow = "";
}
function renderMyStories(){
  const box = $("myStoryList"); if(!box) return;
  const now = Date.now();
  const list = localStories().filter(s=>s.expiresAt > now);
  if(!list.length){ box.innerHTML = "<p class='note'>এখন কোনো story নেই। উপরে থেকে প্রথম storyটা দিন।</p>"; return; }
  box.innerHTML = list.map(st=>`
    <div class="myitem">
      <div><strong>${esc(st.caption || "Story")}</strong>
      <small>${st.type==="video"?"Video":"Photo"} • ${fmtDate(st.createdAt)} • ${st.storage==="device"?"শুধু এই deviceএ":"🌐 Public (Historian)"}</small></div>
      <span class="btnrow">
        <button class="btn ghost" type="button" data-delstory="${esc(st.id)}">Delete</button>
      </span>
    </div>`).join("");
  box.querySelectorAll("[data-delstory]").forEach(b=>b.addEventListener("click", async ()=>{
    const st = localStories().find(x=>x.id===b.dataset.delstory);
    if(!confirm("এই storyটা delete করবেন?")) return;
    if(st && st.historianId && historianConnected()){
      try{ await histApi("/api/files/" + encodeURIComponent(st.historianId), {method:"DELETE"}); }
      catch(err){ if(err.status !== 404){ toast("Historian থেকে delete হয়নি: " + err.message); return; } }
    }
    removeLocalStory(b.dataset.delstory);
    await storeDelete(b.dataset.delstory).catch(()=>{});
    try{ await syncStoriesToGitHub(); }catch(e){}
    await loadStories(); toast("Story delete হয়ে গেছে");
  }));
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
    if(!v || seen.has(v.id)) continue;
    if(v.storage !== "device" && !v.src) continue;
    seen.add(v.id); catalog.push(v);
  }
  renderChips(); renderGrid(); renderContinue(); renderMyVideos();
  loadStories();
  const vid = new URLSearchParams(location.search).get("v");
  if(vid){ const v = catalog.find(x=>x.id===vid); if(v) openPlayer(v); }
}
function localVideos(){ return loadJSON(LS.videos, []); }
function addLocalVideo(v){ const list = localVideos(); list.unshift(v); saveJSON(LS.videos, list); }
function updateLocalVideo(id, patch){
  const list = localVideos();
  const v = list.find(x=>x.id===id);
  if(v){ Object.assign(v, patch); saveJSON(LS.videos, list); }
  const c = catalog.find(x=>x.id===id);
  if(c) Object.assign(c, patch);
}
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
async function openPlayer(v){
  currentVideo = v;
  const video = $("playerVideo");
  $("playerTitle").textContent = v.title;
  $("playerDesc").textContent = v.description || "";
  $("playerMeta").textContent = [v.category||"General", fmtDate(v.createdAt),
    v.views ? v.views + " views" : "",
    (v.tags||[]).map(t=>"#"+t).join(" ")].filter(Boolean).join(" • ");
  if(v.thumbnail) video.poster = v.thumbnail; else video.removeAttribute("poster");
  $("playerModal").hidden = false;
  document.body.style.overflow = "hidden";
  const yt = v.storage === "youtube" ? youtubeId(v.src) : "";
  $("playerFrame").hidden = !yt;
  video.hidden = !!yt;
  if(yt) $("playerFrame").src = "https://www.youtube-nocookie.com/embed/" + yt + "?autoplay=1&rel=0";
  const src = yt ? "" : await videoSrc(v);
  if(currentVideo !== v) return;
  if(!src){ toast("এই videoটা এই deviceএর storageএ পাওয়া যাচ্ছে না"); }
  video.src = src;
  v.views = (v.views||0) + 1;
  updateLocalVideo(v.id, {views: v.views});
  const prev = loadJSON(LS.history, []).find(h=>h.id===v.id);
  const saved = prev ? {position: prev.position || 0} : null;
  let history = loadJSON(LS.history, []).filter(h=>h.id!==v.id);
  history.unshift({id:v.id, at:Date.now(), position: saved ? saved.position : 0});
  saveJSON(LS.history, history.slice(0,50));
  video.addEventListener("loadedmetadata", function resume(){
    video.removeEventListener("loadedmetadata", resume);
    if(saved && saved.position > 5 && saved.position < video.duration - 10) video.currentTime = saved.position;
  });
  if(src) video.play().catch(()=>{});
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
  $("playerFrame").removeAttribute("src"); $("playerFrame").hidden = true; video.hidden = false;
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
document.addEventListener("keydown", e=>{
  if(e.key==="Escape"){ closePlayer(); closeStory(); $("loginModal").hidden=true; $("editModal").hidden=true; }
});

/* ---------- Admin auth (frontend gate, hashed in localStorage) ---------- */
function adminRecord(){ return loadJSON(LS.admin, null); }
function isLoggedIn(){ return sessionStorage.getItem(LS.session) === "1" && !!adminRecord(); }
function refreshAdminUI(){
  const logged = isLoggedIn();
  $("adminPanel").hidden = !logged;
  $("adminDot").hidden = !logged;
  if(logged){
    renderMyVideos(); renderMyStories(); refreshStorageUsage(); loadGitHubSettings(); loadHistorianSettings();
    const rec = adminRecord(); if(rec) $("newAdminId").value = rec.id;
  }
}
$("adminIconBtn").addEventListener("click", ()=>{
  if(isLoggedIn()){
    $("adminPanel").hidden = false;
    refreshStorageUsage();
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
    ["upload","myvideos","stories","settings"].forEach(name=>{
      $("tab-"+name).hidden = name !== tab.dataset.tab;
    });
    if(tab.dataset.tab === "myvideos") renderMyVideos();
    if(tab.dataset.tab === "stories") renderMyStories();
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

/* ---------- GitHub connect form ---------- */
$("githubForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  await testGitHub();
  renderMyVideos();
});
$("ghTestBtn").addEventListener("click", testGitHub);
$("ghDisconnectBtn").addEventListener("click", ()=>{
  const s = githubSettings();
  saveJSON(LS.github, {token:"", owner:s.owner, repo:s.repo, branch:"main"});
  $("ghToken").value = "";
  const msg = $("ghMsg"); msg.className = "msg ok";
  msg.textContent = "Disconnect হয়ে গেছে — এখন upload শুধু এই deviceএ থাকবে।";
  renderMyVideos(); refreshStorageUsage();
});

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
function captureThumbnail(file){
  return new Promise(resolve=>{
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true; video.playsInline = true; video.preload = "metadata"; video.src = url;
    const done = (value)=>{ URL.revokeObjectURL(url); resolve(value); };
    const timer = setTimeout(()=>done(""), 6000);
    video.addEventListener("loadeddata", ()=>{
      try{ video.currentTime = Math.min(1, (video.duration || 2) / 2); }catch(e){}
    });
    video.addEventListener("seeked", ()=>{
      clearTimeout(timer);
      try{
        const canvas = document.createElement("canvas");
        canvas.width = 480;
        canvas.height = Math.max(1, Math.round(480 * video.videoHeight / video.videoWidth));
        canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
        done(canvas.toDataURL("image/jpeg", 0.72));
      }catch(e){ done(""); }
    });
    video.addEventListener("error", ()=>{ clearTimeout(timer); done(""); });
  });
}
$("uploadForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const msg = $("uploadMsg"); msg.className = "msg";
  const title = $("upTitle").value.trim();
  const file = $("upFile").files[0];
  const url = $("upUrl").value.trim();
  if(!title){ msg.className="msg err"; msg.textContent="Title লিখুন।"; return; }
  if(!file && !url){ msg.className="msg err"; msg.textContent="Video file select করুন অথবা direct video URL দিন।"; return; }
  const entry = {
    id: "v_" + Date.now().toString(36),
    title, description: $("upDesc").value.trim(),
    category: $("upCategory").value,
    tags: $("upTags").value.split(",").map(t=>t.trim()).filter(Boolean),
    thumbnail: thumbDataUrl || "", createdAt: Date.now(), views: 0
  };
  $("uploadSubmit").disabled = true;
  const progress = (pct, text)=>{
    $("uploadProgressWrap").hidden = false;
    $("uploadProgressBar").style.width = pct + "%";
    $("uploadProgressText").textContent = text;
  };
  try{
    let publicDone = false, note = "";
    if(file){
      if(!entry.thumbnail) entry.thumbnail = await captureThumbnail(file);
      entry.size = file.size;
      /* আগে এই deviceএ save — সঙ্গে সঙ্গে চলবে, public হোক বা না হোক */
      await saveVideoFile(entry.id, file, progress);
      entry.storage = "device"; entry.src = "";
      const choice = $("upStorage").value;
      if(choice === "historian" && historianConnected()){
        await publishToHistorian(entry, file, file.name, progress);
        publicDone = await syncCatalogToGitHub(entry, progress);
        if(!publicDone) note = "Videoটা Historian storageএ public linkএ আছে: " + entry.src +
          " — সবার তালিকায় দেখাতে Settings থেকে একবার GitHub connect করুন, অথবা এই linkটা সরাসরি share করুন।";
      }else if(choice === "historian"){
        note = "Historian connect করা নেই, তাই এটা এখন শুধু এই deviceএ আছে। Settings থেকে Historian API key বসিয়ে connect করুন, তারপর My videos থেকে Public করুন।";
      }else if(choice === "github" && githubConnected() && file.size <= GH_MAX_BYTES){
        await publishToGitHub(entry, file, file.name, progress);
        publicDone = true;
      }else if(choice === "github" && githubConnected()){
        note = "Videoটা " + fmtSize(file.size) + " — GitHubএ সর্বোচ্চ 95MB হয়, তাই এটা শুধু এই deviceএ আছে। Historian storage বেছে নিন অথবা compress করে ছোট করুন।";
      }else if(choice === "github"){
        note = "GitHub connect করা নেই, তাই এটা এখন শুধু এই deviceএ আছে। Settings থেকে একবার GitHub connect করুন, তারপর My videos থেকে Public করুন।";
      }else{
        note = "এটা শুধু এই deviceএ আছে। সবার জন্য public করতে My videos থেকে Public করুন (Historian/GitHub connect থাকলে)।";
      }
    }else{
      const yt = youtubeId(url);
      entry.storage = yt ? "youtube" : "url"; entry.src = url;
      if(yt && !entry.thumbnail)
        entry.thumbnail = "https://i.ytimg.com/vi/" + yt + "/hqdefault.jpg";
      publicDone = true;
      if(githubConnected()){
        progress(60, "Catalog update হচ্ছে…");
        await ghUpdateCatalog(videos => [publicEntry(entry), ...videos.filter(v => v.id !== entry.id)]);
        progress(100, "Public হয়ে গেছে ✓ Website update হতে ~১ মিনিট লাগতে পারে।");
      }
    }
    addLocalVideo(entry);
    msg.className="msg ok";
    msg.textContent = publicDone
      ? "✓ Video public হয়ে গেছে! সবাই দেখতে পারবে — website update হতে ~১ মিনিট লাগতে পারে, এই deviceএ এখনই চলবে।"
      : "✓ Video upload হয়ে গেছে, এই deviceএ এখনই চলবে। " + note;
    e.target.reset(); thumbDataUrl=""; $("thumbPreview").hidden=true;
    $("uploadProgressWrap").hidden = true;
    await loadCatalog(); refreshStorageUsage();
    $("gridTitle").scrollIntoView({behavior:"smooth"});
  }catch(err){
    /* Public publish fail হলেও videoটা এই deviceএ থেকে যাবে — My videos থেকে আবার Public করা যাবে */
    if(file && !localVideos().some(v=>v.id===entry.id)){
      entry.storage = "device"; entry.src = ""; delete entry.repoPath;
      addLocalVideo(entry); loadCatalog();
    }
    $("uploadProgressWrap").hidden = true;
    msg.className="msg err";
    msg.textContent="✗ Public হয়নি: " + (err.message || "আবার চেষ্টা করুন।") +
      (file ? " Videoটা এই deviceএ save আছে, My videos থেকে আবার Public করুন।" : "");
  }finally{
    $("uploadSubmit").disabled = false;
  }
});

/* ---------- My videos: play / edit / delete ---------- */
function renderMyVideos(){
  const box = $("myVideoList"); if(!box) return;
  const list = localVideos();
  if(!list.length){ box.innerHTML = "<p class='note'>এই device থেকে এখনো কোনো video upload হয়নি। Upload tab থেকে প্রথম videoটা দিন।</p>"; return; }
  box.innerHTML = list.map(v=>`
    <div class="myitem">
      <div><strong>${esc(v.title)}</strong>
      <small>${esc(v.category||"General")} • ${fmtDate(v.createdAt)}${v.size?" • "+fmtSize(v.size):""} • ${v.storage==="device"?"শুধু এই deviceএ":v.storage==="historian"?"🌐 Public (Historian)":v.storage==="github"?"🌐 Public (GitHub)":v.storage==="youtube"?"🌐 Public (YouTube)":"🌐 Public (URL)"}${v.views?" • "+v.views+" views":""}</small></div>
      <span class="btnrow">
        <button class="btn" type="button" data-play="${esc(v.id)}">▶ দেখুন</button>
        ${v.storage==="device" && (historianConnected() || githubConnected()) ? `<button class="btn primary" type="button" data-publish="${esc(v.id)}">🌐 Public করুন</button>` : ""}
        <button class="btn" type="button" data-edit="${esc(v.id)}">✏ Edit</button>
        <button class="btn ghost" type="button" data-del="${esc(v.id)}">Delete</button>
      </span>
    </div>`).join("");
  box.querySelectorAll("[data-play]").forEach(b=>b.addEventListener("click",()=>{
    const v = catalog.find(x=>x.id===b.dataset.play); if(v) openPlayer(v);
  }));
  box.querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>{
    const v = localVideos().find(x=>x.id===b.dataset.edit); if(!v) return;
    editingId = v.id;
    $("editTitle").value = v.title || "";
    $("editDesc").value = v.description || "";
    $("editCategory").value = v.category || "General";
    $("editTags").value = (v.tags || []).join(", ");
    $("editMsg").textContent = "";
    $("editModal").hidden = false;
  }));
  box.querySelectorAll("[data-publish]").forEach(b=>b.addEventListener("click", async ()=>{
    const v = localVideos().find(x=>x.id===b.dataset.publish); if(!v) return;
    b.disabled = true; b.textContent = "Public হচ্ছে…";
    try{
      const rec = await storeGet(v.id);
      if(!rec || !rec.blob) throw new Error("এই deviceএর storageএ videoটা পাওয়া যাচ্ছে না।");
      const entry = Object.assign({}, v);
      if(historianConnected()){
        await publishToHistorian(entry, rec.blob, rec.name || (v.title + ".mp4"), ()=>{});
        await syncCatalogToGitHub(entry, ()=>{});
      }else{
        await publishToGitHub(entry, rec.blob, rec.name || (v.title + ".mp4"), ()=>{});
      }
      updateLocalVideo(v.id, entry);
      await loadCatalog(); toast("🌐 Public হয়ে গেছে ✓ Website update হতে ~১ মিনিট লাগতে পারে।");
    }catch(err){ toast("✗ " + err.message); b.disabled = false; b.textContent = "🌐 Public করুন"; }
  }));
  box.querySelectorAll("[data-del]").forEach(b=>b.addEventListener("click", async ()=>{
    const v = localVideos().find(x=>x.id===b.dataset.del);
    if(!confirm("এই videoটা delete করবেন? Storage থেকেও মুছে যাবে।")) return;
    if(v && v.historianId && historianConnected()){
      try{ await histApi("/api/files/" + encodeURIComponent(v.historianId), {method:"DELETE"}); }
      catch(err){ if(err.status !== 404){ toast("Historian থেকে delete হয়নি: " + err.message); return; } }
      if(v.thumbHistorianId)
        await histApi("/api/files/" + encodeURIComponent(v.thumbHistorianId), {method:"DELETE"}).catch(()=>{});
    }
    if(v && v.storage !== "device" && githubConnected()){
      try{
        if(v.storage === "github") await ghDeleteVideo(v);
        else await ghUpdateCatalog(videos => videos.filter(x => x.id !== v.id));
      }
      catch(err){ toast("GitHub তালিকা থেকে delete হয়নি: " + err.message); return; }
    }
    await storeDelete(b.dataset.del).catch(()=>{});
    if(blobUrls.has(b.dataset.del)){ URL.revokeObjectURL(blobUrls.get(b.dataset.del)); blobUrls.delete(b.dataset.del); }
    removeLocalVideo(b.dataset.del);
    await loadCatalog(); refreshStorageUsage(); toast("Video delete হয়ে গেছে");
  }));
}
$("editClose").addEventListener("click", ()=>{ $("editModal").hidden = true; });
$("editForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const title = $("editTitle").value.trim();
  if(!title || !editingId){ $("editMsg").className="msg err"; $("editMsg").textContent="Title লিখুন।"; return; }
  const patch = {
    title, description: $("editDesc").value.trim(),
    category: $("editCategory").value,
    tags: $("editTags").value.split(",").map(t=>t.trim()).filter(Boolean)
  };
  updateLocalVideo(editingId, patch);
  const v = localVideos().find(x=>x.id===editingId);
  $("editModal").hidden = true; editingId = null;
  loadCatalog();
  if(v && v.storage !== "device" && githubConnected()){
    try{
      await ghUpdateCatalog(videos => videos.map(x => x.id === v.id ? publicEntry(v) : x));
      toast("Video update হয়ে গেছে ✓ Website update হতে ~১ মিনিট লাগতে পারে।");
    }catch(err){ toast("এই deviceএ update হয়েছে, GitHub catalogএ হয়নি: " + err.message); }
  }else{
    toast("Video update হয়ে গেছে ✓");
  }
});

/* ---------- Catalog export / import ---------- */
$("exportCatalogBtn").addEventListener("click", ()=>{
  const videos = localVideos().map(v => v.storage === "device"
    ? Object.assign({}, v, {src:""}) : v);
  const blob = new Blob([JSON.stringify({videos}, null, 2)], {type:"application/json"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = "videos.json"; a.click();
  URL.revokeObjectURL(a.href);
  toast("videos.json download হয়ে গেছে");
});
$("importCatalogFile").addEventListener("change", async ()=>{
  const f = $("importCatalogFile").files[0]; if(!f) return;
  try{
    const data = JSON.parse(await f.text());
    const incoming = Array.isArray(data) ? data : (data.videos || []);
    const existing = new Set(localVideos().map(v=>v.id));
    let added = 0;
    for(const v of incoming){
      if(!v || !v.id || existing.has(v.id)) continue;
      if(v.storage !== "device" && !v.src) continue;
      addLocalVideo(v); added++;
    }
    await loadCatalog();
    toast(added + "টা video catalogএ যোগ হয়েছে ✓");
  }catch(e){ toast("এই fileটা পড়া যাচ্ছে না — ঠিক videos.json দিন"); }
  $("importCatalogFile").value = "";
});

/* ---------- Historian connect form + import ---------- */
$("historianForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  await testHistorian();
});
$("histTestBtn").addEventListener("click", testHistorian);
$("histDisconnectBtn").addEventListener("click", ()=>{
  saveJSON(LS.historian, {baseUrl: $("histBaseUrl").value.trim() || HIST_DEFAULT_URL, apiKey:""});
  $("histApiKey").value = "";
  const msg = $("histMsg"); msg.className = "msg ok";
  msg.textContent = "Disconnect হয়ে গেছে — keyটা এই browser থেকে মুছে গেছে।";
  refreshStorageUsage(); updateStorageChoiceDefault(); renderMyVideos();
});
$("histImportBtn").addEventListener("click", async ()=>{
  const msg = $("histImportMsg"); msg.className = "msg";
  const box = $("histImportList"); box.innerHTML = "";
  if(!historianConnected()){ msg.className="msg err"; msg.textContent="আগে উপরে Historian connect করুন।"; return; }
  msg.textContent = "Historian file আনা হচ্ছে…";
  try{
    const q = $("histImportSearch").value.trim();
    const data = await histApi("/api/files?limit=100" + (q ? "&q=" + encodeURIComponent(q) : ""));
    const files = (data && (data.files || data.items)) || (Array.isArray(data) ? data : []);
    if(!files.length){ msg.textContent = "Historian storageএ কোনো file পাওয়া যায়নি।"; return; }
    msg.className = "msg ok"; msg.textContent = files.length + "টা file পাওয়া গেছে — যেটা video হিসেবে যোগ করবেন, সেটায় চাপ দিন।";
    box.innerHTML = files.map(f=>`
      <div class="myitem">
        <div><strong>${esc(f.name || f.id)}</strong>
        <small>${esc(f.mime || "")}${f.size ? " • " + fmtSize(f.size) : ""}${f.public ? " • public" : ""}</small></div>
        <span class="btnrow"><button class="btn primary" type="button" data-import="${esc(f.id)}">Video হিসেবে যোগ করুন</button></span>
      </div>`).join("");
    box.querySelectorAll("[data-import]").forEach(b=>b.addEventListener("click", async ()=>{
      const f = files.find(x=>String(x.id) === b.dataset.import); if(!f) return;
      b.disabled = true; b.textContent = "যোগ হচ্ছে…";
      try{
        let file = f;
        if(!f.public){ try{ file = await histMakePublic(f.id); }catch(e){} }
        const entry = {
          id: "v_" + Date.now().toString(36),
          title: String(f.name || "Historian video").replace(/\.[^.]+$/,"").replace(/[-_]+/g," "),
          description: "", category: "General", tags: [], thumbnail: "",
          createdAt: Date.now(), views: 0, size: f.size || 0,
          storage: "historian", historianId: f.id,
          src: histPublicUrl(file) || histPublicUrl(f)
        };
        addLocalVideo(entry);
        const listed = await syncCatalogToGitHub(entry, ()=>{});
        await loadCatalog();
        toast(listed ? "✓ Video যোগ হয়ে গেছে, সবাই দেখতে পারবে (website update ~১ মিনিট)"
                     : "✓ Video যোগ হয়ে গেছে এই deviceএর তালিকায় — সবার তালিকার জন্য GitHub connect করুন");
        b.textContent = "যোগ হয়ে গেছে ✓";
      }catch(err){ toast("✗ " + err.message); b.disabled = false; b.textContent = "Video হিসেবে যোগ করুন"; }
    }));
  }catch(err){ msg.className = "msg err"; msg.textContent = "✗ " + err.message; }
});

/* ---------- Story form + viewer ---------- */
$("storyForm").addEventListener("submit", async (e)=>{
  e.preventDefault();
  const msg = $("storyMsg"); msg.className = "msg";
  const file = $("storyFile").files[0];
  if(!file){ msg.className="msg err"; msg.textContent="Storyর photo/video select করুন।"; return; }
  const st = {
    id: "s_" + Date.now().toString(36),
    type: file.type.startsWith("video/") ? "video" : "image",
    caption: $("storyCaption").value.trim(),
    createdAt: Date.now(), expiresAt: Date.now() + 24 * 3600 * 1000,
    storage: "device", src: ""
  };
  $("storySubmit").disabled = true;
  const progress = (pct, text)=>{
    $("storyProgressWrap").hidden = false;
    $("storyProgressBar").style.width = pct + "%";
    $("storyProgressText").textContent = text;
  };
  try{
    let note = "";
    if(historianConnected()){
      const data = await histUpload(file, file.name, file.type, progress);
      st.storage = "historian"; st.historianId = data.id; st.src = histPublicUrl(data);
      addLocalStory(st);
      const listed = await syncStoriesToGitHub().catch(()=>false);
      note = listed ? "সবাই দেখতে পারবে (website update ~১ মিনিট)।"
                    : "Historianএ public আছে, এই deviceএ এখনই দেখা যাবে। সবার তালিকার জন্য GitHub connect করুন।";
    }else{
      await saveVideoFile(st.id, file, progress);
      addLocalStory(st);
      note = "Historian connect করা নেই, তাই storyটা শুধু এই deviceএ দেখা যাবে। Settings থেকে Historian connect করলে সবার জন্য হবে।";
    }
    msg.className = "msg ok";
    msg.textContent = "✓ Story publish হয়ে গেছে, ২৪ ঘণ্টা থাকবে। " + note;
    e.target.reset();
    $("storyProgressWrap").hidden = true;
    await loadStories();
  }catch(err){
    $("storyProgressWrap").hidden = true;
    msg.className = "msg err";
    msg.textContent = "✗ Story publish হয়নি: " + (err.message || "আবার চেষ্টা করুন।");
  }finally{
    $("storySubmit").disabled = false;
  }
});
$("storyClose").addEventListener("click", closeStory);
$("storyModal").addEventListener("click", e=>{ if(e.target.id==="storyModal") closeStory(); });
$("storyPrev").addEventListener("click", ()=>openStory(storyIndex - 1));
$("storyNext").addEventListener("click", ()=>openStory(storyIndex + 1));

loadCatalog();
refreshAdminUI();
