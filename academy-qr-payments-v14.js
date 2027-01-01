/* Banting Scrabble Academy V14 — real Supabase-connected QR receipt UI.
   Does not store receipt files in the browser, localStorage or Supabase Storage.
   FPX continues through the original startParentClassPayment() function. */
(function(){
  'use strict';
  const escText=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const $=id=>document.getElementById(id);
  let selection=new Set(), lastIssues=new Map();
  window.academyReceiptIssue=id=>lastIssues.get(id);
  const eligible=()=>PARENT_CONTEXT.students.filter(x=>x.active!==false&&!activeRequest(x.student_id)&&parentPaymentState(x.student_id).status==='Payment Due');
  const nextCycle=id=>{const st=parentPaymentState(id);return st.paid.length?st.currentCycle+1:1;};
  window.academyChildStatus=s=>activeRequest(s.student_id)?'QR under review':parentPaymentState(s.student_id).status;
  let chosen='fpx',receipt=null,submitting=false,pending=new Map();
  let teacherRows=[],teacherTab='Pending Verification',teacherSearch='',expanded=null,rejecting=null,teacherBusy=false;
  const validReceipt=f=>!!f&&f.size>=10&&f.size<=5242880&&
    ((/\.(png)$/i.test(f.name)&&f.type==='image/png')||
     (/\.(jpe?g)$/i.test(f.name)&&f.type==='image/jpeg')||
     (/\.(pdf)$/i.test(f.name)&&f.type==='application/pdf'));
  async function errorText(error, fallback){
    if(!error)return fallback;
    try{const context=error.context;if(context?.json){const info=await context.json();if(info?.error)return String(info.error);}}catch(_e){}
    return String(error.message||fallback);
  }
  function notify(message){if(typeof appNotify==='function')appNotify(String(message));else alert(String(message));}
  function currentStudent(){return PARENT_CONTEXT.students.find(s=>String(s.student_id)===String(PARENT_CONTEXT.selectedStudentId));}
  function isParent(){return currentUserRole==='parent' && !teacherPreviewMode;}
  function isTeacher(){return currentUserRole==='teacher' && !teacherPreviewMode;}
  function methodCard(method,name,detail,src){
    const selected=chosen===method;
    return `<button type="button" class="sc-method ${selected?'is-active':''}" data-sc-method="${method}" aria-pressed="${selected}" aria-label="Select ${escText(name)}">
      <span class="sc-method-logo"><img src="${src}" alt="" aria-hidden="true"></span>
      <span class="sc-method-text"><strong>${escText(name)}</strong><small>${escText(detail)}</small></span>
      <span class="sc-method-dot" aria-hidden="true"></span></button>`;
  }
  const accountInfo=()=>{
    const s=currentStudent();const st=s?parentPaymentState(s.student_id):null;
    return {s,st};
  };
  function openPanel(){
    const modal=$('parentDetailModal'),body=$('parentDetailBody');
    if(!isParent()||!modal||!body)return;
    body.scrollTop=0;
    const {s,st}=accountInfo();if(!s||s.active===false||(!activeRequest(s.student_id)&&st?.status!=='Payment Due')||parentPaymentProcessing)return;
    if(submitting)return;
    chosen='fpx';selection=new Set([s.student_id]);
    receipt=null;
    $('parentDetailEyebrow').textContent='CLASS PACKAGE PAYMENT';
    $('parentDetailTitle').textContent='Pay RM50';
    modal.classList.remove('hidden');document.body.classList.add('modal-open');
    const cached=activeRequest(s.student_id);
    if(cached){
      renderParentPayment();
      const refresh=$('scQrRefreshStatus');
      if(refresh)refreshReceiptStatus(refresh,s.student_id,cached.id);
      return;
    }
    const loading=document.createElement('p');
    loading.className='subtle';loading.textContent='Checking payment status…';
    body.replaceChildren(loading);
    refreshParentRequest(s.student_id).then(()=>{
      if(currentPaymentView(loading,s.student_id))renderParentPayment();
    }).catch(()=>{
      loading.textContent='We couldn’t check payment status. Refresh the portal before paying.';
    });
  }
  function currentPaymentView(element,studentId){
    return element.isConnected && isParent() && !$('parentDetailModal').classList.contains('hidden') &&
      String(PARENT_CONTEXT.selectedStudentId)===String(studentId);
  }
  function activeRequest(sid){return pending.get(String(sid));}
  function renderParentPayment(){
    const body=$('parentDetailBody');if(!body)return;
    const {s,st}=accountInfo();if(!s||!st)return;
    const request=activeRequest(s.student_id);
    if(request&&(request.status==='Pending Verification'||request.status==='Sending')){
      body.innerHTML=`<div class="sc-gateway sc-qr-pending"><div class="sc-qr-status-mark">✓</div><h3>${request.status==='Sending'?'Receipt email is being processed':'Pending Verification'}</h3>
      <p>${request.status==='Sending'?'The academy is processing your receipt email.':'The academy has your receipt. The teacher will check the bank transfer.'}</p>
      <div class="sc-qr-info"><span>Student</span><strong>${escText(s.student_name)} · ${escText(s.student_id)}</strong><span>Package</span><strong>Cycle ${Number(request.cycle_number)} · RM50</strong><span>Reference</span><strong class="sc-ref">${escText(request.id)}</strong></div>
      <button class="secondary" type="button" id="scQrRefreshStatus">Refresh verification status</button>
      <p class="sc-qr-help">Keep this reference while your payment is under review.</p></div>`;
      $('scQrRefreshStatus').addEventListener('click',e=>refreshReceiptStatus(e.currentTarget,s.student_id,request.id));
      return;
    }
    body.scrollTop=0;
    const students=eligible();
    selection=new Set(students.map(x=>x.student_id).filter(id=>selection.has(id)));
    if(!students.length){body.textContent='No payment is due. Refresh to check recent payments.';return;}
    body.innerHTML=`<div class="sc-gateway family-checkout">
      <div class="family-heading"><strong>Four classes per student</strong>${students.length>1?'<button type="button" class="secondary" id="familyAll">Select all</button>':''}</div>
      <div class="family-lines">${students.map(x=>`<label class="family-line">
        <input type="checkbox" value="${escText(x.student_id)}" ${selection.has(x.student_id)?'checked':''}>
        <span><strong>${escText(x.student_name)}</strong><small>${escText(x.student_id)} · ${nextCycle(x.student_id)===1?'First payment':'Package '+nextCycle(x.student_id)}</small></span>
        <b>RM50</b></label>`).join('')}</div>
      <div class="family-total" aria-live="polite"><span id="familyCount"></span><strong id="familyAmount"></strong></div>
      <div class="sc-method-title">Payment method</div>
      <div class="sc-method-list" role="group" aria-label="Choose payment method">
      ${methodCard('fpx','FPX','Online banking','assets/sc-fpx-logo.png')}
      ${methodCard('qr','DuitNow QR','Upload one receipt','assets/sc-duitnow-logo.png')}</div>
      <p class="sc-method-note" id="familyHint"></p>
      <button class="primary sc-pay-continue" type="button" id="scQrProceed"></button>
      <div id="scQrPrepareError" class="sc-error" role="alert" hidden></div></div>`;
    const checks=[...body.querySelectorAll('.family-line input')];
    const sync=()=>{
      selection=new Set(checks.filter(c=>c.checked).map(c=>c.value));
      const n=selection.size;
      $('parentDetailTitle').textContent='Class payment';
      $('familyCount').textContent=n+' student'+(n===1?'':'s')+' selected';
      $('familyAmount').textContent='RM'+n*50+'.00';
      if($('familyAll'))$('familyAll').textContent=n===students.length?'Clear all':'Select all';
      $('scQrProceed').disabled=!n;
      $('scQrProceed').textContent=n?'Continue with '+(chosen==='fpx'?'FPX':'DuitNow QR')+' · RM'+50*n:'Choose a student';
      $('familyHint').textContent=chosen==='fpx'?'Billplz will open for one bank payment.':'Make one transfer and upload the receipt for teacher review.';
      $('scQrPrepareError').hidden=true;
      body.querySelectorAll('[data-sc-method]').forEach(el=>{
        el.classList.toggle('is-active',el.dataset.scMethod===chosen);el.setAttribute('aria-pressed',String(el.dataset.scMethod===chosen));
      });
    };
    checks.forEach(c=>c.onchange=sync);
    if($('familyAll'))$('familyAll').onclick=()=>{checks.forEach(c=>c.checked=selection.size!==checks.length);sync();};
    body.querySelectorAll('[data-sc-method]').forEach(el=>el.onclick=()=>{chosen=el.dataset.scMethod;sync();});
    sync();
    $('scQrProceed').onclick=async()=>{
      if(!selection.size||parentPaymentProcessing)return;
      const ids=[...selection];
      const controls=[...body.querySelectorAll('button,input')];controls.forEach(c=>c.disabled=true);
      $('scQrProceed').disabled=false;
      try{
        if(chosen==='fpx')await startParentClassPayment(ids);
        else await prepareQr(s,ids);
      }finally{if(!parentPaymentProcessing)controls.forEach(c=>c.disabled=false);}
    };
  }
  async function prepareQr(student,ids){
    const button=$('scQrProceed'),errorBox=$('scQrPrepareError');
    if(!button||button.disabled)return;
    const methods=document.querySelectorAll('#parentDetailBody [data-sc-method]');
    methods.forEach(method=>{method.disabled=true;});
    button.disabled=true;button.textContent='Checking QR payment…';errorBox.hidden=true;
    try{
      const form=new FormData();
      form.append('action','prepare');
      form.append('student_id',ids[0]);form.append('student_ids',JSON.stringify(ids));
      const cycles=Object.fromEntries(ids.map(id=>[id,nextCycle(id)]));form.append('cycles',JSON.stringify(cycles));
      const {data,error}=await supabaseClient.functions.invoke('submit-qr-class-payment',{body:form});
      if(error)throw new Error(await errorText(error,'Unable to check QR payment. Please try again.'));
      if(!data?.success||!Number.isInteger(data.cycle_number)||data.cycle_number<1||data.amount!==50*ids.length||data.items?.length!==ids.length||!data.items.every(i=>cycles[i.student_id]===i.cycle_number)){
        throw new Error('Could not confirm the total. Refresh your portal and try again.');
      }
      if(currentPaymentView(button,student.student_id))renderQrEntry(student,data);
    }catch(e){
      if(currentPaymentView(button,student.student_id)){errorBox.textContent=e.message;errorBox.hidden=false;}
    }finally{
      methods.forEach(method=>{method.disabled=false;});
      button.disabled=false;button.textContent='Continue with DuitNow QR · RM'+ids.length*50;
    }
  }
  function renderQrEntry(s,quote){
    $('parentDetailBody').scrollTop=0;
    const names=quote.items.map(i=>i.student_name+' ('+i.student_id+')').join(', ');
    const amount='RM'+quote.amount+'.00';
    chosen='qr';receipt=null;
    const body=$('parentDetailBody');if(!body)return;
    $('parentDetailEyebrow').textContent='DUITNOW QR · CLASS PAYMENT';
    $('parentDetailTitle').textContent='Scan & pay '+amount;
    body.innerHTML=`<div class="sc-qr-entry">
      <div class="sc-qr-top"><div><h3>Pay Pixel Lynx Sports Enterprise</h3><p><strong>${escText(names)}</strong></p></div><strong>${amount}</strong></div>
      <div class="sc-qr-img-wrap"><img src="assets/sc-duitnow-payment-qr-focus.png" alt="Official OCTO Biz DuitNow QR for Pixel Lynx Sports Enterprise"></div>
      <a href="assets/sc-duitnow-payment-qr.png" download="Pixel-Lynx-Sports-DuitNow-QR.png" class="sc-save-qr">↓ Save QR to pay on this phone</a>
      <p class="sc-qr-help">Scan the QR in a supported banking app and check that the recipient is <strong>Pixel Lynx Sports Enterprise</strong>. Enter exactly <strong>${amount}</strong>. Upload your successful payment receipt below.</p>
      <div class="sc-qr-upload"><label for="scQrReceipt">Payment receipt <span aria-hidden="true">*</span></label>
      <input type="file" id="scQrReceipt" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" aria-describedby="scQrFileHelp">
      <small id="scQrFileHelp">JPG, PNG or PDF · Maximum 5 MB · Uploaded once</small><div id="scQrReceiptStatus" class="sc-qr-file-status" role="status">No receipt selected</div>
      <label for="scQrBankRef">Bank transaction reference <span class="sc-optional">(optional)</span></label>
      <input type="text" id="scQrBankRef" maxlength="80" placeholder="Reference shown in your bank receipt" autocomplete="off"></div>
      <div class="sc-qr-info"><span>Parent</span><strong>${escText(PARENT_CONTEXT.account?.parent_name||'')}</strong><span>Packages</span><strong>${quote.items.length} × RM50</strong></div>
      <div id="scQrSubmitError" class="sc-error" role="alert" hidden></div>
      <button class="primary sc-pay-continue" type="button" id="scQrSendReceipt" disabled>Submit Payment Receipt</button>
      <button class="secondary sc-qr-back" type="button" id="scQrBack">← Back to payment methods</button>
      <p class="sc-qr-help">Your receipt is emailed to the academy. The teacher will check the bank transfer and confirm your package.</p></div>`;
    $('scQrReceipt').addEventListener('change',e=>{
      const selected=e.currentTarget.files?.[0]||null;
      receipt=validReceipt(selected)?selected:null;
      $('scQrReceiptStatus').textContent=receipt?`${receipt.name} · ${(receipt.size/1024).toFixed(1)} KB`:
        selected?'Invalid file. Select a genuine JPG, PNG or PDF under 5 MB.':'No receipt selected';
      $('scQrSendReceipt').disabled=!receipt;
    });
    $('scQrBack').addEventListener('click',()=>{receipt=null;chosen='fpx';$('parentDetailEyebrow').textContent='CLASS PACKAGE PAYMENT';$('parentDetailTitle').textContent='Pay RM50';renderParentPayment();});
    $('scQrSendReceipt').addEventListener('click',()=>submitReceipt(s.student_id,quote));
  }
  async function submitReceipt(studentId,quote){
    if(submitting||!isParent()||!validReceipt(receipt))return;
    if(String(PARENT_CONTEXT.selectedStudentId)!==String(studentId))return;
    const parentId=PARENT_CONTEXT.account?.user_id;
    submitting=true;const button=$('scQrSendReceipt'),errorBox=$('scQrSubmitError');
    $('scQrBack').disabled=true;button.disabled=true;button.textContent='Emailing receipt securely…';errorBox.hidden=true;
    try{
      const payload=new FormData();payload.append('action','submit');payload.append('student_id',quote.items[0].student_id);payload.append('student_ids',JSON.stringify(quote.items.map(i=>i.student_id)));
      payload.append('cycles',JSON.stringify(Object.fromEntries(quote.items.map(i=>[i.student_id,i.cycle_number]))));payload.append('receipt',receipt,receipt.name);
      payload.append('bank_reference',String($('scQrBankRef')?.value||'').trim());
      const {data,error}=await supabaseClient.functions.invoke('submit-qr-class-payment',{body:payload});
      if(error)throw new Error(await errorText(error,'Unable to email the receipt.'));
      if(!data?.success)throw new Error(data?.error||'Email receipt submission was not confirmed.');
      if(!isParent()||PARENT_CONTEXT.account?.user_id!==parentId)return;
      for(const item of data.rows){pending.set(item.student_id,{...item,status:'Pending Verification'});lastIssues.delete(item.student_id);}
      if(currentPaymentView(button,studentId)){
        $('parentDetailTitle').textContent='Receipt submitted';
        $('parentDetailBody').innerHTML=`<div class="sc-gateway"><h3>RM${quote.amount} under review</h3><p>${escText(quote.items.map(x=>x.student_name).join(', '))}</p><p>The teacher will verify the transfer. Please don’t pay again.</p><small>Reference · ${escText(data.request_id)}</small><button class="primary" type="button" onclick="closeParentPanel()">Done</button></div>`;
      }
      receipt=null;

      if(typeof renderParentPortal==='function')renderParentPortal();
    }catch(e){
      errorBox.textContent=String(e.message||'Unable to submit receipt. Please contact the teacher.');
      errorBox.hidden=false;button.textContent='Retry Receipt Submission';button.disabled=!receipt;
    }finally{submitting=false;if($('scQrBack'))$('scQrBack').disabled=false;}
  }
  async function refreshReceiptStatus(button,studentId,requestId){
    button.disabled=true;
    try{
      const {data,error}=await supabaseClient.from('qr_class_payment_submissions')
        .select('id,cycle_number,status,review_reason').eq('id',requestId).eq('student_id',String(studentId)).single();
      if(error)throw error;
      if(!currentPaymentView(button,studentId))return;
      if(['Sending','Pending Verification'].includes(data.status)){
        pending.set(String(studentId),data);renderParentPayment();return;
      }
      pending.delete(String(studentId));
      const body=$('parentDetailBody');
      const title=data.status==='Approved'?'Payment approved':data.status==='Rejected'?'Receipt rejected':'Receipt email failed';
      const detail=data.status==='Approved'?'Your RM50 payment was recorded for cycle '+data.cycle_number+'.':
        data.status==='Rejected'?(data.review_reason||'Please check with the teacher before submitting another receipt.'):'Please check with the teacher before submitting the receipt again.';
      body.innerHTML=`<div class="sc-gateway"><h3>${escText(title)}</h3><p>${escText(detail)}</p></div>`;
      if(typeof loadParentPortal==='function')await loadParentPortal();
    }catch(e){if(currentPaymentView(button,studentId))notify('Could not refresh this payment status. Please try again.');}
    finally{button.disabled=false;}
  }
  async function refreshParentRequest(sid){
    if(!isParent())return;
    const parentId=PARENT_CONTEXT.account?.user_id;
    const {data,error}=await supabaseClient.from('qr_class_payment_submissions')
      .select('id,status,cycle_number,created_at').eq('student_id',String(sid))
      .in('status',['Sending','Pending Verification','Approved']).order('created_at',{ascending:false}).limit(1);
    if(!isParent()||PARENT_CONTEXT.account?.user_id!==parentId)return;
    if(error)throw error;
    const row=data?.[0];
    if(row&&row.status!=='Approved')pending.set(String(sid),row);
    else pending.delete(String(sid));
  }
  const oldParentButton=window.parentPackagePaymentButton;
  if(typeof oldParentButton==='function')window.parentPackagePaymentButton=function(state,extraClass=''){
    const sid=PARENT_CONTEXT.selectedStudentId;
    const r=activeRequest(sid);
    if(isParent()&&r&&['Pending Verification','Sending'].includes(r.status))return `<button class="parent-pay-btn ghost ${escText(extraClass)}" type="button" onclick="openParentClassPayment()">Pending QR Review</button>`;
    return oldParentButton(state,extraClass);
  };
  const oldLoadParent=window.loadParentPortal;
  if(typeof oldLoadParent==='function')window.loadParentPortal=async function(...args){
    await oldLoadParent(...args);
    if(isParent()&&PARENT_CONTEXT.account){
      const context=PARENT_CONTEXT;
      const {data,error}=await supabaseClient.from('qr_class_payment_submissions').select('id,student_id,status,cycle_number,created_at,review_reason,receipt_group')
        .eq('parent_user_id',context.account.user_id).order('created_at',{ascending:false});
      if(PARENT_CONTEXT!==context||!isParent())return;
      if(!error){
        pending=new Map();lastIssues=new Map();
        const seen=new Set();
        for(const row of data){
          if(['Sending','Pending Verification'].includes(row.status))pending.set(row.student_id,row);
          if(seen.has(row.student_id))continue;
          seen.add(row.student_id);
          if(['Delivery Failed','Rejected'].includes(row.status)&&nextCycle(row.student_id)===row.cycle_number)
            lastIssues.set(row.student_id,row.review_reason||'We could not confirm your receipt. Please contact your teacher.');
        }
      }
      if(typeof renderParentPortal==='function')renderParentPortal();
    }
  };
  window.openParentClassPayment=openPanel;
  const oldSignOut=window.signOut;
  if(typeof oldSignOut==='function')window.signOut=async function(...args){pending.clear();lastIssues.clear();receipt=null;return oldSignOut(...args);};

  // Teacher review: RLS SELECT, and restricted Edge Function for state-changing actions.
  function createTeacherButton(){
    const payments=$('payments');if(!payments||$('scQrTeacherAction'))return;
    const tools=document.createElement('div');tools.className='sc-teacher-entry panel';
    tools.innerHTML=`<div><span class="sc-method-title">DUITNOW QR PAYMENTS</span><h3>Payment Verification</h3><p>Review receipts received by email and confirm verified transfers.</p></div>
      <button type="button" class="primary" id="scQrTeacherAction">Review QR Payments <span id="scQrTeacherCount" class="sc-teacher-count">—</span></button>`;
    const target=payments.querySelector('.panel');
    if(target)payments.insertBefore(tools,target);else payments.append(tools);
    $('scQrTeacherAction').addEventListener('click',openTeacherPanel);
  }
  function setupTeacherPanel(){
    if($('scQrTeacherOverlay'))return;
    const root=document.createElement('div');root.id='scQrTeacherOverlay';root.className='sc-qr-overlay hidden';root.setAttribute('aria-hidden','true');
    root.innerHTML=`<div class="sc-qr-scrim" data-sc-close></div><div class="sc-qr-dialog" role="dialog" aria-modal="true" aria-labelledby="scQrDialogTitle">
      <div class="sc-qr-dialog-header"><div><div class="sc-method-title">TEACHER PORTAL · PAYMENTS</div><h2 id="scQrDialogTitle">Payment Verification</h2></div><button type="button" class="sc-close" data-sc-close aria-label="Close payment verification">×</button></div>
      <div class="sc-qr-dialog-body"><div class="sc-qr-filter-row"><button class="sc-filter active" type="button" data-sc-tab="Pending Verification">Pending <span id="scQrPendingNumber">0</span></button><button class="sc-filter" type="button" data-sc-tab="Reviewed">Reviewed</button><input id="scQrSearch" type="search" placeholder="Search student, ID or reference" aria-label="Search payments"></div>
      <div id="scQrTeacherNotice" class="sc-qr-notice" role="status"></div><div id="scQrTeacherTiles" class="sc-qr-tile-grid"></div>
      <div id="scQrTeacherDetails" class="sc-qr-teacher-details" hidden></div></div>
      </div>`;
    document.body.append(root);
    root.addEventListener('click',e=>{if(e.target.closest('[data-sc-close]'))closeTeacherPanel();});
    root.querySelectorAll('[data-sc-tab]').forEach(btn=>btn.addEventListener('click',()=>{
      teacherTab=btn.dataset.scTab;expanded=null;rejecting=null;
      root.querySelectorAll('[data-sc-tab]').forEach(b=>b.classList.toggle('active',b===btn));renderTeacher();
    }));
    $('scQrSearch').addEventListener('input',e=>{teacherSearch=e.target.value.trim().toLowerCase();renderTeacher();});
    root.addEventListener('keydown',e=>{if(e.key==='Escape')closeTeacherPanel();});
  }
  function openTeacherPanel(){if(!isTeacher())return;setupTeacherPanel();const root=$('scQrTeacherOverlay');root.classList.remove('hidden');root.setAttribute('aria-hidden','false');teacherSearch='';$('scQrSearch').value='';teacherTab='Pending Verification';expanded=null;rejecting=null;root.querySelectorAll('[data-sc-tab]').forEach(b=>b.classList.toggle('active',b.dataset.scTab===teacherTab));loadTeacherRows();root.querySelector('[data-sc-close]')?.focus();}
  function closeTeacherPanel(){const root=$('scQrTeacherOverlay');if(root){root.classList.add('hidden');root.setAttribute('aria-hidden','true');}expanded=null;rejecting=null;}
  async function loadTeacherRows(){
    if(!isTeacher())return;
    const notice=$('scQrTeacherNotice');if(notice)notice.textContent='Loading payment submissions…';
    const {data,error}=await supabaseClient.from('qr_class_payment_submissions').select('id,receipt_group,student_id,student_name,parent_name,amount,cycle_number,bank_reference,receipt_name,status,review_reason,reviewed_at,created_at').order('created_at',{ascending:false}).limit(250);
    if(!isTeacher())return;
    if(error){teacherRows=[];if(notice)notice.textContent='Could not load receipts. Refresh and try again. '+error.message;renderTeacher();return;}
    const groups=new Map();
    for(const row of data||[]){
      const key=row.receipt_group||row.id;
      if(!groups.has(key))groups.set(key,{...row,items:[],total:0});
      const g=groups.get(key);g.items.push(row);g.total+=Number(row.amount);
    }
    teacherRows=[...groups.values()].map(g=>({...g,student_name:g.items.map(i=>i.student_name).join(', '),student_id:g.items.map(i=>i.student_id).join(', ')}));if(notice)notice.textContent='Check the bank transfer and corresponding emailed receipt before approving.';
    renderTeacher();const count=teacherRows.filter(r=>r.status==='Pending Verification').length;
    if($('scQrTeacherCount'))$('scQrTeacherCount').textContent=String(count);
  }
  function visibleRows(){return teacherRows.filter(r=>{
    if(teacherTab==='Pending Verification'&&r.status!=='Pending Verification')return false;
    if(teacherTab==='Reviewed'&&!['Approved','Rejected'].includes(r.status))return false;
    return !teacherSearch||[r.student_name,r.student_id,r.parent_name,r.bank_reference,r.id,r.receipt_group].some(v=>String(v||'').toLowerCase().includes(teacherSearch));
  });}
  function renderTeacher(){
    if(!$('scQrTeacherTiles'))return;
    const count=teacherRows.filter(r=>r.status==='Pending Verification').length;
    $('scQrPendingNumber').textContent=String(count);
    if($('scQrTeacherCount'))$('scQrTeacherCount').textContent=String(count);
    const rows=visibleRows();
    $('scQrTeacherTiles').innerHTML=rows.map(r=>`<button type="button" class="sc-qr-tile ${expanded===r.id?'is-expanded':''}" data-sc-request="${escText(r.id)}" aria-expanded="${expanded===r.id}">
      <span class="sc-tile-head"><span class="sc-tile-icon">▣</span><span class="sc-tile-amount">RM${r.total}</span></span><strong>${escText(r.student_name)}</strong><span class="sc-tile-sub">${escText(r.student_id)}</span>
      <span class="sc-tile-foot"><span class="sc-tile-status ${r.status==='Approved'?'approved':r.status==='Rejected'?'rejected':''}">${r.status==='Pending Verification'?'Pending':escText(r.status)}</span><span class="sc-tile-chevron">${expanded===r.id?'⌃':'⌄'}</span></span>
      </button>`).join('')||'<div class="sc-qr-empty">No matching payments in this category.</div>';
    $('scQrTeacherTiles').querySelectorAll('[data-sc-request]').forEach(btn=>btn.addEventListener('click',()=>{
      const id=btn.getAttribute('data-sc-request');expanded=expanded===id?null:id;rejecting=null;renderTeacher();
    }));
    const detail=$('scQrTeacherDetails');const item=teacherRows.find(r=>r.id===expanded);
    if(!item){detail.hidden=true;detail.innerHTML='';return;}
    detail.hidden=false;
    detail.innerHTML=`<div class="sc-details-heading"><div><span class="sc-method-title">PAYMENT DETAILS</span><h3>${escText(item.student_name)} <small>${escText(item.student_id)}</small></h3></div><button type="button" class="sc-close" id="scQrCollapse" aria-label="Collapse payment details">×</button></div>
      <div class="sc-qr-info"><span>Parent</span><strong>${escText(item.parent_name)}</strong><span>Amount</span><strong>RM${item.total}.00</strong><span>Packages</span><strong>${item.items.map(i=>escText(i.student_id)+' · Cycle '+Number(i.cycle_number)+' · RM50').join('<br>')}</strong>
      <span>Bank reference</span><strong class="sc-ref">${escText(item.bank_reference||'Not provided — check emailed receipt')}</strong><span>Request reference</span><strong class="sc-ref">${escText(item.receipt_group||item.id)}</strong>
      <span>Receipt filename</span><strong class="sc-ref">${escText(item.receipt_name)}</strong><span>Submitted</span><strong>${new Date(item.created_at).toLocaleString('en-MY')}</strong>
      <span>Status</span><strong>${escText(item.status)}</strong></div>
      <p class="sc-qr-help">Receipts are emailed to the academy recipients and are not stored in Supabase Storage. Check the emailed receipt and actual bank transfer before confirming.</p>
      ${item.status==='Pending Verification'?`<div class="sc-decision-row"><button type="button" id="scQrReject" class="secondary sc-btn-reject">Reject</button><button type="button" id="scQrApprove" class="primary">Approve Payment</button></div>
      <div id="scQrRejectRow" ${rejecting===item.id?'':'hidden'}><label for="scQrRejectReason">Reason for rejection</label><textarea id="scQrRejectReason" rows="2" maxlength="500" placeholder="Explain why the receipt was rejected"></textarea><div class="sc-decision-row"><button type="button" class="secondary" id="scQrCancelReject">Cancel</button><button type="button" class="secondary sc-btn-reject" id="scQrConfirmReject">Confirm Rejection</button></div></div>`:
      `<div class="sc-qr-reviewed-note">${escText(item.status)}${item.review_reason?' · '+escText(item.review_reason):''}</div>`}`;
    $('scQrCollapse').addEventListener('click',()=>{expanded=null;renderTeacher();});
    $('scQrApprove')?.addEventListener('click',()=>actOnTeacher(item,'approve'));
    $('scQrReject')?.addEventListener('click',()=>{rejecting=item.id;renderTeacher();$('scQrRejectReason')?.focus();});
    $('scQrCancelReject')?.addEventListener('click',()=>{rejecting=null;renderTeacher();});
    $('scQrConfirmReject')?.addEventListener('click',()=>actOnTeacher(item,'reject'));
  }
  async function actOnTeacher(item,action){
    if(teacherBusy||!isTeacher()||item.status!=='Pending Verification')return;
    const reason=action==='reject'?String($('scQrRejectReason')?.value||'').trim():'';
    if(action==='reject'&&reason.length<3){notify('Please enter a rejection reason.');return;}
    const message=action==='approve'?`Confirm that you checked the bank account and received RM${item.total} for ${item.student_name} (${item.student_id})? This records one RM50 package per listed student.`:
      `Reject the QR receipt for ${item.student_name}? All packages on this receipt will remain unpaid.`;
    const ok=typeof appConfirm==='function'?await appConfirm(message,action==='approve'?'Approve Verified Payment?':'Reject Payment Receipt?','PAYMENT'):window.confirm(message);
    if(!ok||!isTeacher())return;
    teacherBusy=true;
    try{
      const {data,error}=await supabaseClient.functions.invoke('review-qr-class-payment',{body:{request_id:item.id,action,reason,total:item.total}});
      if(error)throw new Error(await errorText(error,'Unable to complete review.'));
      if(!data?.success)throw new Error(data?.error||'Payment review failed.');
      expanded=null;rejecting=null;
      await loadTeacherRows();
      if(typeof refreshOnline==='function')await refreshOnline(true);
      notify(action==='approve'?'Verified QR payment recorded successfully.':'QR payment rejected. Parent may resubmit.');
    }catch(e){notify(e.message||'Unable to review payment.');await loadTeacherRows();}
    finally{teacherBusy=false;}
  }
  async function teacherPendingFor(sid){
    const {data,error}=await supabaseClient.from('qr_class_payment_submissions').select('id').eq('student_id',String(sid)).in('status',['Sending','Pending Verification']).limit(1);
    return !error&&!!data?.length;
  }
  const oldPay=window.pay;
  if(typeof oldPay==='function')window.pay=async function(id){
    if(await teacherPendingFor(id)){notify('A DuitNow QR receipt is pending. Please approve or reject it in Payment Verification instead of using Record Payment.');return;}
    return oldPay(id);
  };
  const oldRenderPayments=window.renderPayments;
  if(typeof oldRenderPayments==='function')window.renderPayments=function(...args){
    const result=oldRenderPayments(...args);createTeacherButton();
    if(isTeacher()){
      supabaseClient.from('qr_class_payment_submissions').select('id,receipt_group').eq('status','Pending Verification')
        .then(({data,error})=>{if(!error&&$('scQrTeacherCount'))$('scQrTeacherCount').textContent=String(new Set(data.map(i=>i.receipt_group||i.id)).size);});
    }
    return result;
  };
  document.addEventListener('DOMContentLoaded',()=>createTeacherButton());
})();
