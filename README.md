# JEE Main CBT — Android App

Native Android wrapper for **[pepep-arch/jee-main-cbt-pwa](https://github.com/pepep-arch/jee-main-cbt-pwa)** powered by **Capacitor 7**.

This repo automatically pulls the latest web build from `pepep-arch/jee-main-cbt-pwa`, wraps it in a real Android app with offline-bundled assets, and compiles a downloadable **`.apk`** using GitHub Actions — no Android Studio required.

## Advantages over the browser PWA

- **100% bundled offline reliability:** All JS, CSS, KaTeX math fonts, and PYQ JSON papers are packaged right inside the APK, so fresh installs work offline immediately.
- **Screen stays awake during exams:** `MainActivity` enables `FLAG_KEEP_SCREEN_ON` so the display won't dim or lock mid-test.
- **Native fullscreen exam chrome:** Sticky immersive fullscreen hides the status and navigation bars on phones and tablets (swipe from the top or bottom edge to reveal them temporarily), paired with a warm-paper splash screen (`#F5F3EE`).
- **Easy APK sharing & Play Store readiness:** Share the `.apk` directly or sign an `.aab` bundle for Google Play.
- **Decoupled from the web repo:** Keep developing normally in `jee-main-cbt-pwa`; trigger a build here whenever you want a fresh APK.

## Fullscreen & System Bars

- On phones and tablets, `MainActivity` enables edge-to-edge layout with `LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES` and sticky immersive transient system bars (`BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE`).
- The status and navigation bars stay hidden during normal use and automatically re-hide after switching apps, pulling down the notification shade, or dismissing dialogs — matching fullscreen video players. Swipe from the top or bottom edge to peek at them temporarily.
- Display cutouts and the soft keyboard (`IME`) still apply safe padding so controls never sit under camera notches or the keyboard.

## Get an installable APK (no local setup)

1. Open the **Actions** tab of this repository.
2. Click **Build Android APK** (`build-android.yml`) → **Run workflow** (it also runs automatically on every push to `main`).
3. When the job finishes, download the **`jee-main-cbt-debug-apk`** artifact, unzip it, and install `app-debug.apk` on your Android phone or tablet.

> **Important:** Rebuilding the APK via the **Build Android APK** GitHub Actions workflow is required for installed apps to receive the latest `jee-main-cbt-pwa` fixes (including removal of the old blocking Maintenance Mode server gate) as well as the sticky immersive fullscreen bar changes.

## Local development (with Android Studio)

```bash
# 1. Install Capacitor dependencies
npm install

# 2. Clone & build the latest web app from pepep-arch/jee-main-cbt-pwa into www/
npm run sync:web

# 3. Generate the android/ project (first time only) and apply exam-mode tweaks
npx cap add android
node scripts/configure-android.mjs
npx cap sync android

# 4. Open in Android Studio or build a debug APK from CLI
npm run cap:open
# or
npm run build:debug
```

## Notes for Production & Play Store

### 1. Google Sign-In (Firebase Auth)
Google blocks standard browser `signInWithPopup` inside embedded Android WebViews (`disallowed_useragent`). To enable Google Sign-In inside the Android app:
1. Register `in.jeemaincbt.app` as an Android app in your Firebase project and add your debug/release SHA-1 fingerprints.
2. Download `google-services.json` into `android/app/`.
3. Install `@capacitor-firebase/authentication` in the web/Android wrapper so sign-in uses Android's native Credential Manager / Google Play Services sheet.

### 2. Custom App Icons
After running `npx cap add android`, you can generate adaptive Android icons and splash screens automatically from `web-src/public/pwa-512x512.png` using [`@capacitor/assets`](https://github.com/ionic-team/capacitor-assets).

### 3. Signed Release Build (Play Store `.aab`)
Generate an upload keystore with `keytool`, store it securely (never commit `.jks`/`.keystore` files), configure signing in `android/app/build.gradle`, and run:

```bash
npm run build:release
```
