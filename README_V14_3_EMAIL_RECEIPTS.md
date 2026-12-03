# V14.3 – Automatic email QR receipt notifications + optional manual WhatsApp

## Design

- Parent pays via DuitNow and selects JPG, PNG or PDF proof (max 5 MB).
- Signed-in parent submits via `submit-qr-class-payment` Edge Function.
- Edge Function emails the actual attachment using Gmail SMTP (TLS port 465) to **two** addresses specified in the secret `QR_EMAIL_RECIPIENTS`.
- No Supabase Storage, database BLOB or client-side persisted receipt. The email provider itself retains transmitted mail and attachments under its policies.
- Upon SMTP acceptance for both recipients, request becomes Pending Verification, **not Paid**.
- Teacher reviews emailed receipt, independently checks bank statement, and Approves or Rejects inside Teacher Portal via existing restricted `review-qr-class-payment`.
- After submission parent optionally opens WhatsApp to either known recipient using a prefilled text message. Parent must attach the receipt and press Send. No WhatsApp Cloud API / paid WhatsApp templates.
- FPX/Billplz remains unchanged.

## Deployment

1. Back up your live GitHub repository before replacing the website files. Upload the **contents** of `scrabble-class-management-main/`, not the directory itself as a nested folder.
2. QR Edge Function **v4** was deployed separately in Supabase (project `mzqfpdyjvhpqicbgmvfe`). Do not redeploy the old WhatsApp function from a previous ZIP.
3. The `supabase/functions/submit-qr-class-payment/index.ts` source in this ZIP must be kept aligned with the deployed SMTP function before any future redeployment.
4. In Supabase Dashboard > Edge Functions > Secrets, add (never commit credentials to GitHub):
   - QR_EMAIL_SMTP_USERNAME = pixellynxsports@gmail.com
   - QR_EMAIL_SMTP_APP_PASSWORD = a Google 16-character App Password (not Gmail login password)
   - QR_EMAIL_SMTP_HOST = smtp.gmail.com (optional, default)
   - QR_EMAIL_SMTP_PORT = 465 (optional, default)
   - QR_EMAIL_RECIPIENTS = first@example.com,second@example.com (REPLACE BOTH)
5. Confirm both recipients have granted permission to receive academy payment information and keep their email accounts secure.
6. Use a test parent linked to a test student with a genuinely payment-due package. Do **not** transfer real money for the test.
7. Check both inboxes, ensure the attachment opens and matches the submission reference, then test Teacher Portal review against a safe test record only.

## Important constraints

- Supabase Auth's Gmail SMTP is **not automatically shared** with Edge Functions; add the App Password as a new private secret.
- Until all three required secrets are configured, QR submission **fails closed**; parents must use FPX or contact teacher.
- Successful SMTP acceptance does not guarantee inbox delivery. Gmail also imposes volume/attachment limits.
- Avoid sending confidential receipt files to unauthorized recipient addresses.
- The QR Payment page already displays a bank QR. Until email integration is successfully tested, consider hiding QR checkout or prominently warning parents not to pay via QR.
