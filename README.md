# Dchat — Real-Time Messaging & Authentication Architecture

A mobile-first, real-time messaging application built with a **Next.js** frontend deployed on **Vercel** and a **Node.js (CommonJS) + Express + Socket.io + MongoDB** backend deployed on **Render**.

---

## Core Features

* **Real-Time Messaging & Media:** Instant messaging powered by Socket.io with support for rich media (audio, video, GIFs, stickers, and sketches), message quoting/replies, and clear sender identification (avatars and initials).
* **Privacy-First Discovery:** Manual search-only friend discovery without automatic friend suggestions.
* **Notifications & Mobile-First UI:** Glassmorphic notification toast banners, browser/system notifications for incoming messages and requests, and responsive layouts tailored for mobile and desktop.
* **Dual Authentication Flows:**
  * **Credential Auth (`/api/auth/signup` & `/api/auth/login`):** Supports registration and sign-in via email or username with password hashing (`bcryptjs`) and validation.
  * **Google OAuth 2.0 (`/api/auth/google`):** Uses Google Identity Services (GIS) on the client to obtain an ID token and verifies it server-side with `google-auth-library` (`OAuth2Client.verifyIdToken`), automatically provisioning new users with a unique username or linking existing accounts by verified email.
* **Session & Activity Auditing (`ActivityLog`):** Records authentication events (`SIGNUP`, `LOGIN`) along with client IP address (`x-forwarded-for` or socket remote address) and `user-agent` device info, retrievable via `/api/auth/history/:userId`.

---

## Security & Authentication Details

* **Separate Login Pathways:** Credential login (`/api/auth/login`) validates password hashes via `bcrypt.compare`, while Google OAuth (`/api/auth/google`) relies on cryptographic ID token verification against the configured Google Client ID (`audience`) rather than user-entered passwords.
* **Auto-Provisioned Passwords for OAuth Users:** When a new user signs up via Google OAuth, a strong random password is generated and hashed with `bcryptjs` before saving to MongoDB so the schema requirement is satisfied without exposing a usable static password.
* **Token Audience & Email Verification:** `verifyIdToken` checks token signature, expiry, and `audience` match against the configured Client ID, and extracts a normalized, verified email address.
* **Activity Logging:** Every signup and login (both credential-based and Google OAuth) logs an `ActivityLog` entry capturing `user`, `action`, `ipAddress`, and `deviceInfo`.
* **Secret Hygiene & Rotation:** Keep sensitive credentials (`GOOGLE_CLIENT_SECRET`, database URIs, etc.) exclusively in hosting environment variables rather than committing secrets to Git. If a `client_secret` is ever exposed in chat, logs, or screenshots, rotate/reset it immediately in Google Cloud Console and update the backend environment variable.

---

## Environment Variables (Vercel & Render)

### Vercel (Frontend)
Configure these directly in **Vercel -> Project Settings -> Environment Variables**, then trigger a redeploy so `NEXT_PUBLIC_*` values are embedded into the frontend bundle:

| Variable | Purpose | Value / Notes |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Google Identity Services (GIS) client ID for rendering the Google sign-in button and requesting ID tokens | `1090878611850-o45upeglt8gfpklki73kj4mukgs90416.apps.googleusercontent.com` *(Client ID only — never paste JSON or `client_secret` here)* |
| `NEXT_PUBLIC_API_URL` *(or your frontend API base var)* | Points the Next.js frontend to the Render backend | `https://dchat-1-r3uu.onrender.com` (or `/api` path as configured in your frontend client) |

### Render (Backend)
Configure these directly in **Render -> Service -> Environment**, then save changes and redeploy:

| Variable | Purpose | Value / Notes |
| :--- | :--- | :--- |
| `GOOGLE_CLIENT_ID` | Server-side audience verification in `OAuth2Client.verifyIdToken` | `1090878611850-o45upeglt8gfpklki73kj4mukgs90416.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | OAuth web client secret (rotate if previously exposed) | `GOCSPX-...` *(reset in Google Cloud Console if shared/exposed)* |
| `CLIENT_URL` | Allowed frontend origin for CORS / cross-origin requests | `https://dchat-frontend-o95a.vercel.app` |
| `MONGODB_URI` *(or your DB var)* | MongoDB connection string for `User` and `ActivityLog` models | Your MongoDB Atlas connection URI |

### Google Cloud Console Checklist
* **Authorized JavaScript origins:** Include `https://dchat-frontend-o95a.vercel.app` (and `http://localhost:3000` if testing locally).

---

## Project Structure & Runtime Notes

* **CommonJS Backend:** Because `backend/package.json` specifies `"type": "commonjs"`, backend route files use `require(...)` and `module.exports` rather than ES module `import`/`export` syntax.
* **Key Backend Files:**
  * `backend/package.json` — Dependencies including `express`, `mongoose`, `bcryptjs`, `cors`, `dotenv`, `nodemailer`, `socket.io`, and `google-auth-library`.
  * `backend/routes/authroute.js` — `/signup`, `/login`, `/google`, and `/history/:userId` endpoints.
  * `backend/models/User.js` & `backend/models/ActivityLog.js` — User profile and authentication audit schemas.
