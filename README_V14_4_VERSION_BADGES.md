# V14.4 — Version labels on login and teacher navigation

## What changed

- Login page: a small, neutral `v14.4` label aligned with the secure-records message at the bottom of the login card.
- Teacher Portal (desktop): a quiet `APPLICATION VERSION  v14.4` row in the bottom sidebar footer, beneath the academy name.
- Teacher Portal (mobile): a compact version pill next to the academy name in the navigation header, because the sidebar footer is hidden on small screens.
- Day / Night / Auto themes and narrow mobile layouts are supported.

## Keep the version current on every update

**Change just one value** in `index.html` whenever releasing a new website version:

```html
<meta name="sc-release-version" content="14.4">
```

All version labels read this single value. Do not edit the labels in multiple places.
If you modify `academy-version-v14-4.css` in a later release, update its query parameter in `index.html` to force browsers to load the new styling.

## Scope and deployment

This release is based on the complete V14.3 automatic email + optional manual WhatsApp website ZIP. No login, teacher portal, parent portal, payment business logic, Edge Function, Supabase table, or credential has been modified.

Replace your GitHub Pages website files with the **contents** of the inner `scrabble-class-management-main` folder. The nested folder itself should not be uploaded as another directory level. Keep your existing configuration and private keys out of public commits.

**The automatic QR-email system still needs its Supabase Gmail SMTP secrets, two recipients, and a successful test before accepting real QR payments.**
