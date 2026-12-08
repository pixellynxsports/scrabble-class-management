# Banting Scrabble Academy V14 — full integration package

**Historical V14 release.** The current DuitNow QR deployment and payment rules are in [QR class receipt setup](README_V14_3_EMAIL_RECEIPTS.md).

**Version:** 2026-11-25.14  
**Base:** V13 full real website (existing Parent Hub, teacher records, student registration, FPX/Billplz, attendance and certificates retained)  
**IMPORTANT:** The ZIP is a deployable *source package*, not a completed live deployment. Uploading the files to GitHub Pages **does not apply SQL migrations, deploy Supabase Edge Functions, register a WhatsApp Business Platform sender, configure Meta-approved templates or perform any payments.** Do not claim production functionality before staging tests.

## Included features

1. Existing parent's **Add Student** application retained from V13, with teacher registration review and linking to the *same parent account* after teacher approval. No duplicate parent login.
2. Parent Portal payment selection: compact FPX/Billplz button plus compact DuitNow QR button. Existing Billplz flow unchanged except an additive guard to prevent starting FPX if QR submission for the same cycle is pending.
3. DuitNow QR screen uses the **user-supplied Pixel Lynx Sports Enterprise QR**. `assets/sc-duitnow-payment-qr-focus.png` is a crop of the original solely for on-screen scan legibility; the **unchanged full QR** is provided in `assets/sc-duitnow-payment-qr.png` for saving. Parents must verify merchant and enter RM50 in their bank app.
4. QR receipt selection once, JPG/PNG/PDF up to 5 MB. Server validates the authenticated parent/student link, real class-package eligibility, file size and basic file signature, and prevents duplicate outstanding QR submissions. **No receipt file goes to Supabase Storage, localStorage, or the payments database.** The backend uploads receipt media to Meta and sends a WhatsApp message with a media-header template to the configured reviewer.
5. The server records only payment **metadata** as `Pending Verification` when WhatsApp's API accepts the outgoing message. **API acceptance does not guarantee delivery** to the phone; verify actual reception in WhatsApp. WhatsApp/Meta will process and temporarily retain that media according to their own policies.
6. Teacher Portal → Payments → **Review QR Payments**: compact modal, two-column searchable pending/reviewed tiles, expandable payment reference/filename/student/package, confirm-before-approve/reject, rejection reason, and single-click atomic payment recording through a server-only RPC. The teacher inspects the actual receipt **in WhatsApp**, not within Supabase/Teacher Portal.
7. Both Parent and Teacher login share a show/hide password **eye button**, preserving the text and existing login/account logic.
8. Edited assets referenced with `?v=20261125.14`, plus updated `cache.json`. These **invalidate stale browser asset references** after deployment; `cache.json` by itself is a release manifest, not a service worker or a speed booster. Original page caching still works normally.

## What has NOT been done by creating this ZIP

- No code was pushed to the user's GitHub repository.
- No live Supabase database migration or Edge Function deployment was performed.
- No WhatsApp sender or approved templates were configured, and no message was sent to +60 10-545 1997.
- No real FPX/QR transaction, bank settlement, receipt message delivery or end-to-end teacher approval was performed.
- No production reliability or "100% bug-free" guarantee is possible without a controlled live/staging test.

## Deployment order — do not skip

**0. Backup.** Export the deployed website repository and take a Supabase DB backup. Stage the changes on a separate test deployment with a test account. Preserve the existing website's `supabase-config.js` and its public project reference; never expose secret keys in the repo. Take care if V13 features or Supabase migrations have not yet been deployed.

**1. Apply SQL to the correct Supabase project.** Confirm that the existing student, payments, parent, `payment_requests` and `public.is_teacher()` infrastructure is present; run `supabase/sql/20261125_qr_class_payments.sql` in SQL Editor, or deploy via your normal migration workflow. It adds `qr_class_payment_submissions` and the server-only atomic `review_qr_class_payment` RPC. Do not blindly reapply old migrations. Database state/legacy duplicate cycles must be checked first.

**2. Set up the messaging sender.** Keep +60 10-545 1997 as **the recipient**, running normal WhatsApp as before. You will need a separate, Meta-supported **WhatsApp Business Platform/Cloud API sender**, a long-lived access token, a phone number ID, sender/recipient permissions and approved templates. The recipient should consent to these operational notifications. Use approved **Utility templates** if Meta accepts their category. Template approval and any messaging charges are outside the ZIP.

Create *two* approved templates, one with an **IMAGE header** (for JPG/PNG receipts) and one with a **DOCUMENT header** (for PDF receipts). The templates must have **exactly seven BODY text placeholders, in this order**:

```
Scrabble Class Payment Receipt
Student: {{1}}
Student ID: {{2}}
Parent: {{3}}
Package: Cycle {{4}} - next 4 classes (dates to be confirmed)
Amount: RM{{5}}
Bank transaction reference: {{6}}
Submission reference: {{7}}
Please verify the actual RM50 transfer in the bank account before approving.
```

Use the appropriate media header, choose the correct approved language, and copy the exact approved template names to Supabase secrets. No class dates are invented: when future dates are not scheduled the status is "dates to be confirmed".

**3. Set Supabase Edge Function environment secrets.** Use the Dashboard/CLI secret manager; **never put values in this ZIP or in GitHub Pages code**. Existing Supabase project secret keys must remain configured as needed by its existing Edge Functions. New secrets:

