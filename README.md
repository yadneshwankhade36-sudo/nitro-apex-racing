# Nitro Apex 3D — Full-Stack Multiplayer Street Racing

Need-for-Speed-style 3D night street racing game built with **Three.js**, **Node.js + WebSockets (`ws`)**, and **Capacitor Android** (automated `.apk` builds via **GitHub Actions**).

## Run Locally (Website + Multiplayer Server)
```bash
pnpm install
pnpm dev
```
Open `http://localhost:3000` in your browser.

## How Friends Join Multiplayer
1. Host `server/index.mjs` on Render, Railway, or Fly.io (or run locally on your Wi-Fi IP, e.g. `http://192.168.1.10:3000`).
2. Open **Real-Time Multiplayer** in the game (browser or Android APK), enter that **Server URL**, and either **Join Public Room** or **Create Private Room** and share the 4-letter room code.

## Get the Android APK via GitHub
1. Push this repo to GitHub (`main` branch).
2. Open **Actions → Build Android APK** to download `nitro-apex-3d-debug-apk`, or push a version tag (`git tag v1.0.0 && git push --tags`) to publish the `.apk` directly on **GitHub Releases** for your friends to download.
