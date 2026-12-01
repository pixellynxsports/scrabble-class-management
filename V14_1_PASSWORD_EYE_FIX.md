# Banting Scrabble Academy V14.1 — Login password visibility refinement

This is the **complete V14 real website source** with only the login-eye presentation/animation refined. V14 QR/WhatsApp production setup is **still required**; see `README_V14_DEPLOY_FIRST.md`.

## Changes
- Teacher and Parent tabs share the existing `#loginPassword` and `#scPasswordToggle`; the existing authentication code is unchanged.
- Eye button is now fixed inside the **left end** of the password input, vertically centred, with reserved space for typed text and placeholder.
- Override the existing `.login-card button {width:100%}` rule that made the eye's clickable area as wide as the field and pushed its drawing to the centre.
- Disable the global button active translateY movement for this control. A 240ms subtle shrink-and-return animation applies to the icon only.
- Keep entered password unchanged when toggling, update accessible labels/pressed state, focus the input, and honour reduced-motion settings.
- Browser cache-version query on the two edited assets has been changed to `20261125.14.1`.

## Deployment and verification
1. Back up the current live GitHub Pages site. Keep all files and directories in the ZIP.
2. Replace/update the **contents** of `scrabble-class-management-main` at your GitHub Pages publish root. Do not put the parent folder in an unintended extra nested path.
3. Force refresh once (Ctrl+Shift+R) after GitHub Pages has redeployed; the new version query helps browsers fetch the updated assets.
4. Check Teacher Login and Parent Login on desktop/mobile and light/night themes. Eye starts hidden, click shows password, click hides; check no layout jump and no text loss.
5. Separately complete V14's Supabase migration, Edge Function, WhatsApp Business sender and live payment verification requirements in `README_V14_DEPLOY_FIRST.md`. Updating GitHub files alone does not deploy those services. Do not enable live QR submissions until end-to-end verified.