| Key | Value / purpose |
| --- | --- |
| `WHATSAPP_CLOUD_ACCESS_TOKEN` | Long-lived Cloud API token for the separate sender |
| `WHATSAPP_PHONE_NUMBER_ID` | Meta-assigned WhatsApp Business sender phone number ID |
| `WHATSAPP_REVIEWER_NUMBER` | `60105451997` — father's receiving WhatsApp |
| `WHATSAPP_QR_IMAGE_TEMPLATE` | Approved image-header template's exact name |
| `WHATSAPP_QR_DOCUMENT_TEMPLATE` | Approved document-header template's exact name |
| `WHATSAPP_TEMPLATE_LANGUAGE` | Approved template language code, e.g. `en` |
| `WHATSAPP_GRAPH_API_VERSION` | Meta Graph API version supported by your account, e.g. `v23.0` |

**4. Deploy the Supabase Edge Functions** from the project's `supabase` directory, targeting the *correct* Supabase project. Example commands (adapt for your project and CLI):

```sh
supabase functions deploy submit-qr-class-payment
supabase functions deploy review-qr-class-payment
supabase functions deploy create-class-payment
```

Both new functions must verify the signed-in JWT (`supabase/config.toml` includes `verify_jwt = true`). `create-class-payment` has a new QR-pending interlock; its original Billplz flow remains. Confirm previously existing V13 `submit-student-registration` and `review-student-registration` are deployed if you plan to use Add Student, as GitHub Pages will not deploy them.

**5. Deploy the complete website** from the inner `scrabble-class-management-main` directory to the GitHub Pages publishing root, preserving relative paths. Do not upload the ZIP itself as a website page. Confirm in DevTools Network that the V14 CSS and JS are loaded with the new query version. Existing unchanged CSS/JS files may retain their previous asset versions and caches.

**6. Run a staged end-to-end test** before replacing production:

- Confirm Parent and Teacher login; hide/reveal/hide password, keyboard and phone use; error/auth flows unchanged.
- Existing parent submits second child, teacher approves in **New Registrations**, and the child appears under the same parent without changing earlier student records. Do not use real students in staging if the database is production.
- Student with four *recorded* classes opens Pay RM50; select FPX and confirm the existing Billplz route opens (only use a sandbox/test setup for payment testing).
- Select QR; scan code, make a controlled test transfer *only when the production bank and messaging configuration are intentionally in use*, select a valid JPG/PNG/PDF receipt and submit once; verify the correct request appears in Supabase and the corresponding media reaches father's real WhatsApp.
- Confirm the QR request displays Pending Verification without advancing the cycle.
- Teacher checks the bank account and WhatsApp receipt, opens Payments → Review QR Payments, finds the correct student and reference, confirms Approve. Check the new Paid row in `payments`, next-cycle UI, and Reviewed history. Repeated approval must fail safely.
- Test Reject with a reason, and resubmit a fresh receipt after rejection. Test invalid upload, network error, missing WhatsApp template, and a duplicate pending request.
- Test two linked children and confirm the other child's package remains unchanged.
- Confirm payments cannot be accidentally recorded twice through the teacher's legacy Record Payment action when QR is pending.
- Check light/dark, 320/390 desktop layouts, existing order management, attendance, tournaments and PDF/certificates.

## Important operational limitations

- This release does **not** set up a WhatsApp delivery-status webhook. An accepted Cloud API message can still fail later. The submitted status means **API accepted**, not guaranteed handset delivery. If father does not receive a message, check Meta delivery status in the sender's platform and do **not** approve without verifying.
- If a function crashes during delivery, a QR request might remain in `Sending`; a teacher/admin should investigate, not automatically repeat a possible transfer. Errors return human-readable messages, and a confirmed failed attempt can be retried.
- No receipt bytes are saved in Supabase Storage. Meta's service may store/process receipt media. Keep bank screenshots restricted to the intended recipient; communicate this to parents.
- Parents must enter or confirm RM50 themselves; the merchant QR image is not a dynamic fixed-amount payment order.
- The QR flow is for the **next class package after a completed four-class cycle**. Existing initial fee and manual payment processes are preserved.
- The QR backend and payment SQL are provided but **have not been executed in a real Supabase project in this delivery**.

## Files added/updated in V14

- `index.html` — eye button markup, stylesheet and script references, cache version.
- `academy-password-eye-v14.js` — accessible password visibility.
- `academy-qr-payments-v14.js` — Parent Portal QR/FPX payment view, receipt upload; Teacher Payments compact verification panel.
- `academy-payment-v14.css` — responsive light/night design.
- `assets/sc-fpx-logo.png`, `assets/sc-duitnow-logo.png` — uploaded logos.
- `assets/sc-duitnow-payment-qr.png` — unaltered uploaded full OCTO Biz/DuitNow merchant QR.
- `assets/sc-duitnow-payment-qr-focus.png` — display-only crop for scannability.
- `supabase/sql/20261125_qr_class_payments.sql` — schema, access control and atomic approve/reject RPC.
- `supabase/functions/submit-qr-class-payment/index.ts` — parent auth, file validation, Cloud API media/template send, pending submission metadata.
- `supabase/functions/review-qr-class-payment/index.ts` — teacher auth and secure review RPC.
- `supabase/functions/create-class-payment/index.ts` — additive FPX-vs-pending-QR interlock.
- `supabase/config.toml` — authentication flags for new endpoints.
- `cache.json` — release asset manifest.
- Unchanged V13 `registration.js`, parent/student linking code, Billplz callback, order/payment proof, attendance, certificate, and rest of original website preserved.

## Test evidence

Chromium browser tests executed offline with **fictional, in-memory account/payment data**: compact teacher review in light/night at desktop/390/320, approve/reject and history transitions, PDF/JPG/PNG selection rules, QR submission payload and pending state, existing FPX button navigation, and Parent/Teacher shared login eye toggle. JS syntax and Edge Function TS syntax parsed. No live Supabase, WhatsApp, Billplz, bank, or GitHub deployment was used. **The successful browser tests do not establish 100% live functionality.**
