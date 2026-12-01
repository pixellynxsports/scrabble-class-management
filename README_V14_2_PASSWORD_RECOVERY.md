# V14.2 — Forgot Password (Teacher and Parent)

## Included changes
- `index.html`: Forgot Password action next to the login password input; shared by both login tabs. Accessible recovery dialog.
- `academy-recovery-v14-2.js`: calls `supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: .../reset-password.html })` with neutral success/error states.
- `reset-password.html` + `academy-reset-password-v14-2.js`: separate recovery landing page using the existing Supabase Auth project; validates recovery link, checks password confirmation, calls `updateUser({password})` and signs out local session after success.
- `academy-recovery-v14-2.css`: scoped, responsive light/night recovery styling.
- Cache-busting query `?v=20261126.14.2` for all new assets. No cache-disabling service worker.
- All V14.1 QR payment, teacher verification, registration, attendance and Billplz source files retained unchanged.

## Supabase setup — user has entered these values already
- Authentication → URL Configuration → Site URL: `https://pixellynxsports.github.io/scrabble-class-management/`
- Redirect URLs: `https://pixellynxsports.github.io/scrabble-class-management/reset-password.html`
- Authentication → Emails → SMTP Settings → Custom SMTP: ON, using your private Gmail App Password and sender `pixellynxsports@gmail.com`.
- Do **not** put the Gmail App Password in the ZIP or public GitHub repository. It belongs only in the private Supabase SMTP settings.

## Deployment
1. Backup the current GitHub Pages source before changing anything. Unzip and place the **contents** of `scrabble-class-management-main/` into the same existing GitHub Pages publishing directory. Make sure `reset-password.html` is at `.../scrabble-class-management/reset-password.html`, not in an extra nested folder.
2. Wait for Pages deployment. Verify `reset-password.html` is publicly accessible and website assets load. Then use the Parent or Teacher Login → Forgot Password modal with a test account email.
3. Check the test mailbox, open the actual email link, set a new password, and sign back in. Test both login roles. Test invalid links and rate limits, if feasible. Never share passwords or recovery URLs containing tokens.
4. Supabase custom SMTP being ON means settings are saved, **not** that Gmail delivery is proven. Gmail app-password SMTP is a budget-friendly trial option and may be limited, flagged or blocked. Check email delivery and Supabase Auth logs. For reliable production service to many parents, consider an authenticated transactional sender with an owned sending domain later.
5. Existing V14 QR/payment code still requires its separate Supabase migration/Edge Function deployment and WhatsApp Business Platform setup, as described in `README_V14_DEPLOY_FIRST.md`. This ZIP does not configure those external services.

## Security / behaviour
- The reset request has a neutral response so it does not announce whether an email address is registered.
- A valid Supabase recovery session is required to update a password. An existing signed-in session is not accepted as a recovery link on its own.
- Never expose SMTP secrets or Supabase service-role credentials in the frontend. The existing publishable Supabase key is designed for clients.
- On users who must complete an initial temporary-password change (Parent accounts), the original first-login flow is still authoritative; the password recovery feature does not bypass it.
