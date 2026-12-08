# DuitNow QR class receipts

Parents can pay RM50 for their first four-class package. A further RM50 package becomes available when the student has used all four classes in the current paid package. The Parent Portal uses the cycle returned by the server.

## Payment and review

1. The parent selects **Pay**, then **Continue with DuitNow QR**. The server checks the parent–student link, package eligibility, existing payment requests and the Gmail connection before showing the merchant QR.
2. After paying, the parent selects a JPG, PNG or PDF up to 5 MB and clicks **Submit Payment Receipt**. The submission function checks eligibility again and emails the attachment to both academy recipients. It processes the file in memory. Supabase stores the request reference, receipt filename, type and size, package, delivery status and review details.
3. The teacher opens the attachment in email, checks the bank credit, then opens **Teacher Portal → Payments → Review QR Payments**. The email's Submission ID matches the portal's Request reference.
4. **Approve Payment** records the verified RM50 for the indicated cycle. **Reject** records the reason and allows a fresh submission. A pending request can be opened in the Parent Portal to refresh the teacher's decision.

## Deployment

Upload the revised website files to the existing GitHub Pages project. The server source is in `supabase/functions/submit-qr-class-payment/index.ts`. The approval endpoint is `review-qr-class-payment`. Both endpoints authenticate the user. A fresh project requires the class-payment SQL in `supabase/sql/20261125_qr_class_payments.sql` and the project's existing student, package, payment and parent-account tables.

Set these private values under Supabase **Edge Functions → Secrets** for QR receipt delivery.

| Name | Value |
| --- | --- |
| `QR_EMAIL_SMTP_USERNAME` | Sending Gmail address |
| `QR_EMAIL_SMTP_APP_PASSWORD` | Gmail app password for that sender |
| `QR_EMAIL_RECIPIENTS` | Two different academy email addresses, separated by a comma |

The function uses Gmail SMTP on port 465. The account-recovery SMTP settings are separate. A Gmail connection check verifies login. A full delivery test also checks that both attachments arrive and that approval updates the intended test package.
