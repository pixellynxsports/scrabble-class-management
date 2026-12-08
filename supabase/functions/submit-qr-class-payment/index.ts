import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@9.1.1";
import { Buffer } from "node:buffer";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const maxFileSize = 5 * 1024 * 1024;
const packagePrice = 50;
const classesPerPackage = 4;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
type Database = SupabaseClient;

function readEmailSettings() {
  const username = (Deno.env.get("QR_EMAIL_SMTP_USERNAME") || "").trim();
  const password = (Deno.env.get("QR_EMAIL_SMTP_APP_PASSWORD") || "").replace(/\s/g, "");
  const host = (Deno.env.get("QR_EMAIL_SMTP_HOST") || "smtp.gmail.com").trim();
  const port = Number(Deno.env.get("QR_EMAIL_SMTP_PORT") || "465");
  const recipients = [...new Set((Deno.env.get("QR_EMAIL_RECIPIENTS") || "")
    .split(",").map(address => address.trim().toLowerCase()).filter(Boolean))];
  const validAddress = (address: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address);
  const invalid = [];
  if (!validAddress(username)) invalid.push("QR_EMAIL_SMTP_USERNAME");
  if (!password) invalid.push("QR_EMAIL_SMTP_APP_PASSWORD");
  if (recipients.length !== 2 || !recipients.every(validAddress)) invalid.push("QR_EMAIL_RECIPIENTS");
  if (host !== "smtp.gmail.com") invalid.push("QR_EMAIL_SMTP_HOST");
  if (port !== 465) invalid.push("QR_EMAIL_SMTP_PORT");
  return { username, password, host, port, recipients, invalid };
}

const mail = readEmailSettings();
// Operational status only. Do not log credentials, recipients or receipt contents.
console.info("QR receipt email settings:", mail.invalid.length ? "check " + mail.invalid.join(", ") : "configured");

function mailTransport() {
  return nodemailer.createTransport({
    host: mail.host, port: mail.port, secure: true,
    auth: { user: mail.username, pass: mail.password },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000,
    disableFileAccess: true, disableUrlAccess: true,
  });
}

async function dueCycle(db: Database, studentId: string): Promise<number | null> {
  // Same rule as calculatePaymentState in the portal. Total paid packages determine
  // which four Present records are covered, including payment records imported years ago.
  const [paid, present] = await Promise.all([
    db.from("payments").select("cycle_number", { count: "exact" })
      .eq("student_id", studentId).eq("status", "Paid")
      .order("cycle_number", { ascending: false, nullsFirst: false }).limit(1),
    db.from("attendance").select("attendance_id", { count: "exact", head: true })
      .eq("student_id", studentId).eq("status", "Present"),
  ]);
  if (paid.error || present.error || paid.count == null || present.count == null) {
    throw new Error("Unable to read package history");
  }
  if (paid.count === 0) return 1;
  if (present.count < paid.count * classesPerPackage) return null;
  return (Number(paid.data?.[0]?.cycle_number) || paid.count) + 1;
}

