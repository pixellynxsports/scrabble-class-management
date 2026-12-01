# Banting Scrabble Academy — Parent Add Student V13

## Scope

This update is based on the latest uploaded real website ZIP (`scrabble-class-management-main (2)(1).zip`), **not** the offline demonstration. It adds an authenticated **Add Student** action inside the existing Parent Hub V10 interface.

## Parent flow

1. The signed-in parent sees **Add Student** beside their child selector (or in a compact bar if they currently have only one or no approved child).
2. The full existing-parent registration form displays their authenticated parent name, email and WhatsApp as non-editable account information.
3. The parent enters the new student's name, optional school and age, Scrabble experience, preferred class time, optional emergency contact, and confirms the declaration.
4. Submitting invokes the existing Supabase Edge Function **`submit-student-registration`**, using `registration_type: 'existing_parent'`. The existing session is reused. No new parent account is created.
5. The application is stored as **Pending Review** in `student_registrations`; the student does not appear in the active selector immediately.
6. The teacher reviews it via **Teacher Portal → New Registrations**, powered by `review-student-registration`. On approval that existing function assigns a Student ID, inserts a `students` record and inserts the parent's existing `user_id` and the new `student_id` into `parent_students`.
7. After approval, refresh the Parent Portal or sign in again. The new child should appear alongside existing children, each with separate attendance and payments.

The teacher's **View Parent Portal** preview remains read-only and does not render or permit the Add Student action.

## Files changed from the uploaded ZIP

- `academy-parent-hub-v10.js`: mounts the Add Student button after each dynamic parent render, with separate zero/single/multiple-child and teacher-preview behaviour.
- `registration.js`: opens the full linked-child form with authoritative parent account information, emergency contact, duplicate-click prevention, validation, pending-review confirmation, and clearer server errors. Existing new-parent registration and teacher-review entry points remain present.
- `index.html`: adds the stylesheet and revisions to the two modified JavaScript asset URLs.
- `academy-parent-register-v13.css`: new responsive light/dark presentation for the button and account/registration form.
- This release note (new).

**No existing Supabase SQL file, Edge Function, tournament, attendance, certificate, payment, or authentication configuration file was changed.**

## Asset caching

The updated files use a new version query string on their `<script>` and `<link>` tags (`?v=20261124.13`). This is **cache busting**, so browsers request the changed files after deployment while unaffected assets can remain cached. It does not flush Supabase or change storage caching; no global no-cache setting is introduced.

## Deployment / staging checklist

1. Back up the deployed GitHub repository and database before release. Deploy this ZIP to a **staging copy** first. Keep the directory structure unchanged and publish the updated `index.html`, `registration.js`, `academy-parent-hub-v10.js`, and the new stylesheet together.
2. Ensure the existing Supabase migration `supabase/sql/20260929_student_registration.sql` has been applied in the **correct Supabase project**. Do not blindly re-run migrations in production.
3. Verify the `submit-student-registration` and `review-student-registration` Edge Functions are deployed and configured in that project. The ZIP contains the existing functions but **uploading GitHub Pages files does not deploy Edge Functions**.
4. Use a **test parent account** with one existing test child. Sign in as parent, register another fictional/test child, and confirm a row appears in `student_registrations` with the current parent's `parent_user_id`, status `Pending Review`, and the new child's details.
5. In the Teacher Portal, approve that test application. Confirm the resulting new `students` row and `parent_students` link reference the *same existing parent_user_id*. Verify no duplicate parent account was created.
6. Sign in as that parent again / refresh. Both test children should appear; verify their individual attendance, packages, and payment histories remain separate.
7. Test a parent with multiple students; a parent with no approved students; teacher preview (button absent); both themes on desktop and mobile; validation and rejection/error handling.
8. Check the browser Network panel to ensure `registration.js?v=20261124.13`, `academy-parent-hub-v10.js?v=20261124.13`, and `academy-parent-register-v13.css?v=20261124.13` are loaded after deployment.

## Verification already performed (offline, using synthetic records)

- 24 local in-memory Chromium assertions passed across the zero/one/two-child layouts, light/night modes and responsive sizes; additionally covers form data payload, declaration validation, simulated Edge Function response, failure, modal cancellation, re-rendering, and teacher preview restrictions.
- `registration.js` and `academy-parent-hub-v10.js` passed `node --check` JavaScript syntax checks.
- Offline test used a fake Supabase client only to verify what the frontend invokes. **No live Supabase registration or approval was performed.**

**Release status:** ready for staging testing, not yet certified for live deployment. The actual Supabase end-to-end outcome depends on the deployed functions, permissions and database schema.
