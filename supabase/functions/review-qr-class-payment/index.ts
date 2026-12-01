import { createClient } from "npm:@supabase/supabase-js@2";
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 try{
   const auth=req.headers.get("Authorization")||"";
   if(!auth.startsWith("Bearer "))return json({error:"Teacher login required."},401);
   const pub=JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS")||"{}").default;
   const secret=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}").default;
   if(!pub||!secret)return json({error:"Supabase server configuration missing."},503);
   const url=Deno.env.get("SUPABASE_URL")!;
   const caller=createClient(url,pub,{global:{headers:{Authorization:auth}}});
   const {data:u,error:ue}=await caller.auth.getUser();
   if(ue||!u.user)return json({error:"Teacher login expired."},401);
   const {data:isTeacher,error:roleError}=await caller.rpc("is_teacher");
   if(roleError||isTeacher!==true)return json({error:"Only an authorised teacher can review payments."},403);
   const body=await req.json();
   const id=String(body.request_id||"").trim();
   const action=String(body.action||"").trim();
   const reason=String(body.reason||"").trim().slice(0,500);
   if(!/^[\da-f]{8}-([\da-f]{4}-){3}[\da-f]{12}$/i.test(id))return json({error:"Invalid request reference."},400);
   if(!["approve","reject"].includes(action))return json({error:"Choose Approve or Reject."},400);
   if(action==="reject"&&reason.length<3)return json({error:"Enter a rejection reason."},400);
   const admin=createClient(url,secret);
   const {data,error}=await admin.rpc("review_qr_class_payment",{
     p_request_id:id,p_action:action,p_reason:reason,p_reviewer:u.user.id
   });
   if(error){console.error("QR review rejected",error);return json({error:error.message||"Payment could not be reviewed."},409);}
   return json({success:true,...data});
 }catch(e){console.error("review-qr-class-payment error",e);return json({error:"Unable to review payment. Please try again."},500);}
});
