# ClickHub (GitHub Pages version)

ClickHub video platform-এর GitHub Pages frontend version। সবাই account ছাড়াই video দেখতে পারে; শুধু admin (উপরের man icon → admin ID + password) upload করতে পারে — title, description, category, tags, thumbnailসহ।

- **Full platform** (platform storageসহ, সবার জন্য সবসময় চলে): https://muse.ai/s/video-platform-xcxu7dam4fui8/XE1iqgpvB0tbiqBdZBul0rqwi1eRYEcACRaca_xSbDw
- এই GitHub versionটা static frontend: admin login এই browserএর gate (password hash হয়ে localStorageএ থাকে, repoতে কোনো password/key নেই)।
- Video file upload যায় **Historian Storage API** দিয়ে — admin নিজে base URL + API key বসায় (শুধু তার browserএ থাকে, repoতে কখনো না)। বড় file chunked upload হয়।
- Local Historian server (phone, একই Wi-Fi) internetএর দর্শকদের জন্য চলবে না; public সবার জন্য deployed public Historian URL লাগবে।
- Public catalog: `videos.json` (admin panel থেকে export করে এখানে বসালে সবাই দেখবে) + browserএ যোগ করা local video।

## Files
- `index.html` — page
- `styles.css` — design (mobile-first)
- `app.js` — player, search/filter/sort, history, admin, Historian integration
- `videos.json` — public video catalog
