/* Banting Scrabble Academy V14 — real Supabase-connected QR receipt UI.
   Does not store receipt files in the browser, localStorage or Supabase Storage.
   FPX continues through the original startParentClassPayment() function. */
(function(){
  'use strict';
  const escText=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const $=id=>document.getElementById(id);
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
    const {s,st}=accountInfo();if(!s||(!activeRequest(s.student_id)&&st?.status!=='Payment Due')||parentPaymentProcessing)return;
    if(submitting)return;
    chosen=st.paid.length?'fpx':'qr';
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
    refreshParentRequest(s.student_id).finally(()=>{
      if(currentPaymentView(loading,s.student_id))renderParentPayment();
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
      <p>${request.status==='Sending'?'The academy is processing your receipt email.':'The academy has your receipt. The teacher will check the RM50 bank transfer.'}</p>
      <div class="sc-qr-info"><span>Student</span><strong>${escText(s.student_name)} · ${escText(s.student_id)}</strong><span>Package</span><strong>Cycle ${Number(request.cycle_number)} · RM50</strong><span>Reference</span><strong class="sc-ref">${escText(request.id)}</strong></div>
      <button class="secondary" type="button" id="scQrRefreshStatus">Refresh verification status</button>
      <p class="sc-qr-help">Keep this reference while your payment is under review.</p></div>`;
      $('scQrRefreshStatus').addEventListener('click',e=>refreshReceiptStatus(e.currentTarget,s.student_id,request.id));
      return;
    }
    const firstPackage=st.paid.length===0;
    if(firstPackage)chosen='qr';
    body.innerHTML=`<div class="payment-gateway-card sc-gateway"><div class="payment-gateway-icon">RM</div>
      <h3>4-class package payment</h3>
      <p>Student: <strong>${escText(s.student_name)} (${escText(s.student_id)})</strong></p>
      <p>${firstPackage?'Your first RM50 package covers four classes.':'Your current package is complete. Select how to pay for the next four classes.'}</p>
      <div class="sc-method-title">CHOOSE PAYMENT METHOD</div>
      <div class="sc-method-list" role="group" aria-label="Choose payment method">
      ${firstPackage?'':methodCard('fpx','FPX','Online Banking','assets/sc-fpx-logo.png')}
      ${methodCard('qr','DuitNow QR','QR Payment','assets/sc-duitnow-logo.png')}</div>
      <div class="payment-order-summary"><div><span>Current cycle</span><strong>${st.currentCycle}</strong></div><div><span>Classes completed</span><strong>${st.progress} / 4</strong></div><div><span>Amount</span><strong>RM50.00</strong></div></div>
      <p class="sc-method-note">${firstPackage?'Pay with your banking app, then submit the receipt for teacher review.':'FPX opens Billplz checkout. With DuitNow QR, pay through your bank and submit the receipt here.'}</p>
      <button class="primary sc-pay-continue" type="button" id="scQrProceed">${chosen==='qr'?'Continue with DuitNow QR':'Continue with FPX'}</button>
      <div id="scQrPrepareError" class="sc-error" role="alert" hidden></div>
      <div class="payment-security-note">Only verified payments activate the next four-class package.</div></div>`;
    document.querySelectorAll('#parentDetailBody [data-sc-method]').forEach(el=>el.addEventListener('click',()=>{
      chosen=el.getAttribute('data-sc-method');
      $('scQrPrepareError').hidden=true;
      document.querySelectorAll('#parentDetailBody [data-sc-method]').forEach(btn=>{
        const on=btn.getAttribute('data-sc-method')===chosen;
        btn.classList.toggle('is-active',on);btn.setAttribute('aria-pressed',String(on));
      });
      $('scQrProceed').textContent=chosen==='fpx'?'Continue with FPX':'Continue with DuitNow QR';
    }));
    $('scQrProceed')?.addEventListener('click',()=>{
      if(chosen==='fpx')startParentClassPayment();else prepareQr(s);
    });
  }
  async function prepareQr(student){
    const button=$('scQrProceed'),errorBox=$('scQrPrepareError');
    if(!button||button.disabled)return;
    const methods=document.querySelectorAll('#parentDetailBody [data-sc-method]');
    methods.forEach(method=>{method.disabled=true;});
    button.disabled=true;button.textContent='Checking QR payment…';errorBox.hidden=true;
    try{
      const form=new FormData();
      form.append('action','prepare');
      form.append('student_id',String(student.student_id));
      const {data,error}=await supabaseClient.functions.invoke('submit-qr-class-payment',{body:form});
      if(error)throw new Error(await errorText(error,'Unable to check QR payment. Please try again.'));
      if(!data?.success||!Number.isInteger(data.cycle_number)||data.cycle_number<1||data.amount!==50){
        throw new Error('Could not confirm the RM50 package. Refresh your portal and try again.');
      }
      if(currentPaymentView(button,student.student_id))renderQrEntry(student,data.cycle_number);
    }catch(e){
      if(currentPaymentView(button,student.student_id)){errorBox.textContent=e.message;errorBox.hidden=false;}
    }finally{
      methods.forEach(method=>{method.disabled=false;});
      button.disabled=false;button.textContent='Continue with DuitNow QR';
    }
  }
  function renderQrEntry(s,cycle){
    chosen='qr';receipt=null;
    const body=$('parentDetailBody');if(!body)return;
    $('parentDetailEyebrow').textContent='DUITNOW QR · CLASS PAYMENT';
    $('parentDetailTitle').textContent='Scan & Pay RM50';
    body.innerHTML=`<div class="sc-qr-entry">
      <div class="sc-qr-top"><div><h3>Pay Pixel Lynx Sports Enterprise</h3><p>Student: <strong>${escText(s.student_name)}</strong> · ${escText(s.student_id)}</p></div><strong>RM50.00</strong></div>
      <div class="sc-qr-img-wrap"><img src="assets/sc-duitnow-payment-qr-focus.png" alt="Official OCTO Biz DuitNow QR for Pixel Lynx Sports Enterprise"></div>
      <a href="assets/sc-duitnow-payment-qr.png" download="Pixel-Lynx-Sports-DuitNow-QR.png" class="sc-save-qr">↓ Save QR to pay on this phone</a>
      <p class="sc-qr-help">Scan the QR in a supported banking app and check that the recipient is <strong>Pixel Lynx Sports Enterprise</strong>. Enter exactly <strong>RM50.00</strong>. Upload your successful payment receipt below.</p>
      <div class="sc-qr-upload"><label for="scQrReceipt">Payment receipt <span aria-hidden="true">*</span></label>
      <input type="file" id="scQrReceipt" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" aria-describedby="scQrFileHelp">
      <small id="scQrFileHelp">JPG, PNG or PDF · Maximum 5 MB · Uploaded once</small><div id="scQrReceiptStatus" class="sc-qr-file-status" role="status">No receipt selected</div>
      <label for="scQrBankRef">Bank transaction reference <span class="sc-optional">(optional)</span></label>
      <input type="text" id="scQrBankRef" maxlength="80" placeholder="Reference shown in your bank receipt" autocomplete="off"></div>
      <div class="sc-qr-info"><span>Parent</span><strong>${escText(PARENT_CONTEXT.account?.parent_name||'')}</strong><span>Student</span><strong>${escText(s.student_name)} · ${escText(s.student_id)}</strong><span>Package</span><strong>Cycle ${cycle} · four classes</strong><span>Class dates</span><strong>To be confirmed</strong></div>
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
    $('scQrSendReceipt').addEventListener('click',()=>submitReceipt(s.student_id,cycle));
  }
  async function submitReceipt(studentId,cycle){
    if(submitting||!isParent()||!validReceipt(receipt))return;
    if(String(PARENT_CONTEXT.selectedStudentId)!==String(studentId))return;
    const parentId=PARENT_CONTEXT.account?.user_id;
    submitting=true;const button=$('scQrSendReceipt'),errorBox=$('scQrSubmitError');
    button.disabled=true;button.textContent='Emailing receipt securely…';errorBox.hidden=true;
    try{
      const payload=new FormData();payload.append('student_id',String(studentId));payload.append('cycle_number',String(cycle));payload.append('receipt',receipt,receipt.name);
      payload.append('bank_reference',String($('scQrBankRef')?.value||'').trim());
      const {data,error}=await supabaseClient.functions.invoke('submit-qr-class-payment',{body:payload});
      if(error)throw new Error(await errorText(error,'Unable to email the receipt.'));
      if(!data?.success)throw new Error(data?.error||'Email receipt submission was not confirmed.');
      if(!isParent()||PARENT_CONTEXT.account?.user_id!==parentId)return;
      pending.set(String(studentId),{id:data.request_id,status:'Pending Verification',cycle_number:data.cycle_number});
      receipt=null;
      if(currentPaymentView(button,studentId))renderParentPayment();
      if(typeof renderParentPortal==='function')renderParentPortal();
    }catch(e){
      errorBox.textContent=String(e.message||'Unable to submit receipt. Please contact the teacher.');
      errorBox.hidden=false;button.textContent='Retry Receipt Submission';button.disabled=!receipt;
    }finally{submitting=false;}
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
    if(error){console.warn('QR verification statuses are unavailable:',error.message);return;}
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
    if(isParent()){
      await Promise.all((PARENT_CONTEXT.students||[]).map(s=>refreshParentRequest(s.student_id)));
      if(typeof renderParentPortal==='function')renderParentPortal();
    }
  };
  window.openParentClassPayment=openPanel;
  const oldSignOut=window.signOut;
  if(typeof oldSignOut==='function')window.signOut=async function(...args){pending.clear();receipt=null;return oldSignOut(...args);};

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
    const {data,error}=await supabaseClient.from('qr_class_payment_submissions').select('id,student_id,student_name,parent_name,amount,cycle_number,bank_reference,receipt_name,status,review_reason,reviewed_at,created_at').order('created_at',{ascending:false}).limit(250);
    if(error){teacherRows=[];if(notice)notice.textContent='QR review is not available yet. Deploy the V14 database migration and Edge Functions first. '+error.message;renderTeacher();return;}
    teacherRows=data||[];if(notice)notice.textContent='Check the bank transfer and corresponding emailed receipt before approving.';
    renderTeacher();const count=teacherRows.filter(r=>r.status==='Pending Verification').length;
    if($('scQrTeacherCount'))$('scQrTeacherCount').textContent=String(count);
  }
  function visibleRows(){return teacherRows.filter(r=>{
    if(teacherTab==='Pending Verification'&&r.status!=='Pending Verification')return false;
    if(teacherTab==='Reviewed'&&!['Approved','Rejected'].includes(r.status))return false;
    return !teacherSearch||[r.student_name,r.student_id,r.parent_name,r.bank_reference,r.id].some(v=>String(v||'').toLowerCase().includes(teacherSearch));
  });}
  function renderTeacher(){
    if(!$('scQrTeacherTiles'))return;
    const count=teacherRows.filter(r=>r.status==='Pending Verification').length;
    $('scQrPendingNumber').textContent=String(count);
    if($('scQrTeacherCount'))$('scQrTeacherCount').textContent=String(count);
    const rows=visibleRows();
    $('scQrTeacherTiles').innerHTML=rows.map(r=>`<button type="button" class="sc-qr-tile ${expanded===r.id?'is-expanded':''}" data-sc-request="${escText(r.id)}" aria-expanded="${expanded===r.id}">
      <span class="sc-tile-head"><span class="sc-tile-icon">▣</span><span class="sc-tile-amount">RM50</span></span><strong>${escText(r.student_name)}</strong><span class="sc-tile-sub">${escText(r.student_id)} · Cycle ${Number(r.cycle_number)||'—'}</span>
      <span class="sc-tile-foot"><span class="sc-tile-status ${r.status==='Approved'?'approved':r.status==='Rejected'?'rejected':''}">${r.status==='Pending Verification'?'Pending':escText(r.status)}</span><span class="sc-tile-chevron">${expanded===r.id?'⌃':'⌄'}</span></span>
      </button>`).join('')||'<div class="sc-qr-empty">No matching payments in this category.</div>';
    $('scQrTeacherTiles').querySelectorAll('[data-sc-request]').forEach(btn=>btn.addEventListener('click',()=>{
      const id=btn.getAttribute('data-sc-request');expanded=expanded===id?null:id;rejecting=null;renderTeacher();
    }));
    const detail=$('scQrTeacherDetails');const item=teacherRows.find(r=>r.id===expanded);
    if(!item){detail.hidden=true;detail.innerHTML='';return;}
    detail.hidden=false;
    detail.innerHTML=`<div class="sc-details-heading"><div><span class="sc-method-title">PAYMENT DETAILS</span><h3>${escText(item.student_name)} <small>${escText(item.student_id)}</small></h3></div><button type="button" class="sc-close" id="scQrCollapse" aria-label="Collapse payment details">×</button></div>
      <div class="sc-qr-info"><span>Parent</span><strong>${escText(item.parent_name)}</strong><span>Amount</span><strong>RM50.00</strong><span>Package</span><strong>Cycle ${Number(item.cycle_number)||'—'} · 4 classes</strong><span>Class dates</span><strong>To be confirmed</strong>
      <span>Bank reference</span><strong class="sc-ref">${escText(item.bank_reference||'Not provided — check emailed receipt')}</strong><span>Request reference</span><strong class="sc-ref">${escText(item.id)}</strong>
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
    const message=action==='approve'?`Confirm that you checked the bank account and received RM50 for ${item.student_name} (${item.student_id})? This activates the next package.`:
      `Reject the QR receipt for ${item.student_name}? The package will remain unpaid.`;
    const ok=typeof appConfirm==='function'?await appConfirm(message,action==='approve'?'Approve Verified Payment?':'Reject Payment Receipt?','PAYMENT'):window.confirm(message);
    if(!ok)return;
    teacherBusy=true;
    try{
      const {data,error}=await supabaseClient.functions.invoke('review-qr-class-payment',{body:{request_id:item.id,action,reason}});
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
      supabaseClient.from('qr_class_payment_submissions').select('id',{count:'exact',head:true}).eq('status','Pending Verification')
        .then(({count,error})=>{if(!error&&$('scQrTeacherCount'))$('scQrTeacherCount').textContent=String(count||0);});
    }
    return result;
  };
  document.addEventListener('DOMContentLoaded',()=>createTeacherButton());
})();
