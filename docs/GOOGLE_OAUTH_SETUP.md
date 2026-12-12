# Google OAuth Setup Guide for CareerLoop

CareerLoop uses **NextAuth v4** (`next-auth@^4.24.15`) with the built-in Google Provider configured in `src/lib/auth.ts`.

## Required Environment Variables

Add these to `.env` (local) or your deployment secret manager (production):

```env
GOOGLE_CLIENT_ID=""
GOOGLE_CLIENT_SECRET=""
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="replace-with-a-random-32-byte-secret-value"
```

- Generate `NEXTAUTH_SECRET` with: `openssl rand -base64 32`
- Never expose `GOOGLE_CLIENT_SECRET` or `NEXTAUTH_SECRET` to client-side code (`NEXT_PUBLIC_*`).
- If `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are unset, CareerLoop gracefully disables Google Sign-In while keeping email/password authentication operational.

## 1. Create a Google Cloud Project & OAuth Consent Screen

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a project for CareerLoop.
3. Go to **APIs & Services -> OAuth consent screen**.
4. Choose **External** (or **Internal** if restricted to a single Google Workspace organization).
5. Fill in **App name** (`CareerLoop`), **User support email**, and **Developer contact email**.
6. Under **Scopes**, request only the minimal identity scopes:
   - `openid`
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`
7. While in **Testing** mode, add test Google accounts under **Test users**. When ready for public learners, submit for publishing/verification.

## 2. Create OAuth 2.0 Client Credentials

1. Go to **APIs & Services -> Credentials -> Create Credentials -> OAuth client ID**.
2. Select **Web application**.
3. Configure **Authorized JavaScript origins**:
   - Local: `http://localhost:3000`
   - Production: `https://your-production-domain.com`
4. Configure **Authorized redirect URIs**:
   - Local: `http://localhost:3000/api/auth/callback/google`
   - Production: `https://your-production-domain.com/api/auth/callback/google`
5. Copy the generated **Client ID** and **Client Secret** into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

## 3. Security & Account Behavior

- **PKCE & State**: Configured via `checks: ["pkce", "state"]`.
- **Account Selection**: Uses `prompt: "select_account"` so users can always pick their Google account.
- **Verified Email Only**: Rejects Google profiles where `email_verified !== true`.
- **No Redundant Email Verification**: First-time Google users with verified email are created with `emailVerified: new Date()` and `passwordHash: null` (no dummy password).
- **No Unsafe Auto-Linking**: If a Google login matches an existing password-based account email, sign-in is blocked with `OAuthAccountNotLinked` rather than silently linking accounts.
- **Role Safety**: Public Google sign-up only creates `TRAINEE` accounts; `TRAINING_PROVIDER`, `EMPLOYER`, `GOVERNMENT_ADMIN`, and `SYSTEM_ADMIN` roles remain database-authoritative and subject to administrative approval.
