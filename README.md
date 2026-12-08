# Brand Studio App (Phase 1 Foundation)

Multi-brand, multi-user graphical platform for **Future Vision**, **NERDIT**, **Shaurya Creation**, **Akruti Sarees**, and new client brands.

## Quick Start (Local Graphical Preview)

```powershell
cd brand-studio-app
npm install
npm run dev
```

Open the local Vite URL (default `http://localhost:5175`). Use the top-right **Role Switcher** to test `Super Admin`, `Admin Manager`, `Brand Manager`, `Creator`, and `Client Reviewer` access scopes live.

## Verify Tests & Build

```powershell
npm run typecheck
npm test
npm run build
```

## Connect Live Google Cloud / Firebase

1. Create a Firebase project (recommended: dedicated project separate from `future-vision-skill-learning`).
2. Enable **Authentication**, **Firestore**, **Storage**, **Hosting**, and **Cloud Functions / Cloud Scheduler**.
3. Copy `.env.example` values into `apps/web/.env.local` with your `VITE_FIREBASE_*` keys.
4. Deploy security rules, web app, and backend scheduler:
   ```powershell
   firebase deploy --project <your-project-id>
   ```
