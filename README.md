# ClickHub (GitHub Pages version)

ClickHub video platform-এর GitHub Pages version। সবাই account ছাড়াই video আর story দেখতে পারে; শুধু admin (উপরের man icon → admin ID + password) upload করতে পারে — title, description, category, tags, thumbnailসহ।

## Storage = Historian (সবার জন্য public)
- Admin একবার Settings থেকে **Historian connect** করে: base URL আগে থেকে বসানো (`https://historian-production-f18cb34b.up.railway.app`), শুধু API keyটা বসাতে হয়। Keyটা শুধু adminএর browserএ থাকে — repoতে বা public JavaScriptএ কখনো না, কারো সাথে share করা যাবে না।
- এরপর upload browser থেকে সরাসরি Historianএ যায়: ছোট file একবারে (`public=1`), বড় file টুকরো টুকরো (chunked) upload হয়ে শেষে public হয়। Video চলে Historianএর public link (`/f/{id}`) থেকে, seekও কাজ করে। Thumbnail আর story mediaও Historianএ যায়।
- সীমা: Historian serverএ একবারে প্রায় **50MB**, মোট প্রায় **400MB**। সীমা পার হলে বাংলায় error দেখাবে।
- Historian থেকে আগের file **import** করে video হিসেবে যোগ করা যায় (Settings → Historian থেকে import)।
- Delete করলে Historian fileও মুছে যায়।

## সবার তালিকা = GitHub repo catalog
- Video/storyর তালিকা থাকে repoর `videos.json` / `stories.json`এ, সবাই key ছাড়াই পড়তে পারে।
- Admin **GitHub connect**ও করে রাখলে (fine-grained token, Contents read/write, শুধু এই repo; token শুধু তার browserএ) প্রতিটা uploadএর পর তালিকা নিজে থেকেই update হয় — Pages rebuild হলেই (~১ মিনিট) সবাই github.io linkএ নতুন video/story দেখতে পারে।
- GitHub connect না থাকলে video Historian public linkএ ঠিকই চলবে, কিন্তু তালিকায় শুধু adminএর deviceএ দেখা যাবে; তখন public linkটা সরাসরি share করা যাবে।

## Stories
- উপরে circular story row; admin photo/ছোট vertical video story দেয়, **২৪ ঘণ্টা** থাকে, তারপর নিজে থেকেই লুকিয়ে যায়।
- Story media Historianএ যায়, তালিকা `stories.json`এ sync হয় (GitHub connected থাকলে)। Admin নিজের story delete করতে পারে (Historian থেকেও মুছে যায়)।

## অন্য storage option
- **GitHub repo storage**: video সরাসরি repoতে commit হয় (`videos/<id>-<filename>`), সর্বোচ্চ **95MB**।
- **শুধু এই deviceএ**: কিছুই connect না থাকলে upload browserএর IndexedDBতে থাকে, সঙ্গে সঙ্গে এই deviceএ চলে; পরে connect করে My videos থেকে "Public করুন" চাপলেই সবার জন্য হয়ে যাবে।
- YouTube/direct URL দিয়েও video যোগ করা যায় — free public option, playerএর ভিতরেই চলে।
- Admin login এই browserএর gate (প্রথমবার নিজের ID/password set করতে হয়; password hash হয়ে localStorageএ থাকে, repoতে কোনো password/token/key নেই)।

## Files
- `index.html` — page
- `styles.css` — design (mobile-first)
- `app.js` — player, stories, search/filter/sort, history, admin, Historian + GitHub storage + IndexedDB fallback
- `videos.json` — public video catalog
- `stories.json` — public stories catalog
- `videos/`, `thumbs/` — GitHub storage বেছে নিলে adminএর upload করা video/thumbnail
