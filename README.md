# ClickHub (GitHub Pages version)

ClickHub video platform-এর GitHub Pages version। সবাই account ছাড়াই video দেখতে পারে; শুধু admin (উপরের man icon → admin ID + password) upload করতে পারে — title, description, category, tags, thumbnailসহ।

## Free public storage = GitHub repo নিজেই
- Admin একবার Settings থেকে GitHub fine-grained token connect করে (Contents read/write, শুধু এই repo; token শুধু তার browserএ থাকে, repoতে কখনো না)।
- এরপর প্রতিটা upload সরাসরি এই repoতে commit হয় (`videos/<id>-<filename>` + `videos.json` catalog update), Pages rebuild হলেই (~১ মিনিট) সবাই github.io linkএ freeতে video দেখতে পারে। Thumbnailও repoতে যায় (`thumbs/<id>.jpg`)।
- সীমা: একটা video সর্বোচ্চ **95MB** (GitHub Contents APIর সীমা)। বড় video compress করতে হবে অথবা YouTube/direct URL দিয়ে যোগ করতে হবে — YouTube linkও free public option, playerএর ভিতরেই চলে।
- Delete/edit GitHub catalog আর repo fileএর সাথেও sync হয় (token connected থাকলে)।

## Connect না থাকলে
- Upload তখনও কাজ করে: video file websiteএর নিজের storageএ (browserএর IndexedDB) save হয়, সঙ্গে সঙ্গে এই deviceএ চলে, progressসহ। পরে GitHub connect করে My videos থেকে "Public করুন" চাপলেই সবার জন্য হয়ে যাবে।
- Admin login এই browserএর gate (প্রথমবার নিজের ID/password set করতে হয়; password hash হয়ে localStorageএ থাকে, repoতে কোনো password/token নেই)।
- Admin panelএ storage usage দেখা যায়; thumbnail না দিলে video থেকে নিজে তৈরি হয়; catalog export/import Settings থেকে করা যায়।

## Files
- `index.html` — page
- `styles.css` — design (mobile-first)
- `app.js` — player, search/filter/sort, history, admin, GitHub public storage + IndexedDB fallback
- `videos.json` — public video catalog
- `videos/`, `thumbs/` — admin upload করা video/thumbnail (GitHub connect থাকলে)