function receiptMime(bytes: Uint8Array, filename: string) {
  if (/\.png$/i.test(filename) && [137,80,78,71,13,10,26,10].every((b,i) => bytes[i] === b)) return "image/png";
  if (/\.jpe?g$/i.test(filename) && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (/\.pdf$/i.test(filename) && new TextDecoder().decode(bytes.subarray(0,5)) === "%PDF-") return "application/pdf";
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST required." }, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!/^Bearer \S+$/i.test(auth)) return json({ error: "Please sign in as a parent." }, 401);
  if (Number(req.headers.get("Content-Length")) > maxFileSize + 100000) {
    return json({ error: "Choose a receipt of 5 MB or less." }, 413);
  }
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const publicKey = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default || Deno.env.get("SUPABASE_ANON_KEY");
    const serverKey = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !publicKey || !serverKey) return json({ error: "Payment service is unavailable." }, 503);
    const caller = createClient(url, publicKey, { global: { headers: { Authorization: auth } } });
    const { data: identity, error: authError } = await caller.auth.getUser(auth.slice(7));
    if (authError || !identity.user) return json({ error: "Please sign in again." }, 401);

    let form: FormData;
    try { form = await req.formData(); }
    catch { return json({ error: "Please use the payment form in the Parent Portal." }, 400); }
    const action = form.get("action") ?? "submit"; // Existing clients submit without an action.
    const studentId = form.get("student_id");
    if ((action !== "prepare" && action !== "submit") || typeof studentId !== "string" ||
        !studentId.trim() || studentId.length > 32) return json({ error: "Choose a student and payment action." }, 400);
    const db = createClient(url, serverKey);
    const [parent, link, student] = await Promise.all([
      caller.from("parent_accounts").select("parent_name,active").eq("user_id", identity.user.id).maybeSingle(),
      caller.from("parent_students").select("student_id").eq("parent_user_id", identity.user.id).eq("student_id", studentId).maybeSingle(),
      db.from("students").select("student_name,active").eq("student_id", studentId).maybeSingle(),
    ]);
    if (parent.error || link.error || student.error) return json({ error: "Could not check the parent and student records." }, 503);
    if (!parent.data || parent.data.active === false || !link.data) return json({ error: "An active parent account linked to this student is required." }, 403);
    if (!student.data || student.data.active === false) return json({ error: "Student is inactive or unavailable." }, 404);

    const cycle = await dueCycle(db, studentId);
    if (cycle === null) return json({ error: "The current package still has classes remaining." }, 409);
    const expectedCycle = form.get("cycle_number");
    if (expectedCycle !== null && String(cycle) !== expectedCycle) {
      return json({ error: "The package has changed. Refresh your portal and check its payment status." }, 409);
    }
    const [paid, bill, prior] = await Promise.all([
      db.from("payments").select("payment_id").eq("student_id", studentId).eq("cycle_number", cycle).eq("status", "Paid").limit(1),
      db.from("payment_requests").select("status").eq("student_id", studentId).eq("cycle_number", cycle).in("status", ["Pending","Paid"]).limit(1),
      db.from("qr_class_payment_submissions").select("id").eq("student_id", studentId).eq("cycle_number", cycle)
        .in("status", ["Sending","Pending Verification","Approved"]).limit(1),
    ]);
    if (paid.error || bill.error || prior.error) return json({ error: "Could not check existing payments. Please contact the teacher." }, 503);
    if (paid.data?.length) return json({ error: "This package is already paid." }, 409);
    if (bill.data?.length) return json({ error: "There is already an FPX bill for this package. Please check with the teacher." }, 409);
    const duplicate = () => json({ error: "A QR payment is already on record for this package. Refresh the portal to check its status." }, 409);
    if (prior.data?.length) return duplicate();
    if (mail.invalid.length) return json({ error: "DuitNow QR receipt email is unavailable. Please contact the teacher." }, 503);

    if (action === "prepare") {
      // Check Gmail login before showing a QR code. This sends no email and creates no payment.
      const transport = mailTransport();
      try { await transport.verify(); }
      catch { return json({ error: "The academy email service is unavailable. Please check with the teacher before paying." }, 503); }
      finally { transport.close(); }
      return json({ success: true, cycle_number: cycle, amount: packagePrice });
    }

    const receipt = form.get("receipt");
    if (!(receipt instanceof File)) return json({ error: "Select a JPG, PNG or PDF receipt." }, 400);
    if (receipt.size < 10 || receipt.size > maxFileSize) return json({ error: "Choose a receipt between 10 bytes and 5 MB." }, 413);
    const bytes = new Uint8Array(await receipt.arrayBuffer());
    const mime = receiptMime(bytes, receipt.name);
    if (!mime) return json({ error: "Choose a genuine JPG, PNG or PDF with its original extension." }, 400);
    const receiptName = receipt.name.replace(/[^\w. ()-]/g, "_").slice(0, 120) || "receipt";
    const bankRef = String(form.get("bank_reference") || "").trim().slice(0, 80);
    const { data: row, error: insertError } = await db.from("qr_class_payment_submissions").insert({
      parent_user_id: identity.user.id, student_id: studentId, student_name: student.data.student_name,
      parent_name: parent.data.parent_name, cycle_number: cycle, amount: packagePrice, bank_reference: bankRef || null,
      receipt_name: receiptName, receipt_mime: mime, receipt_bytes: receipt.size, status: "Sending", notification_channel: "email",
    }).select("id").single();
    if (insertError?.code === "23505") return duplicate();
    if (insertError || !row) return json({ error: "Could not create the receipt submission. Please contact the teacher." }, 503);

    const singleLine = (value: string) => String(value ?? "").replace(/[\r\n\t]+/g, " ").trim();
    const text = [
      "Banting Scrabble Academy – DuitNow QR payment receipt",
      "Student: " + singleLine(student.data.student_name),
      "Student ID: " + singleLine(studentId),
      "Parent: " + singleLine(parent.data.parent_name),
      "Package cycle: " + cycle,
      "Amount: RM50.00",
      "Bank reference: " + (singleLine(bankRef) || "Not supplied"),
      "Submission ID: " + row.id,
      "",
      "Check the RM50 credit in the business bank account before approving this request in Teacher Portal → Payments.",
    ].join("\n");
    const transport = mailTransport();
    let messageId = "";
    let acceptedCount = 0;
    try {
      const sent = await transport.sendMail({
        from: { name: "Banting Scrabble Academy", address: mail.username },
        to: mail.recipients[0], bcc: mail.recipients[1],
        subject: "QR payment receipt for " + singleLine(student.data.student_name) + " (" + singleLine(studentId) + ")",
        text, attachments: [{ filename: receiptName, content: Buffer.from(bytes), contentType: mime }],
      });
      const accepted = new Set((sent.accepted || []).map((address: unknown) => String(address).toLowerCase()));
      if (!mail.recipients.every(address => accepted.has(address))) throw new Error("Recipient acceptance incomplete");
      acceptedCount = accepted.size;
      messageId = String(sent.messageId || "").slice(0, 250);
    } catch {
      await db.from("qr_class_payment_submissions")
        .update({ status: "Delivery Failed", delivery_error: "Email acceptance for both recipients could not be confirmed." })
        .eq("id", row.id).eq("status", "Sending");
      return json({ error: "Receipt email could not be confirmed. Give the teacher this reference: " + row.id + ". Please do not pay again." }, 502);
    } finally { transport.close(); }

    // Keep the same request reserved if the email went out but its database update fails.
    const { data: updated, error: updateError } = await db.from("qr_class_payment_submissions").update({
      status: "Pending Verification", email_message_id: messageId, email_accepted_count: acceptedCount, delivery_error: null,
    }).eq("id", row.id).eq("status", "Sending").select("id").single();
    if (updateError || !updated) return json({ error: "The receipt was emailed. Give the teacher this reference before retrying: " + row.id }, 503);
    return json({ success: true, status: "Pending Verification", request_id: row.id, student_id: studentId, cycle_number: cycle });
  } catch {
    return json({ error: "The payment service could not complete the request. Please check your portal or contact the teacher before trying again." }, 503);
  }
});
