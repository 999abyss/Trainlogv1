# TRAINLOG PWA

Your personal workout, nutrition & body tracker — installable as a native app on iPhone and Android.

---

## 🚀 Deploy to Vercel (free, ~5 minutes)

### Option A — Drag & Drop (easiest)
1. Go to [vercel.com](https://vercel.com) and sign up free
2. From your dashboard click **"Add New Project"**
3. Drag this entire `trainlog-pwa` folder onto the page
4. Vercel auto-detects Vite + React — click **Deploy**
5. You'll get a URL like `trainlog-pwa.vercel.app` in ~60 seconds

### Option B — CLI
```bash
npm install
npm run build
npx vercel --prod
```

---

## 📱 Add to Home Screen

### iPhone (Safari only)
1. Open your Vercel URL in **Safari**
2. Tap the **Share** button (box with arrow)
3. Scroll down → **"Add to Home Screen"**
4. Tap **Add** — done ✅

### Android (Chrome)
1. Open your Vercel URL in **Chrome**
2. Tap the **three-dot menu** (⋮)
3. Tap **"Add to Home Screen"** or **"Install App"**
4. Tap **Add** — done ✅

> The app will also show an **Install** banner automatically when you first visit on Android.

---

## ✨ PWA Features

| Feature | Status |
|---|---|
| Works offline | ✅ Service worker caches everything |
| Home screen icon | ✅ 192px + 512px icons |
| Standalone (no browser chrome) | ✅ |
| Screen stays awake during workout | ✅ Wake Lock API |
| Haptic feedback | ✅ Vibration on key actions |
| Bottom sheet modals | ✅ Native-feel dialogs |
| Swipe to delete | ✅ On all list items |
| Install prompt banner | ✅ Android auto-prompt |
| Safe area insets (iPhone notch) | ✅ |
| Dark / Light mode | ✅ |
| Smooth tab transitions | ✅ |

---

## 🗂 Project Structure

```
trainlog-pwa/
├── index.html          # App shell with PWA meta tags
├── vite.config.js      # Vite + React config
├── package.json
├── src/
│   ├── main.jsx        # React entry point
│   └── App.jsx         # Full app (all components)
└── public/
    ├── manifest.json   # PWA manifest
    ├── sw.js           # Service worker (offline)
    └── icons/
        ├── icon-192.png
        └── icon-512.png
```

---

## 🔧 Local Development

```bash
npm install
npm run dev
# Opens at http://localhost:3000
```

To test PWA features locally (service worker, install prompt), run:
```bash
npm run build && npm run preview
```
