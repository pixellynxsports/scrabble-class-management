import { createClient } from "npm:@supabase/supabase-js@2";
import nodemailer from "npm:nodemailer@9.1.1";
import { Buffer } from "node:buffer";

// V14.3: Email the RECEIPT itself directly as a Gmail SMTP attachment.
// No Supabase Storage; not Pending Verification unless both SMTP recipients accepted.
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json = (obj:unknown,status=200)=>new Response(JSON.stringify(obj),{status,headers:{...cors,"Content-Type":"application/json"}});
const MAX_BYTES=5*1024*1024;
const safe=(value:unknown,max=100)=>String(value??"").trim().slice(0,max);
const keys=()=>({pub:JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}").default,
                   secret:JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}").default});

async function stateFor(admin:ReturnType<typeof createClient>,sid:string){
 // Match Parent Portal and Teacher Portal: the most recent Paid cycle covers
 // the next group of four Present attendances; never infer dates ahead of time.
 const [{data:payments,error:pe},{data:attendance,error:ae}]=await Promise.all([
   admin.from("payments").select("cycle_number,status").eq("student_id",sid).order("cycle_number"),
   admin.from("attendance").select("attendance_id,attendance_date,status").eq("student_id",sid).eq("status","Present").order("attendance_date"),
 ]);
 if(pe||ae)throw pe||ae;
 const paid=(payments||[]).filter((p)=>String(p.status).toLowerCase()==="paid");
 const present=attendance||[];
 if(!paid.length)return {cycle:0,progress:0};
 const cycle=Number(paid.at(-1)?.cycle_number)||paid.length;
 const offset=(paid.length-1)*4;
 return {cycle,progress:present.slice(offset,offset+4).length};
}
function detectMime(bytes:Uint8Array){
 if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))return "image/png";
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg";
 if(bytes.length>=5&&new TextDecoder().decode(bytes.slice(0,5))==="%PDF-")return "application/pdf";
 return null;
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 let requestId:string|null=null;
 let admin:ReturnType<typeof createClient>|null=null;
 try{
   const length=Number(req.headers.get("content-length")||0);
   if(length>MAX_BYTES+81920)return json({error:"Receipt must be 5 MB or smaller."},413);
   const auth=req.headers.get("Authorization")||"";
   if(!auth.startsWith("Bearer "))return json({error:"Please sign in again."},401);
   const {pub,secret}=keys();
   if(!pub||!secret)return json({error:"Supabase server keys are not configured."},503);
   const url=Deno.env.get("SUPABASE_URL")!;
   const caller=createClient(url,pub,{global:{headers:{Authorization:auth}}});
   const {data:userData,error:authError}=await caller.auth.getUser();
   if(authError||!userData.user)return json({error:"Your session has expired."},401);
   admin=createClient(url,secret);
   const form=await req.formData();
   const studentId=safe(form.get("student_id"),32);
   const bankReference=safe(form.get("bank_reference"),80);
   const receipt=form.get("receipt");
   if(!studentId)return json({error:"Student ID is required."},400);
   if(!(receipt instanceof File))return json({error:"Please select a receipt image or PDF."},400);
   if(receipt.size<10||receipt.size>MAX_BYTES)return json({error:"Receipt must be between 10 bytes and 5 MB."},413);
   const bytes=new Uint8Array(await receipt.arrayBuffer());
   const mime=detectMime(bytes);
   const ext=(safe(receipt.name,200).split(".").at(-1)||"").toLowerCase();
   const correctExt=(mime==="image/png"&&ext==="png")||(mime==="image/jpeg"&&["jpg","jpeg"].includes(ext))||(mime==="application/pdf"&&ext==="pdf");
   if(!mime||!correctExt)return json({error:"Upload a genuine PNG, JPG or PDF receipt."},400);
   const receiptName=safe(receipt.name.replace(/[^\w.\- ()]/g,"_"),120)||"receipt";
   const {data:account,error:accountError}=await caller.from("parent_accounts").select("user_id,parent_name,active").eq("user_id",userData.user.id).maybeSingle();
   if(accountError||!account||account.active===false)return json({error:"Active parent account required."},403);
   const {data:link}=await caller.from("parent_students").select("student_id").eq("parent_user_id",userData.user.id).eq("student_id",studentId).maybeSingle();
   if(!link)return json({error:"This student is not linked to your parent account."},403);
   const {data:student}=await admin.from("students").select("student_id,student_name,active").eq("student_id",studentId).maybeSingle();
   if(!student||student.active===false)return json({error:"Student is unavailable."},404);
   const state=await stateFor(admin,studentId);
   if(state.progress!==4)return json({error:"The current four-class package is not complete."},409);
   const cycle=state.cycle+1;
   const {data:alreadyPaid}=await admin.from("payments").select("payment_id").eq("student_id",studentId).eq("cycle_number",cycle).eq("status","Paid").limit(1);
   if(alreadyPaid?.length)return json({error:"This package already has a completed payment."},409);
   const {data:bill}=await admin.from("payment_requests").select("status,bill_url").eq("student_id",studentId).eq("cycle_number",cycle).in("status",["Pending","Paid"]).limit(1);
   if(bill?.length){return json({error:"There is already an FPX bill for this package. Contact the teacher before submitting a QR receipt."},409);}
   const smtpUsername=(Deno.env.get("QR_EMAIL_SMTP_USERNAME")||"").trim();
   const smtpPassword=(Deno.env.get("QR_EMAIL_SMTP_APP_PASSWORD")||"").trim();
   const smtpHost=(Deno.env.get("QR_EMAIL_SMTP_HOST")||"smtp.gmail.com").trim();
   const smtpPort=Number(Deno.env.get("QR_EMAIL_SMTP_PORT")||"465");
   const recipients=[...new Set(String(Deno.env.get("QR_EMAIL_RECIPIENTS")||"")
      .split(",").map(x=>x.trim().toLowerCase()).filter(Boolean))];
   const emailValid=(v:string)=>/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(v);
   if(!emailValid(smtpUsername)||!smtpPassword||recipients.length!==2||recipients.some(x=>!emailValid(x))||smtpHost!=="smtp.gmail.com"||smtpPort!==465)
     return json({error:"DuitNow QR email receipt delivery is not ready. Please use FPX or contact teacher."},503);
   // Insert first; the partial unique index prevents double-clicks and repeated notifications.
   const {data:row,error:insertError}=await admin.from("qr_class_payment_submissions").insert({
     parent_user_id:userData.user.id,student_id:studentId,student_name:student.student_name,
     parent_name:account.parent_name,cycle_number:cycle,amount:50,bank_reference:bankReference||null,
     receipt_name:receiptName,receipt_mime:mime,receipt_bytes:receipt.size,status:"Sending",notification_channel:"email"
   }).select("id").single();
   if(insertError){
     if(insertError.code==="23505")return json({error:"A QR receipt is already being sent or reviewed for this package."},409);
     return json({error:"Unable to create the pending payment request. Confirm the database migration is installed."},503);
   }
   requestId=row.id;
   const flatten=(v:unknown)=>String(v??"").replace(/[\r\n\t]+/g," ").trim();
   const text=[
      "Banting Scrabble Academy - DuitNow QR Payment Receipt",
      "Student: "+flatten(student.student_name),
      "Student ID: "+flatten(studentId),
      "Parent: "+flatten(account.parent_name),
      "Package cycle: "+cycle,
      "Amount: RM50.00",
      "Bank reference: "+(bankReference||"Not supplied"),
      "Submission ID: "+row.id,
      "",
      "The attached receipt is not proof of successful bank transfer.",
      "Please check the bank account before approving in Teacher Portal."
   ].join("\n");
   const transport=nodemailer.createTransport({
      host:smtpHost,port:smtpPort,secure:true,
      auth:{user:smtpUsername,pass:smtpPassword},
      connectionTimeout:20000,greetingTimeout:15000,socketTimeout:30000,
      disableFileAccess:true,disableUrlAccess:true
   });
   let info;
   try{
      info=await transport.sendMail({
         from:{name:"Banting Scrabble Academy",address:smtpUsername},
         to:recipients[0],bcc:recipients[1],
         subject:"QR payment receipt for "+flatten(student.student_name)+" ("+flatten(studentId)+")",
         text,
         attachments:[{filename:receiptName,content:Buffer.from(bytes),contentType:mime}]
      });
   }finally{transport.close();}
   const accepted=new Set((info.accepted||[]).map((v:unknown)=>String(v).toLowerCase()));
   if(recipients.some(r=>!accepted.has(r)))throw new Error("SMTP did not accept both recipients.");
   const {data:updated,error:updateError}=await admin.from("qr_class_payment_submissions").update({
      status:"Pending Verification",email_message_id:String(info.messageId||"").slice(0,250),
      email_accepted_count:accepted.size,delivery_error:null
   }).eq("id",row.id).eq("status","Sending").select("id").single();
   if(updateError||!updated)return json({error:"Gmail accepted email but database update failed. Contact teacher before retrying."},503);
   return json({success:true,status:"Pending Verification",request_id:row.id,student_id:studentId,cycle_number:cycle});
 }catch(error){
   console.error("QR class receipt delivery failed",error);
   if(requestId&&admin){await admin.from("qr_class_payment_submissions").update({status:"Delivery Failed",delivery_error:"Gmail SMTP acceptance could not be confirmed."}).eq("id",requestId).eq("status","Sending");}
   return json({error:"Email receipt delivery could not be confirmed. Please check with the teacher before trying again."},502);
 }
});
