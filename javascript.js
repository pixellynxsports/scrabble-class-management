/* Scrabble Class Management, Supabase online version */
let DATA={students:[],attendance:[],payments:[],orders:[],achievements:[],cancellations:[],config:{fee:50,classesPerCycle:4,classTimes:['10:30 AM','2:00 PM']}};
let orderTab='Scrabble Set';let currentProfileId='';let studentView='active';let selectedOrderIds=new Set();let studentSortKey='studentName';let studentSortDirection='asc';
const supabaseClient=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_PUBLISHABLE_KEY);
let authReady=false;
let loginMode='parent';
let currentUserRole='guest';
let PARENT_CONTEXT={account:null,students:[],achievements:[],tournaments:[]};
let teacherPreviewMode=false;
let teacherPreviewPreviousPage='students';
let parentEntryNoticeShown=false;
let parentNoticeTimer=null;
let parentTournamentExpiryTimer=null;
let parentTournamentRefreshTimer=null;
let passwordChangeInProgress=false;
let authInitialised=false,activeUserId=null;
const parentPaymentReturn=new URLSearchParams(window.location.search).get('payment_return')==='1';
let parentPaymentProcessing=false;
let parentPaymentReturnHandled=false;
async function loadAchievementsSafely(studentIds=null){
  try{
    let query=supabaseClient.from('student_achievements').select('*').order('achievement_date',{ascending:false});
    if(Array.isArray(studentIds)&&studentIds.length)query=query.in('student_id',studentIds);
    const {data,error}=await query;
    if(error){
      console.warn('Achievements are temporarily unavailable:',error);
      return [];
    }
    return data||[];
  }catch(error){
    console.warn('Achievements are temporarily unavailable:',error);
    return [];
  }
}
async function loadRemoteData(){
  const [s,a,p,o,settings]=await Promise.all([
    supabaseClient.from('students').select('*').order('student_name'),
    supabaseClient.from('attendance').select('*').order('attendance_date',{ascending:false}),
    supabaseClient.from('payments').select('*').order('payment_date',{ascending:false}),
    supabaseClient.from('orders').select('*').order('order_date',{ascending:false}),
    supabaseClient.from('settings').select('*')
  ]);
  for(const result of [s,a,p,o,settings]){if(result.error)throw dbError(result.error)}
  const cancellationResult=await supabaseClient.from('class_cancellations').select('*').order('cancellation_date',{ascending:false});
  // Class cancellations are an optional extension to the core Teacher Portal.
  // A fresh table can briefly remain absent from PostgREST's schema cache after
  // the migration is run. Do not block authentication while the cache catches up.
  const cancellationErrorCode=cancellationResult.error?.code||'';
  const cancellationErrorMessage=String(cancellationResult.error?.message||'').toLowerCase();
  const cancellationTableUnavailable=cancellationErrorCode==='42P01'||cancellationErrorCode==='PGRST205'||(cancellationErrorCode==='42501'&&cancellationErrorMessage.includes('class_cancellations')&&cancellationErrorMessage.includes('permission denied'))||(cancellationErrorMessage.includes('class_cancellations')&&cancellationErrorMessage.includes('schema cache'));
  if(cancellationResult.error&&!cancellationTableUnavailable)throw dbError(cancellationResult.error);
  const cancellations=cancellationResult.error?[]:(cancellationResult.data||[]);
  const cfg={fee:50,classesPerCycle:4,classTimes:['10:30 AM','2:00 PM']};
  settings.data?.forEach(x=>{if(x.setting==='fee')cfg.fee=Number(x.value)||50;if(x.setting==='classesPerCycle')cfg.classesPerCycle=Number(x.value)||4;if(x.setting==='classTimes'){try{const v=JSON.parse(x.value);if(Array.isArray(v)&&v.length)cfg.classTimes=v}catch(e){}}});
  // Achievements are loaded separately so an optional achievements table or storage issue
  // can never block the main Teacher Portal startup.
  return {students:(s.data||[]).map(studentFromDb),attendance:(a.data||[]).map(attendanceFromDb),payments:(p.data||[]).map(paymentFromDb),orders:(o.data||[]).map(orderFromDb),achievements:[],cancellations,config:cfg};
}
async function refreshOnline(silent=false){if(currentUserRole==='parent'){await loadParentPortal();return;}if(currentUserRole!=='teacher')return;try{const loaded=await loadRemoteData();if(currentUserRole!=='teacher')return;DATA=loaded;document.getElementById('connection').textContent='● Online';document.getElementById('connection').classList.remove('off');renderAll();if(!silent)appNotify('Online data refreshed.')}catch(e){document.getElementById('connection').textContent='● Connection error';document.getElementById('connection').classList.add('off');if(!silent)appNotify(e.message||e);throw e}}
async function getCurrentParentAccount(){const {data,error}=await supabaseClient.auth.getUser();if(error)throw dbError(error);const uid=data.user?.id;if(!uid)throw new Error('Your session has expired. Please sign in again.');const {data:account,error:accountError}=await supabaseClient.from('parent_accounts').select('user_id,parent_name,email,whatsapp,active,must_change_password').eq('user_id',uid).maybeSingle();if(accountError)throw dbError(accountError);return account;}
async function loadParentPortal(){
  const account=await getCurrentParentAccount();
  if(!account)throw new Error('This account is not registered as a parent account.');
  if(account.active===false)throw new Error('This parent account is inactive. Please contact the teacher.');

  const {data:links,error:linkError}=await supabaseClient
    .from('parent_students')
    .select('student_id')
    .eq('parent_user_id',account.user_id);
  if(linkError)throw dbError(linkError);

  const ids=(links||[]).map(x=>x.student_id).filter(Boolean);
  let students=[],attendance=[],payments=[],orders=[],tournaments=[],reviewRequests=[];

  if(ids.length){
    const [s,a,p,o,t]=await Promise.all([
      supabaseClient.from('students')
        .select('student_id,student_name,school,age,scrabble_experience,parent_guardian,whatsapp,normal_class_time,email,registration_date,active')
        .in('student_id',ids).order('student_name'),
      supabaseClient.from('attendance')
        .select('*').in('student_id',ids).order('attendance_date',{ascending:false}),
      supabaseClient.from('payments')
        .select('*').in('student_id',ids).order('payment_date',{ascending:false}),
      supabaseClient.from('orders')
        .select('*').in('student_id',ids).order('order_date',{ascending:false}),
      supabaseClient.from('tournaments')
        .select('*').order('event_date',{ascending:false}).order('created_at',{ascending:false})
    ]);

    for(const result of [s,a,p,o,t]){if(result.error)throw dbError(result.error);}
    students=s.data||[];
    attendance=(a.data||[]).map(attendanceFromDb);
    payments=(p.data||[]).map(paymentFromDb);
    orders=(o.data||[]).map(orderFromDb);

    const {data:reviewData,error:reviewError}=await supabaseClient
      .from('student_review_requests')
      .select('*').in('student_id',ids).order('requested_at',{ascending:false});
    if(reviewError){
      if(reviewError.code==='42P01') reviewRequests=[];
      else throw dbError(reviewError);
    }else{
      reviewRequests=reviewData||[];
    }

    // Tournament data is retained for active children only. Archived children
    // never receive tournament data in their Parent Portal view.
    const activeIds=students
      .filter(x=>x.active!==false)
      .map(x=>String(x.student_id));

    const visibleTournamentIds=(t.data||[]).map(x=>x.tournament_id).filter(Boolean);
    if(activeIds.length&&visibleTournamentIds.length){
      const {data:players,error:playerError}=await supabaseClient
        .from('tournament_players')
        .select('*')
        .in('tournament_id',visibleTournamentIds)
        .in('student_id',activeIds);
      if(playerError)throw dbError(playerError);

      const playerTournamentIds=[...(players||[])].map(x=>x.tournament_id).filter(Boolean);
      if(playerTournamentIds.length){
        const [rr,mm,ww]=await Promise.all([
          supabaseClient.from('tournament_rounds').select('*').in('tournament_id',playerTournamentIds).order('round_number'),
          supabaseClient.from('tournament_matches').select('*').in('tournament_id',playerTournamentIds).order('round_number').order('match_number'),
          supabaseClient.from('tournament_awards').select('*').in('tournament_id',playerTournamentIds).order('rank')
        ]);
        for(const result of [rr,mm,ww]){if(result.error)throw dbError(result.error);}
        const byId={};
        (t.data||[]).filter(x=>playerTournamentIds.includes(x.tournament_id))
          .forEach(x=>byId[x.tournament_id]={...x,players:[],rounds:[],matches:[],awards:[]});
        (players||[]).forEach(x=>byId[x.tournament_id]?.players.push(x));
        (rr.data||[]).forEach(x=>byId[x.tournament_id]?.rounds.push(x));
        (mm.data||[]).forEach(x=>byId[x.tournament_id]?.matches.push(x));
        (ww.data||[]).forEach(x=>byId[x.tournament_id]?.awards.push(x));
        tournaments=Object.values(byId);
      }
    }
  }

  const applicationResult=await supabaseClient.from('student_registrations')
    .select('registration_id,student_name,status,submitted_at,rejection_reason').eq('parent_user_id',account.user_id)
    .in('status',['Pending Review','Rejected']).order('submitted_at',{ascending:false});
  if(currentUserRole!=='parent'||teacherPreviewMode)return;
  PARENT_CONTEXT={
    applications:applicationResult.data||[],account,
    students,
    attendance,
    payments,
    orders,
    reviewRequests,
    achievements:[],
    tournaments,
    selectedStudentId: students.find(s=>s.student_id===PARENT_CONTEXT.selectedStudentId)?.student_id ||
      students.find(s=>s.active!==false)?.student_id||ids[0]||''
  };

  renderParentPortal();
  setConnection('● Online',false);

  const activeIds=students.filter(x=>x.active!==false).map(x=>String(x.student_id));
  if(activeIds.length){
    const context=PARENT_CONTEXT;
    loadAchievementsSafely(activeIds).then(records=>{
      if(PARENT_CONTEXT!==context||currentUserRole!=="parent")return;
      PARENT_CONTEXT.achievements=records;
      renderParentPortal();
    }).catch(()=>{});
  }

  if(parentPaymentReturn&&!parentPaymentReturnHandled&&!parentPaymentProcessing){
    parentPaymentReturnHandled=true;
    checkReturnedPayment();
  }
}
/* ===== PAYMENT DOMAIN ===== */
let paymentStateCache=new Map();
let paymentStateCachePayments=null;
let paymentStateCacheAttendance=null;
function calculatePaymentState(payments,attendance,sid){
  if(paymentStateCachePayments!==payments||paymentStateCacheAttendance!==attendance){
    paymentStateCache=new Map();
    paymentStateCachePayments=payments;
    paymentStateCacheAttendance=attendance;
  }
  const cacheKey=String(sid);
  const cached=paymentStateCache.get(cacheKey);
  if(cached)return cached;

  const paid=payments
    .filter(p=>String(p['Student ID'])===String(sid)&&String(p.Status||'').toLowerCase()==='paid')
    .sort((a,b)=>(Number(a['Cycle Number'])||0)-(Number(b['Cycle Number'])||0));

  const present=attendance
    .filter(a=>String(a['Student ID'])===String(sid)&&String(a.Status||'')==='Present')
    .sort((a,b)=>attendanceDateKey(a.Date).localeCompare(attendanceDateKey(b.Date)));

  // Each paid RM50 payment owns one four-class package.
  // Package 1 owns Present records 1-4, package 2 owns 5-8, and so on.
  // A package exists only after its payment is recorded.
  // Attendance after a completed package therefore remains unassigned until
  // the next payment is made.
  const packageSize=4;

  if(!paid.length){
    const result={
      classes:[],
      progress:0,
      status:'Payment Due',
      coveredIds:new Set(),
      currentCycle:1,
      paid:[],
      activePrepaid:false,
      lastPayment:null
    };
    paymentStateCache.set(cacheKey,result);
    return result;
  }

  const currentPackageIndex=Math.max(0,paid.length-1);
  const classes=present.slice(currentPackageIndex*packageSize,(currentPackageIndex+1)*packageSize);
  const progress=classes.length;
  const status=progress>=packageSize?'Payment Due':progress===packageSize-1?'Almost Due':'Paid';

  const coveredIds=new Set();
  paid.forEach((p,index)=>{
    present
      .slice(index*packageSize,(index+1)*packageSize)
      .forEach(a=>{
        const id=String(a['Attendance ID']||'');
        if(id)coveredIds.add(id);
      });
  });

  const latestPayment=paid[paid.length-1]||null;
  const latestCycle=Number(latestPayment?.['Cycle Number'])||paid.length;

  const result={
    classes,
    progress,
    status,
    coveredIds,
    currentCycle:latestCycle,
    paid,
    activePrepaid:progress<packageSize,
    lastPayment:latestPayment
  };
  paymentStateCache.set(cacheKey,result);
  return result;
}
function parentPaymentState(sid){
  return calculatePaymentState(PARENT_CONTEXT.payments,PARENT_CONTEXT.attendance,sid);
}
function parentStatusBadge(state){const cls=state.status==='Payment Due'?'absent':state.status==='Almost Due'?'almost':'present';return `<span class="badge ${cls}">${esc(state.status)}</span>`}
function selectParentChild(id){PARENT_CONTEXT.selectedStudentId=String(id);renderParentPortal();}
function parentPackagePaymentButton(state,extraClass=''){
  const active=state.status==='Payment Due';
  if(teacherPreviewMode)return `<button class="parent-pay-btn ghost ${extraClass}" disabled>Preview Only</button>`;
  return `<button class="parent-pay-btn ${active?'active':'ghost'} ${extraClass}" ${active?`onclick="openParentClassPayment()"`:'disabled'}>Pay RM50</button>`;
}
function renderActionRequired(state){
  const box=document.getElementById('parentActionRequired');
  if(!box)return;
  if(state.status==='Payment Due'){
    box.innerHTML=`<div class="action-required action-due"><div class="action-icon">!</div><div class="action-copy"><div class="eyebrow">ACTION REQUIRED</div><h3>Your 4-class package is complete.</h3><p>Please make payment for the next 4-class package.</p></div><div class="action-side"><strong>RM50</strong>${parentPackagePaymentButton(state,'action-pay')}</div></div>`;
    box.classList.remove('hidden');
    if(parentNoticeTimer){clearTimeout(parentNoticeTimer);parentNoticeTimer=null;}
    return;
  }
  if(parentEntryNoticeShown){box.innerHTML=`<div class="action-required action-ok"><div class="action-icon">✓</div><div class="action-copy"><div class="eyebrow">STATUS</div><h3>Everything up to date</h3></div></div>`;box.classList.remove('hidden');parentEntryNoticeShown=false;if(parentNoticeTimer)clearTimeout(parentNoticeTimer);parentNoticeTimer=setTimeout(()=>box.classList.add('hidden'),10000);}
  else box.classList.add('hidden');
}
function openParentPanel(type){
  const modal=document.getElementById('parentDetailModal');
  const body=document.getElementById('parentDetailBody');
  if(!modal||!body)return;
  const s=PARENT_CONTEXT.students.find(x=>String(x.student_id)===String(PARENT_CONTEXT.selectedStudentId));
  if(!s)return;
  const sid=String(s.student_id);
  const attendance=PARENT_CONTEXT.attendance.filter(a=>String(a['Student ID'])===sid).sort((a,b)=>attendanceDateKey(b.Date).localeCompare(attendanceDateKey(a.Date)));
  const payments=PARENT_CONTEXT.payments.filter(p=>String(p['Student ID'])===sid).sort((a,b)=>new Date(b['Payment Date'])-new Date(a['Payment Date']));
  const archivedStudent=s.active===false;
  const orders=PARENT_CONTEXT.orders.filter(o=>String(o['Student ID'])===sid&&(archivedStudent||!['yes','true'].includes(String(o.Archived||'').toLowerCase()))).sort((a,b)=>new Date(b['Order Date'])-new Date(a['Order Date']));
  const state=parentPaymentState(sid);
  let title='',eyebrow='',content='';
  if(type==='package'){
    title='Current Package';eyebrow='4-CLASS PACKAGE';
    const rows=state.classes.map((a,i)=>`<div class="detail-list-row"><div class="detail-index">${i+1}</div><div class="detail-main"><b>${esc(formatDateClient(a.Date))}</b><small>${esc(a['Actual Class Time']||'Class time not recorded')}</small></div><span class="badge present">Present</span></div>`).join('')||'<div class="empty">No Present classes in the current package yet.</div>';
    content=`<div class="detail-summary-grid"><div><small>Current Cycle</small><strong>${esc(state.currentCycle)}</strong></div><div><small>Classes Used</small><strong>${state.progress} / 4</strong></div><div><small>Remaining</small><strong>${Math.max(0,4-state.progress)}</strong></div><div><small>Status</small>${parentStatusBadge(state)}</div></div><div class="parent-progress large"><div style="width:${Math.min(100,state.progress/4*100)}%"></div></div><div class="detail-section-head"><h3>Classes in this package</h3>${parentPackagePaymentButton(state)}</div><div class="detail-list">${rows}</div>`;
  }else if(type==='attendance'){
    title='Attendance History';eyebrow='ATTENDANCE';
    const present=attendance.filter(a=>a.Status==='Present').length, absent=attendance.filter(a=>a.Status==='Absent').length;
    content=`<div class="detail-summary-grid"><div><small>Total Records</small><strong>${attendance.length}</strong></div><div><small>Present</small><strong>${present}</strong></div><div><small>Absent</small><strong>${absent}</strong></div><div><small>Attendance Rate</small><strong>${attendance.length?Math.round(present/attendance.length*100):0}%</strong></div></div><div class="detail-list">${attendance.map(a=>`<div class="detail-list-row"><div class="detail-main"><b>${esc(formatDateClient(a.Date))}</b><small>${esc(a['Actual Class Time']||'')}</small></div>${a.Status==='Present'?'<span class="badge present">Present</span>':a.Status==='Absent'?'<span class="badge absent">Absent</span>':'<span class="badge neutral">Not marked</span>'}</div>`).join('')||'<div class="empty">No attendance records yet.</div>'}</div>`;
  }else if(type==='payments'){
    title='Payment History';eyebrow='PAYMENTS';
    content=`<div class="detail-list">${payments.map(p=>`<div class="detail-list-row payment-detail-row"><div class="detail-main"><b>Cycle ${esc(p['Cycle Number']||'-')}</b><small>${esc(formatDateClient(p['Payment Date']))} · ${esc(p['Classes Covered']||'')}</small></div><div class="detail-right"><strong>RM${esc(p.Amount||0)}</strong><span class="badge ${String(p.Status||'').toLowerCase()==='paid'?'paid':'absent'}">${esc(p.Status||'')}</span></div></div>`).join('')||'<div class="empty">No payment records yet.</div>'}</div>`;
  }else if(type==='orders'){
    title='My Orders';eyebrow='ORDERS';
    content=`<div class="detail-list">${orders.map(o=>`<button class="order-detail-row" onclick="openParentOrderDetail('${esc(o['Order ID'])}')"><div class="detail-main"><b>${esc(o.Product||'Order')}</b><small>${o.Product==='T Shirt'?`Size ${esc(o.Size||'-')} · `:''}Qty ${esc(o.Quantity||1)} · ${esc(formatDateClient(o['Order Date']))}</small></div><div class="detail-right"><strong>RM${esc(o.Total||0)}</strong><span class="badge ${String(o['Payment Status']||'').toLowerCase()==='paid'?'paid':'absent'}">${esc(o['Payment Status']||'')}</span></div><span class="detail-chevron">›</span></button>`).join('')||'<div class="empty">No orders recorded.</div>'}</div>`;
  }
  document.getElementById('parentDetailEyebrow').textContent=eyebrow;document.getElementById('parentDetailTitle').textContent=title;body.innerHTML=content;modal.classList.remove('hidden');document.body.classList.add('modal-open');
}
function closeParentPanel(){document.getElementById('parentDetailModal')?.classList.add('hidden');document.body.classList.remove('modal-open');}
async function openParentClassPayment(){
  const body=document.getElementById('parentDetailBody');
  if(!body)return;
  const s=PARENT_CONTEXT.students.find(x=>String(x.student_id)===String(PARENT_CONTEXT.selectedStudentId));
  if(!s)return;
  const state=parentPaymentState(s.student_id);
  if(state.status!=='Payment Due' || parentPaymentProcessing)return;
  document.getElementById('parentDetailEyebrow').textContent='CLASS PACKAGE PAYMENT';
  document.getElementById('parentDetailTitle').textContent='Pay RM50';
  body.innerHTML=`<div class="payment-gateway-card">
    <div class="payment-gateway-icon">RM</div>
    <div><h3>4-class package payment</h3>
    <p>Student: <strong>${esc(s.student_name)}</strong></p>
    <p>Your current package is complete. The next package fee is RM50.</p></div>
    <div class="payment-method-row"><span>Payment method</span><strong>FPX · Online Banking</strong></div>
    <div class="payment-order-summary">
      <div><span>Current cycle</span><strong>${esc(state.currentCycle)}</strong></div>
      <div><span>Classes completed</span><strong>${state.progress} / 4</strong></div>
      <div><span>Amount</span><strong>RM50</strong></div>
    </div>
    <div class="payment-gateway-note">You will be taken to the secure Billplz payment page to choose your bank and complete the FPX payment.</div>
    <button class="primary payment-proceed-btn" id="parentRealPayButton" onclick="startParentClassPayment()">Continue to secure payment</button>
    <div class="payment-security-note">Your Billplz payment is processed on the secure Billplz payment page. Your bank credentials are never entered into this portal.</div>
  </div>`;
  document.getElementById('parentDetailModal')?.classList.remove('hidden');
  document.body.classList.add('modal-open');
}

async function startParentClassPayment(selected){
  if(parentPaymentProcessing||currentUserRole!=='parent'||teacherPreviewMode)return;
  const ids=selected||[PARENT_CONTEXT.selectedStudentId];
  if(!ids.length)return;
  const cycles=Object.fromEntries(ids.map(id=>{const st=parentPaymentState(id);return [id,st.paid.length?st.currentCycle+1:1]}));
  const button=document.getElementById('scQrProceed')||document.getElementById('parentRealPayButton');
  parentPaymentProcessing=true;
  if(button){button.disabled=true;button.textContent='Opening Billplz…';}
  try{
    const owner=PARENT_CONTEXT.account.user_id;
    const redirect_url=location.origin+location.pathname.replace(/index\.html$/,'')+'?payment_return=1';
    const {data,error}=await supabaseClient.functions.invoke('create-class-payment',{body:{student_ids:ids,cycles,redirect_url}});
    if(error){
      let message;try{message=(await error.context.json()).error;}catch{}
      throw new Error(message||'Could not confirm checkout. Check your payments before retrying.');
    }
    if(!data?.success||data.amount!==50*ids.length||!/^https:\/\/(www\.)?billplz\.com\/bills\/[a-zA-Z0-9_-]+$/.test(data.bill_url)||
      !data.items?.every(i=>cycles[i.student_id]===i.cycle_number)||data.items.length!==ids.length)
      throw new Error('Payment details have changed. Refresh before paying.');
    if(PARENT_CONTEXT.account?.user_id!==owner)throw new Error('Please sign in again.');
    try{sessionStorage.setItem('academy-checkout',JSON.stringify({owner,cycles}));}catch{}
    location.assign(data.bill_url);
  }catch(e){
    parentPaymentProcessing=false;
    if(button){button.disabled=false;button.textContent='Continue with FPX';}
    const alert=document.getElementById('scQrPrepareError');
    if(alert){alert.hidden=false;alert.textContent=e.message;}else appNotify(e.message);
  }
}
let paymentReturnMessage='';
function showPaymentReturnNotice(){
  const box=document.getElementById('academyReturn');
  if(box){box.hidden=!paymentReturnMessage;box.textContent=paymentReturnMessage;}
}
async function checkReturnedPayment(){
  if(!parentPaymentReturn||currentUserRole!=='parent')return;
  let saved;try{saved=JSON.parse(sessionStorage.getItem('academy-checkout'));}catch{}
  const owner=PARENT_CONTEXT.account?.user_id;
  const pairs=owner&&saved?.owner===owner?Object.entries(saved.cycles||{}):[];
  paymentReturnMessage='Checking your payment. Please wait before paying again.';
  showPaymentReturnNotice();
  let paid=false;
  for(let i=0;i<5;i++){
    if(currentUserRole!=='parent'||PARENT_CONTEXT.account?.user_id!==owner)return;
    if(pairs.length&&pairs.every(([id,n])=>parentPaymentState(id).paid.some(p=>Number(p['Cycle Number'])===n))){paid=true;break;}
    if(i<4){await new Promise(r=>setTimeout(r,1800));if(PARENT_CONTEXT.account?.user_id!==owner)return;try{await loadParentPortal();}catch{}}
  }
  paymentReturnMessage=paid?'Payment confirmed · RM'+(pairs.length*50)+' across '+pairs.length+' package(s).':'Payment not confirmed yet. Refresh your portal. If your bank deducted money, contact the teacher before paying again.';
  showPaymentReturnNotice();
  try{history.replaceState({},document.title,location.pathname);if(paid)sessionStorage.removeItem('academy-checkout');}catch{}
}
window.addEventListener('pageshow',e=>{if(e.persisted&&parentPaymentProcessing){parentPaymentProcessing=false;closeParentPanel();refreshOnline(true).catch(()=>{});}});
function orderPaymentDisplay(order){
  const proof=String(order?.['Payment Proof Status']||'Not Submitted');
  const paid=String(order?.['Payment Status']||'').toLowerCase()==='paid';
  if(paid||proof==='Verified')return {label:'Paid',badge:'paid'};
  if(proof==='Submitted')return {label:'Awaiting Confirmation',badge:'almost'};
  return {label:'Unpaid',badge:'absent'};
}

function openParentOrderDetail(id){
  const order=PARENT_CONTEXT.orders.find(o=>String(o['Order ID'])===String(id));if(!order)return;
  document.getElementById('parentDetailEyebrow').textContent='ORDER DETAILS';document.getElementById('parentDetailTitle').textContent=order.Product||'Order';
  const proof=String(order['Payment Proof Status']||'Not Submitted');
  const payment=orderPaymentDisplay(order);
  const proofBadge=proof==='Submitted'?'<span class="badge almost">Proof Submitted</span>':proof==='Verified'?'<span class="badge paid">Verified</span>':proof==='Rejected'?'<span class="badge absent">Rejected</span>':'<span class="badge neutral">Not Submitted</span>';
  const paymentArea=payment.label==='Paid'?'<div class="payment-confirmed">✓ Payment received and verified</div>':proof==='Submitted'?`<div class="payment-proof-pending"><b>Payment proof submitted</b><small>Your receipt has been received. Payment is awaiting teacher confirmation.</small>${order['Payment Receipt Name']?`<div class="subtle">${esc(order['Payment Receipt Name'])}</div>`:''}</div>`:proof==='Rejected'?`<div class="payment-proof-pending rejected"><b>Payment proof was rejected</b><small>Please submit a new receipt after checking your payment details.</small>${order['Payment Verification Notes']?`<div class="subtle">Reason: ${esc(order['Payment Verification Notes'])}</div>`:''}<button class="primary" style="margin-top:12px" onclick="showOrderQr('${esc(order['Order ID'])}')">Submit New Receipt</button></div>`:`<div class="order-pay-area"><div><b>Payment required</b><small>Scan the Pixel Lynx Sports Enterprise DuitNow QR, then upload one payment receipt.</small></div><button class="primary" onclick="showOrderQr('${esc(order['Order ID'])}')">Pay</button></div>`;
  document.getElementById('parentDetailBody').innerHTML=`<div class="order-detail-card"><div class="detail-summary-grid order-summary"><div><small>Order ID</small><strong>${esc(order['Order ID'])}</strong></div><div><small>Total</small><strong>RM${esc(order.Total||0)}</strong></div><div><small>Payment</small><span class="badge ${payment.badge}">${esc(payment.label)}</span></div><div><small>Payment Proof</small>${proofBadge}</div></div><div class="order-info-grid"><div><small>Product</small><b>${esc(order.Product||'-')}</b></div><div><small>Size</small><b>${order.Product==='T Shirt'?esc(order.Size||'-'):'-'}</b></div><div><small>Quantity</small><b>${esc(order.Quantity||1)}</b></div><div><small>Unit Price</small><b>RM${esc(order['Unit Price']||0)}</b></div><div><small>Order Date</small><b>${esc(formatDateClient(order['Order Date']))}</b></div><div><small>Order Status</small><b>${esc(order['Order Status']||'-')}</b></div></div>${paymentArea}</div>`;
}

function showOrderQr(orderId){
  if(teacherPreviewMode){appNotify('Teacher Preview is read only.');return;}
  const order=PARENT_CONTEXT.orders.find(o=>String(o['Order ID'])===String(orderId));if(!order)return;
  document.getElementById('parentDetailEyebrow').textContent='ORDER PAYMENT';document.getElementById('parentDetailTitle').textContent='DuitNow QR Payment';
  document.getElementById('parentDetailBody').innerHTML=`<div class="qr-payment-card"><h3>Pay your order</h3><p>Scan the QR code below to make payment to <strong>Pixel Lynx Sports Enterprise</strong>.</p><div class="qr-order-amount">Order ${esc(order['Order ID'])} · <b>RM${esc(order.Total||0)}</b></div><img src="assets/pixel-lynx-duitnow-qr.jpeg" alt="Pixel Lynx Sports Enterprise DuitNow QR"><div class="qr-note">After payment, choose your bank receipt below. Upload one receipt, then click <strong>Complete Payment</strong>. Payment stays pending until the teacher verifies the bank transaction.</div><div class="receipt-upload-box"><label for="orderReceiptInput"><b>Upload payment receipt</b><span>One receipt only · JPG, PNG, WEBP or PDF · up to 10 MB</span></label><input id="orderReceiptInput" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onchange="prepareOrderReceipt()"><button class="primary complete-payment-btn" id="completeOrderPaymentBtn" type="button" disabled onclick="submitOrderReceipt('${esc(order['Order ID'])}')">Complete Payment</button><div id="orderReceiptStatus" class="subtle"></div></div></div>`;
}

function prepareOrderReceipt(){
  const input=document.getElementById('orderReceiptInput');const button=document.getElementById('completeOrderPaymentBtn');const status=document.getElementById('orderReceiptStatus');const file=input?.files?.[0];
  if(!file){if(button)button.disabled=true;if(status)status.textContent='';return;}
  if(file.size>10*1024*1024){appNotify('Receipt must be 10 MB or smaller.');input.value='';if(button)button.disabled=true;return;}
  const allowed=['image/jpeg','image/png','image/webp','application/pdf'];if(!allowed.includes(file.type)){appNotify('Use JPG, PNG, WEBP or PDF for the receipt.');input.value='';if(button)button.disabled=true;return;}
  if(button)button.disabled=false;if(status)status.textContent=`Selected: ${file.name}`;
}

async function submitOrderReceipt(orderId){
  const input=document.getElementById('orderReceiptInput');const button=document.getElementById('completeOrderPaymentBtn');const status=document.getElementById('orderReceiptStatus');const file=input?.files?.[0];if(!file)return;
  if(file.size>10*1024*1024){appNotify('Receipt must be 10 MB or smaller.');input.value='';if(button)button.disabled=true;return;}
  const allowed=['image/jpeg','image/png','image/webp','application/pdf'];if(!allowed.includes(file.type)){appNotify('Use JPG, PNG, WEBP or PDF for the receipt.');input.value='';if(button)button.disabled=true;return;}
  if(button){button.disabled=true;button.textContent='Submitting...';}if(input)input.disabled=true;if(status)status.textContent='Uploading receipt and submitting payment proof...';
  try{
    const form=new FormData();form.append('order_id',String(orderId));form.append('receipt',file,file.name);
    const {data,error}=await supabaseClient.functions.invoke('submit-order-payment-proof',{body:form});
    if(error)throw new Error(error.message||'Unable to submit the receipt.');
    if(!data?.success)throw new Error(data?.error||'Unable to submit the receipt.');
    await loadParentPortal();
    const fresh=PARENT_CONTEXT.orders.find(o=>String(o['Order ID'])===String(orderId));
    if(fresh)openParentOrderDetail(orderId);
  }catch(e){if(status)status.textContent='';if(input)input.disabled=false;if(button){button.disabled=false;button.textContent='Complete Payment';}appNotify(e.message||'Unable to submit the receipt.');}
}
/* ===== PARENT PORTAL UI ===== */
function parentCertificateRecords(studentId){
  return (PARENT_CONTEXT.achievements||[])
    .filter(function(a){
      return String(a.student_id)===String(studentId)&&
        String(a.source_type||'')==='tournament'&&
        String(a.certificate_path||a.file_path||'').length>0;
    })
    .sort(function(a,b){
      const da=new Date(a.achievement_date||0).getTime();
      const db=new Date(b.achievement_date||0).getTime();
      return db-da;
    });
}

function parentCertificateMonthLabel(value){
  const d=new Date(value||0);
  if(Number.isNaN(d.getTime()))return 'Other Certificates';
  return d.toLocaleDateString(undefined,{month:'long',year:'numeric'});
}

function parentCertificateCard(a){
  const path=a.certificate_path||a.file_path||'';
  const title=a.certificate_caption||a.title||'Certificate';
  return '<article class="parent-certificate-grid-card">'+
    '<button class="parent-certificate-grid-preview" type="button" data-certificate-path="'+esc(path)+'" data-certificate-title="'+esc(title)+'" onclick="openParentCertificate(this.dataset.certificatePath,this.dataset.certificateTitle)" aria-label="View '+esc(title)+'">'+
      '<span class="parent-certificate-grid-thumb-wrap"><img class="parent-certificate-grid-thumb" data-certificate-thumb="'+esc(a.certificate_thumbnail_path||'')+'" alt="Certificate preview"></span>'+
    '</button>'+
    '<div class="parent-certificate-grid-info">'+
      '<strong>'+esc(title)+'</strong>'+
      '<small>'+esc(formatDateClient(a.achievement_date))+'</small>'+
      '<div class="parent-certificate-grid-actions">'+
        '<button class="secondary small" type="button" data-certificate-path="'+esc(path)+'" data-certificate-title="'+esc(title)+'" onclick="openParentCertificate(this.dataset.certificatePath,this.dataset.certificateTitle)">View</button>'+
        '<button class="secondary small" type="button" data-certificate-path="'+esc(path)+'" data-certificate-title="'+esc(title)+'" onclick="downloadParentCertificate(this.dataset.certificatePath,this.dataset.certificateTitle)">Download</button>'+
      '</div>'+
    '</div>'+
  '</article>';
}

function renderParentAchievementRows(achievements){
  return achievements.map(a=>{
    const isCertificate=String(a.source_type||'')==='tournament'&&String(a.certificate_path||a.file_path||'').length>0;
    if(isCertificate)return parentCertificateCard(a);
    const fileButton=a.file_path?'<button class="secondary" type="button" onclick=\'downloadAchievement('+JSON.stringify(a.file_path)+','+JSON.stringify(a.file_name||'Achievement')+')\'>Download</button>':'';
    return '<div class="parent-achievement-row"><div class="parent-achievement-icon">'+(a.file_path?'↗':'★')+'</div><div class="parent-achievement-copy"><strong>'+esc(a.title)+'</strong><small>'+esc(a.category||'Achievement')+' · '+esc(formatDateClient(a.achievement_date))+'</small>'+(a.description?'<p>'+esc(a.description)+'</p>':'')+'</div>'+fileButton+'</div>';
  }).join('')||'<div class="achievement-parent-empty">No achievement records have been added yet.</div>';
}

function renderParentCertificateDashboardSection(certificates){
  if(!certificates.length){
    return '<section class="parent-card parent-certificates-dashboard"><div class="section-head"><div><div class="eyebrow">CERTIFICATES</div><h3>Certificates</h3></div><span class="badge blue">0 certificates</span></div><div class="parent-certificates-empty"><div class="parent-certificates-empty-icon">C</div><strong>No certificates yet</strong><span>Certificates earned through tournaments will appear here.</span></div></section>';
  }
  const latest=certificates[0];
  const path=latest.certificate_path||latest.file_path||'';
  const title=latest.certificate_caption||latest.title||'Certificate';
  return '<section class="parent-card parent-certificates-dashboard">'+
    '<div class="section-head"><div><div class="eyebrow">CERTIFICATES</div><h3>Latest Certificate</h3><p class="parent-certificates-section-subtitle">Your most recently issued tournament certificate.</p></div><span class="badge blue">'+certificates.length+' certificate'+(certificates.length===1?'':'s')+'</span></div>'+
    '<div class="parent-latest-certificate">'+
      '<button class="parent-latest-certificate-preview" type="button" data-certificate-path="'+esc(path)+'" data-certificate-title="'+esc(title)+'" onclick="openParentCertificate(this.dataset.certificatePath,this.dataset.certificateTitle)" aria-label="View latest certificate"><span class="parent-latest-certificate-thumb-wrap"><img class="parent-latest-certificate-thumb" data-certificate-thumb="'+esc(latest.certificate_thumbnail_path||'')+'" alt="Latest certificate preview"></span></button>'+
      '<div class="parent-latest-certificate-info"><span class="eyebrow">MOST RECENT</span><h4>'+esc(title)+'</h4><p>'+esc(formatDateClient(latest.achievement_date))+' · '+esc(latest.certificate_number||'Certificate')+'</p><div class="parent-latest-certificate-actions"><button class="secondary small" type="button" data-certificate-path="'+esc(path)+'" data-certificate-title="'+esc(title)+'" onclick="openParentCertificate(this.dataset.certificatePath,this.dataset.certificateTitle)">View Certificate</button><button class="primary small" type="button" onclick="openParentCertificates()">View All Certificates</button></div></div>'+
    '</div>'+
  '</section>';
}

function renderParentCertificatesPage(studentId){
  const s=PARENT_CONTEXT.students.find(function(x){return String(x.student_id)===String(studentId);});
  const certificates=parentCertificateRecords(studentId);
  const groups={};
  certificates.forEach(function(a){
    const key=parentCertificateMonthLabel(a.achievement_date);
    if(!groups[key])groups[key]=[];
    groups[key].push(a);
  });
  const months=Object.keys(groups).sort(function(a,b){
    const da=new Date(groups[a][0].achievement_date||0).getTime();
    const db=new Date(groups[b][0].achievement_date||0).getTime();
    return db-da;
  });
  const monthSections=months.map(function(month){
    const cards=groups[month].map(parentCertificateCard).join('');
    return '<section class="parent-certificate-month"><div class="parent-certificate-month-head"><div><div class="eyebrow">CERTIFICATES</div><h2>'+esc(month)+'</h2></div><span>'+groups[month].length+' certificate'+(groups[month].length===1?'':'s')+'</span></div><div class="parent-certificate-grid">'+cards+'</div></section>';
  }).join('');
  const name=s?.student_name||'Student';
  return '<div class="parent-certificates-page">'+
    '<div class="parent-certificates-page-head"><div><button class="parent-certificates-back" type="button" onclick="closeParentCertificates()">← Back to Parent Portal</button><div class="eyebrow">CERTIFICATE LIBRARY</div><h2>'+esc(name)+' · Certificates</h2><p>All tournament certificates are stored here, with the newest certificates shown first.</p></div><span class="badge blue">'+certificates.length+' total</span></div>'+
    (certificates.length?monthSections:'<div class="parent-certificates-empty page-empty"><div class="parent-certificates-empty-icon">C</div><strong>No certificates yet</strong><span>Certificates earned through tournaments will appear here.</span></div>')+
  '</div>';
}

function openParentCertificates(){
  const dashboard=document.getElementById('parentDashboard');
  const selector=document.getElementById('parentChildren');
  if(!dashboard)return;
  const sid=String(PARENT_CONTEXT.selectedStudentId||'');
  if(selector)selector.classList.add('hidden');
  dashboard.classList.add('parent-certificates-mode');
  dashboard.innerHTML=renderParentCertificatesPage(sid);
  hydrateParentCertificateCards();
  window.scrollTo({top:0,behavior:'smooth'});
}

function closeParentCertificates(){
  const selector=document.getElementById('parentChildren');
  const dashboard=document.getElementById('parentDashboard');
  if(selector)selector.classList.remove('hidden');
  if(dashboard)dashboard.classList.remove('parent-certificates-mode');
  renderParentPortal();
  window.scrollTo({top:0,behavior:'smooth'});
}


async function hydrateParentCertificateCards(){
  const nodes=[...document.querySelectorAll('[data-certificate-thumb]')];
  for(const img of nodes){
    const path=img.getAttribute('data-certificate-thumb');
    if(!path){img.closest('.parent-certificate-thumb-wrap')?.classList.add('empty');continue;}
    try{
      const result=await supabaseClient.storage.from('student-achievements').createSignedUrl(path,600);
      if(result.error||!result.data?.signedUrl)throw result.error||new Error('Preview unavailable');
      img.src=result.data.signedUrl;
    }catch(error){
      img.removeAttribute('src');
      img.closest('.parent-certificate-thumb-wrap')?.classList.add('empty');
    }
  }
}

async function getParentCertificateUrl(path){
  const result=await supabaseClient.storage.from('student-achievements').createSignedUrl(path,600);
  if(result.error)throw result.error;
  if(!result.data?.signedUrl)throw new Error('Certificate is unavailable.');
  return result.data.signedUrl;
}
async function openParentCertificate(path,title){
  if(!path)return;
  try{
    const url=await getParentCertificateUrl(path);
    window.open(url,'_blank','noopener');
  }catch(error){
    appNotify(error.message||'Certificate is unavailable.','error','Certificate Unavailable');
  }
}
async function downloadParentCertificate(path,title){
  if(!path)return;
  try{
    const url=await getParentCertificateUrl(path);
    const response=await fetch(url);
    if(!response.ok)throw new Error('Certificate download failed.');
    const blob=await response.blob();
    const objectUrl=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=objectUrl;
    a.download=(String(title||'Certificate').replace(/[^a-zA-Z0-9._-]+/g,'_')||'Certificate')+'.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);
  }catch(error){
    appNotify(error.message||'Certificate download failed.','error','Certificate Download Failed');
  }
}

function renderTeacherAchievementPanel(achievements,studentId){
  const rows=achievements.map(a=>{
    const fileButton=a.file_path?'<button class="secondary" type="button" onclick=\'downloadAchievement('+JSON.stringify(a.file_path)+','+JSON.stringify(a.file_name||'Achievement')+')\'>Download</button>':'';
    const description=a.description?'<p>'+esc(a.description)+'</p>':'';
    const fileName=a.file_name?'<small class="achievement-file-name">'+esc(a.file_name)+'</small>':'';
    return '<div class="achievement-record"><div class="achievement-record-main"><div class="achievement-record-icon">'+(a.file_path?'↗':'★')+'</div><div><div class="achievement-record-title">'+esc(a.title)+'</div><div class="achievement-record-meta">'+esc(a.category||'Achievement')+' · '+esc(formatDateClient(a.achievement_date))+'</div>'+description+fileName+'</div></div><div class="achievement-record-actions">'+fileButton+'<button class="secondary danger-button" type="button" onclick="deleteAchievementRecord(\''+esc(a.achievement_id)+'\',\''+esc(studentId)+'\')">Delete</button></div></div>';
  }).join('')||'<div class="achievement-record-empty">No achievement records have been added for this student yet.</div>';
  return '<div class="profile-section-title"><div><div class="eyebrow">ACHIEVEMENTS</div><h3>Achievements &amp; Records</h3></div><span class="profile-section-note">'+achievements.length+' record'+(achievements.length===1?'':'s')+'</span></div><div class="profile-achievement-manager panel"><div class="achievement-manager-form"><div class="achievement-manager-heading"><div><strong>Add achievement record</strong><small>Store tournament records, certificates, awards or other student achievements.</small></div></div><div class="achievement-form-grid"><div><label>Title</label><input id="achievementTitle" type="text" placeholder="e.g. October Friendly Tournament"></div><div><label>Category</label><select id="achievementCategory"><option>Friendly Tournament</option><option>Certificate</option><option>Award</option><option>Competition</option><option>Achievement</option><option>Other</option></select></div><div><label>Date</label><input id="achievementDate" type="date" value="'+isoDate(new Date())+'"></div><div class="full"><label>Description</label><textarea id="achievementDescription" rows="2" placeholder="Optional notes about this achievement"></textarea></div><div class="full"><label>Attachment <span class="subtle">Optional · PDF, JPG, PNG, WEBP or DOCX · Max 10 MB</span></label><input id="achievementFile" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,application/pdf,image/jpeg,image/png,image/webp,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></div></div><div class="achievement-form-actions"><button class="primary" type="button" onclick="saveAchievementRecord(\''+esc(studentId)+'\')">Save Achievement</button></div></div><div class="achievement-record-list">'+rows+'</div></div>';
}
function parentTournamentFormatLabel(value){return ({single_elimination:'Single Elimination',double_elimination:'Double Elimination',round_robin:'Round Robin',swiss:'Swiss',free_for_all:'Free For All',leaderboard:'Leaderboard'}[value]||String(value||'').replace(/_/g,' '));}
function parentLocalDateKey(value){
  if(!value)return '';
  const d=new Date(value);
  if(Number.isNaN(d.getTime()))return String(value).slice(0,10);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function parentTournamentVisible(t){
  if(!t)return false;
  if(t.status==='active')return true;
  if(!['completed','archived'].includes(t.status)||!t.completed_at)return false;
  return parentLocalDateKey(t.completed_at)===parentLocalDateKey(new Date());
}
function parentTournamentForStudent(t,sid){
  return (t.players||[]).some(p=>String(p.student_id)===String(sid));
}
function parentTournamentStandings(t){
  const map={};
  (t.players||[]).forEach(p=>{
    map[p.player_id]={player_id:p.player_id,student_id:p.student_id,display_name:p.display_name,seed:Number(p.seed)||999,wins:0,losses:0,ties:0,points:0,score_for:0,score_against:0,score_diff:0,final_rank:p.final_rank};
  });
  (t.matches||[]).filter(m=>m.status==='completed').forEach(m=>{
    const a=map[m.player1_id],b=map[m.player2_id],sa=Number(m.player1_score),sb=Number(m.player2_score);
    if(a&&Number.isFinite(sa))a.score_for+=sa;
    if(a&&Number.isFinite(sb))a.score_against+=sb;
    if(b&&Number.isFinite(sb))b.score_for+=sb;
    if(b&&Number.isFinite(sa))b.score_against+=sa;
    if(!m.winner_player_id){if(a)a.ties++;if(b)b.ties++;return;}
    const w=map[m.winner_player_id],l=w&&String(w.player_id)===String(m.player1_id)?b:a;
    if(w){w.wins++;w.points+=1;}
    if(l)l.losses++;
  });
  const rows=Object.values(map);
  rows.forEach(p=>{p.score_diff=p.score_for-p.score_against;});
  rows.sort((a,b)=>
    (t.status==='completed'||t.status==='archived'
      ?(Number(a.final_rank)||999)-(Number(b.final_rank)||999)
      :b.points-a.points||b.wins-a.wins||b.score_diff-a.score_diff||a.seed-b.seed||a.display_name.localeCompare(b.display_name)
    )
  );
  return rows;
}

function parentTournamentOpponentName(t,m,sid){
  const player=(t.players||[]).find(p=>String(p.student_id)===String(sid));
  if(!player)return '';
  const opponentId=String(m.player1_id)===String(player.player_id)?m.player2_id:m.player1_id;
  const opponent=(t.players||[]).find(p=>String(p.player_id)===String(opponentId));
  return opponent?.display_name||'BYE';
}
function renderParentTournamentPanel(sid){
  const visible=(PARENT_CONTEXT.tournaments||[]).filter(t=>parentTournamentVisible(t)&&parentTournamentForStudent(t,sid));
  if(!visible.length)return '';
  return visible.map(t=>{
    const active=t.status==='active';
    const rows=parentTournamentStandings(t);
    const player=(t.players||[]).find(p=>String(p.student_id)===String(sid));
    const currentRound=Number(t.current_round||1);
    const currentMatches=(t.matches||[]).filter(m=>Number(m.round_number)===currentRound);
    const studentMatch=currentMatches.find(m=>String(m.player1_id)===String(player?.player_id)||String(m.player2_id)===String(player?.player_id));
    const completed=(t.matches||[]).filter(m=>m.status==='completed').length;
    const awards=(t.awards||[]).filter(a=>a.student_id);
    const podium=rows.slice(0,3).map((p,i)=>'<div class="parent-tournament-podium-place '+(i===0?'first':i===1?'second':'third')+'"><span>'+['1st','2nd','3rd'][i]+'</span><strong>'+esc(p.display_name)+'</strong><small>'+esc(String(p.points))+' pts</small></div>').join('');
    const standings=rows.map((p,i)=>'<tr class="'+(String(p.student_id)===String(sid)?'self':'')+'"><td><strong>'+esc(String(i+1))+'</strong></td><td><strong>'+esc(p.display_name)+'</strong></td><td>'+p.wins+'</td><td>'+p.losses+'</td><td>'+p.ties+'</td><td><strong>'+p.points+'</strong></td><td>'+(p.score_diff>=0?'+':'')+p.score_diff+'</td></tr>').join('');
    const pairings=currentMatches.map(m=>{
      const mine=String(m.player1_id)===String(player?.player_id)||String(m.player2_id)===String(player?.player_id);
      return '<div class="parent-tournament-match '+(mine?'mine':'')+'"><div><span>Match '+esc(m.match_number)+'</span><strong>'+esc((t.players||[]).find(p=>String(p.player_id)===String(m.player1_id))?.display_name||'BYE')+'</strong><small>vs</small><strong>'+esc((t.players||[]).find(p=>String(p.player_id)===String(m.player2_id))?.display_name||'BYE')+'</strong></div><div class="parent-tournament-score">'+(m.status==='completed'?esc(String(m.player1_score??0))+' : '+esc(String(m.player2_score??0)):'LIVE')+'</div></div>';
    }).join('')||'<div class="empty">No live pairings are available right now.</div>';
    const rounds=(t.rounds||[]).map(r=>'<div class="parent-tournament-round"><span>Round '+esc(r.round_number)+'</span><strong>'+esc(r.status==='completed'?'Completed':'Live')+'</strong><small>'+((t.matches||[]).filter(m=>Number(m.round_number)===Number(r.round_number)&&m.status==='completed').length)+' results</small></div>').join('');
    if(active){
      return '<section class="parent-tournament-live parent-card"><div class="parent-tournament-header"><div><div class="parent-tournament-kicker"><span class="live-dot"></span> LIVE NOW</div><h2>'+esc(t.name)+'</h2><p>'+esc(parentTournamentFormatLabel(t.format))+' · '+esc(t.settings?.category||'Open')+' · Round '+esc(currentRound)+' of '+esc(t.rounds_total||t.rounds?.length||'?')+'</p></div><div class="parent-tournament-live-mark"><span>LIVE</span><small>Read only</small></div></div><div class="parent-tournament-live-grid"><div><div class="parent-tournament-section-head"><h3>Live Pairings</h3><span>'+completed+'/'+(t.matches||[]).length+' results</span></div><div class="parent-tournament-matches">'+pairings+'</div></div><div><div class="parent-tournament-section-head"><h3>Live Standings</h3><span>'+rows.length+' players</span></div><div class="scroll"><table class="parent-tournament-table"><thead><tr><th>#</th><th>Player</th><th>W</th><th>L</th><th>T</th><th>Pts</th><th>Diff</th></tr></thead><tbody>'+standings+'</tbody></table></div></div></div><div class="parent-tournament-rounds"><div class="parent-tournament-section-head"><h3>Rounds</h3><span>Read only</span></div>'+rounds+'</div></section>';
    }
    const awardCards=awards.map(a=>'<div class="parent-tournament-award"><span>'+esc(a.award_type==='1st Place'?'1st':a.award_type==='2nd Place'?'2nd':a.award_type==='3rd Place'?'3rd':a.award_type.includes('Most Improved')?'MIP':a.award_type.includes('Strategic Player')?'SP':a.award_type.includes('Fighting Spirit')?'FS':a.award_type)+'</span><strong>'+esc(a.student_name||'Award recipient')+'</strong></div>').join('');
    return '<section class="parent-tournament-complete parent-card"><div class="parent-tournament-completion-hero"><div><div class="parent-tournament-kicker">TOURNAMENT COMPLETE</div><h2>'+esc(t.name)+'</h2><p>'+esc(parentTournamentFormatLabel(t.format))+' · '+esc(t.settings?.category||'Open')+' · Completed '+esc(formatDateClient(t.completed_at))+'</p></div><div class="parent-complete-badge">FINAL</div></div><div class="parent-tournament-celebration"><span>FINAL RESULTS</span><h3>Congratulations to all players</h3><p>The official podium, final standings and special awards are preserved for today.</p></div><div class="parent-tournament-podium">'+podium+'</div><div class="parent-tournament-final-grid"><div><div class="parent-tournament-section-head"><h3>Final Standings</h3><span>'+rows.length+' players</span></div><div class="scroll"><table class="parent-tournament-table"><thead><tr><th>#</th><th>Player</th><th>W</th><th>L</th><th>T</th><th>Pts</th><th>Diff</th></tr></thead><tbody>'+standings+'</tbody></table></div></div><div><div class="parent-tournament-section-head"><h3>Special Awards</h3></div><div class="parent-tournament-awards">'+(awardCards||'<div class="empty">Special awards have not been recorded yet.</div>')+'</div></div></div></section>';
  }).join('');
}
function scheduleParentTournamentExpiry(){
  if(parentTournamentExpiryTimer){clearTimeout(parentTournamentExpiryTimer);parentTournamentExpiryTimer=null;}
  if(parentTournamentRefreshTimer){clearTimeout(parentTournamentRefreshTimer);parentTournamentRefreshTimer=null;}
  const now=new Date();
  const next=new Date(now);
  next.setHours(24,0,5,0);
  parentTournamentExpiryTimer=setTimeout(()=>{renderParentPortal();scheduleParentTournamentExpiry();},Math.max(1000,next.getTime()-now.getTime()));
  if(currentUserRole==='parent'&&(PARENT_CONTEXT.tournaments||[]).some(t=>t.status==='active')){
    parentTournamentRefreshTimer=setTimeout(()=>{if(currentUserRole==='parent')loadParentPortal().catch(()=>{});},20000);
  }
}
function parentReviewRequestFor(sid){
  return (PARENT_CONTEXT.reviewRequests||[])
    .filter(r=>String(r.student_id)===String(sid))
    .sort((a,b)=>new Date(b.requested_at)-new Date(a.requested_at))[0]||null;
}

function renderArchivedParentPortal(s){
  const dashboard=document.getElementById('parentDashboard');
  if(!dashboard)return;

  const sid=String(s.student_id);
  const attendance=PARENT_CONTEXT.attendance
    .filter(a=>String(a['Student ID'])===sid)
    .sort((a,b)=>attendanceDateKey(b.Date).localeCompare(attendanceDateKey(a.Date)));
  const payments=PARENT_CONTEXT.payments
    .filter(p=>String(p['Student ID'])===sid)
    .sort((a,b)=>new Date(b['Payment Date'])-new Date(a['Payment Date']));
  const orders=PARENT_CONTEXT.orders
    .filter(o=>String(o['Student ID'])===sid)
    .sort((a,b)=>new Date(b['Order Date'])-new Date(a['Order Date']));

  const request=parentReviewRequestFor(sid);
  const pending=request?.status==='Pending';
  const requestState=pending
    ? '<span class="badge almost">Pending Review</span>'
    : request?.status==='Kept Archived'
      ? '<span class="badge absent">Kept Archived</span>'
      : request?.status==='Approved'
        ? '<span class="badge paid">Approved</span>'
        : '<span class="badge neutral">Not Submitted</span>';

  const requestAction=teacherPreviewMode
    ? '<button class="parent-review-button submitted" type="button" disabled>Preview Only</button>'
    : pending
      ? '<button class="parent-review-button submitted" type="button" disabled>Review Request Submitted</button>'
      : '<button class="parent-review-button" type="button" onclick="submitParentReviewRequest()">Request Review</button>';

  const attendancePreview=attendance.slice(0,5).map(a=>`
    <div class="parent-list-row">
      <div><b>${esc(formatDateClient(a.Date))}</b><small>${esc(a['Actual Class Time']||'')}</small></div>
      ${a.Status==='Present'?'<span class="badge present">Present</span>':a.Status==='Absent'?'<span class="badge absent">Absent</span>':'<span class="badge neutral">Not marked</span>'}
    </div>`).join('')||'<div class="empty">No attendance history recorded.</div>';

  const paymentPreview=payments.slice(0,5).map(p=>`
    <div class="parent-list-row">
      <div><b>Cycle ${esc(p['Cycle Number']||'-')}</b><small>${esc(formatDateClient(p['Payment Date']))} · ${esc(p['Classes Covered']||'')}</small></div>
      <div><strong>RM${esc(p.Amount||0)}</strong><span class="badge paid">${esc(p.Status||'')}</span></div>
    </div>`).join('')||'<div class="empty">No payment history recorded.</div>';

  const orderPreview=orders.slice(0,5).map(o=>`
    <div class="parent-list-row">
      <div><b>${esc(o.Product||'Order')}</b><small>Qty ${esc(o.Quantity||1)} · ${esc(formatDateClient(o['Order Date']))}</small></div>
      <div class="parent-order-status"><span>${esc(o['Order Status']||'')}</span><small>RM${esc(o.Total||0)}</small></div>
    </div>`).join('')||'<div class="empty">No order history recorded.</div>';

  dashboard.innerHTML=`
    <div class="archived-parent-hero">
      <div>
        <div class="eyebrow">ARCHIVED STUDENT</div>
        <h2>${esc(s.student_name)}</h2>
        <p>${esc(sid)} · ${esc(s.school||'School not recorded')}</p>
      </div>
      <span class="archived-parent-badge">ARCHIVED</span>
    </div>

    <div class="archived-parent-notice">
      <div class="archived-parent-notice-icon">!</div>
      <div class="archived-parent-notice-copy">
        <div class="eyebrow">STUDENT STATUS</div>
        <h3>This student has been archived from the system.</h3>
        <p>Current classes, package progress, live updates and new tournament activity are no longer available. Historical attendance, payment and order records remain available for viewing.</p>
      </div>
    </div>

    <div class="archived-review-card">
      <div>
        <div class="eyebrow">REVIEW REQUEST</div>
        <h3>Request administrator review</h3>
        <p>${pending?'Your request has been submitted. Please wait for the administrator to review it.':'If you believe this student should be reactivated, submit a review request to the administrator.'}</p>
      </div>
      <div class="archived-review-action">
        ${requestState}
        ${requestAction}
      </div>
    </div>

    <div class="parent-metrics archived-history-metrics">
      <div class="parent-metric"><span>PAST ATTENDANCE</span><strong>${attendance.length}</strong><small>Historical records</small></div>
      <div class="parent-metric"><span>PAST PAYMENTS</span><strong>${payments.length}</strong><small>Historical payments</small></div>
      <div class="parent-metric"><span>PAST ORDERS</span><strong>${orders.length}</strong><small>Historical orders</small></div>
    </div>

    <div class="parent-two-col archived-history-grid">
      <button class="parent-card parent-click-card" onclick="openParentPanel('attendance')">
        <div class="section-head"><div><div class="eyebrow">HISTORY</div><h3>Attendance History</h3></div><span class="badge blue">${attendance.length}</span></div>
        <div class="parent-list">${attendancePreview}</div><div class="card-arrow">›</div>
      </button>
      <button class="parent-card parent-click-card" onclick="openParentPanel('payments')">
        <div class="section-head"><div><div class="eyebrow">HISTORY</div><h3>Payment History</h3></div><span class="badge blue">${payments.length}</span></div>
        <div class="parent-list">${paymentPreview}</div><div class="card-arrow">›</div>
      </button>
    </div>

    <button class="parent-card parent-click-card archived-orders-card" onclick="openParentPanel('orders')">
      <div class="section-head"><div><div class="eyebrow">HISTORY</div><h3>Order History</h3></div><span class="badge blue">${orders.length}</span></div>
      <div class="parent-list">${orderPreview}</div><div class="card-arrow">›</div>
    </button>

    <div class="archived-readonly-note"><span>READ ONLY</span> Historical records are preserved and cannot be changed from the Parent Portal.</div>
  `;
}

async function submitParentReviewRequest(){
  const s=PARENT_CONTEXT.students.find(x=>String(x.student_id)===String(PARENT_CONTEXT.selectedStudentId));
  if(!s||s.active!==false)return;

  const existing=parentReviewRequestFor(s.student_id);
  if(existing?.status==='Pending'){
    renderParentPortal();
    return;
  }

  try{
    const {data:user,error:userError}=await supabaseClient.auth.getUser();
    if(userError)throw dbError(userError);
    if(!user?.user?.id)throw new Error('Your session has expired. Please sign in again.');

    const {data,error}=await supabaseClient
      .from('student_review_requests')
      .insert({
        student_id:String(s.student_id),
        parent_user_id:user.user.id,
        status:'Pending'
      })
      .select()
      .single();

    if(error)throw dbError(error);
    PARENT_CONTEXT.reviewRequests=[data,...(PARENT_CONTEXT.reviewRequests||[])];
    renderParentPortal();
    appNotify('Review request submitted. Please wait for the administrator to review it.');
  }catch(e){
    if(String(e?.message||'').toLowerCase().includes('duplicate')||String(e?.message||'').includes('23505')){
      await loadParentPortal();
      return;
    }
    appNotify(e.message||'Unable to submit the review request.');
  }
}

function renderParentPortal(){
  document.querySelector('.app')?.classList.add('hidden');document.getElementById('parentPortal')?.classList.remove('hidden');
  const account=PARENT_CONTEXT.account||{};const welcome=document.getElementById('parentWelcome');if(welcome)welcome.textContent=`Welcome, ${account.parent_name||'Parent'}.`;
  const selector=document.getElementById('parentChildren'),dashboard=document.getElementById('parentDashboard');if(!selector||!dashboard)return;
  if(!PARENT_CONTEXT.students.length){selector.innerHTML='';dashboard.innerHTML='<div class="parent-card"><div class="empty">No student is linked to this parent account yet. Please contact the teacher.</div></div>';return;}
  if(!PARENT_CONTEXT.students.some(s=>String(s.student_id)===String(PARENT_CONTEXT.selectedStudentId)))PARENT_CONTEXT.selectedStudentId=PARENT_CONTEXT.students[0].student_id;
  // A single linked student already has a prominent identity in the hero.
  // Keep the child chooser only when there is an actual choice to make.
  selector.innerHTML=PARENT_CONTEXT.students.length>1?`<div class="parent-card"><div class="eyebrow">MY CHILDREN</div><h2>Choose a student</h2><div class="parent-child-tabs">${PARENT_CONTEXT.students.map(s=>{const active=String(s.student_id)===String(PARENT_CONTEXT.selectedStudentId);return `<button aria-pressed="${active}" class="parent-child-tab ${active?'active':''}" onclick="selectParentChild('${esc(s.student_id)}')"><span>${esc(s.student_name)}</span><small>${esc(s.student_id)} · ${esc(s.active===false?'Archived':window.academyChildStatus?.(s)||parentPaymentState(s.student_id).status)}</small></button>`}).join('')}</div></div>`:'';
  const s=PARENT_CONTEXT.students.find(x=>String(x.student_id)===String(PARENT_CONTEXT.selectedStudentId));if(!s){dashboard.innerHTML='';return;}
  const sid=String(s.student_id);
  if(s.active===false){
    renderArchivedParentPortal(s);
    return;
  }
  const achievements=(PARENT_CONTEXT.achievements||[]).filter(a=>String(a.student_id)===sid).sort((a,b)=>new Date(b.achievement_date)-new Date(a.achievement_date));const attendance=PARENT_CONTEXT.attendance.filter(a=>String(a['Student ID'])===sid).sort((a,b)=>attendanceDateKey(b.Date).localeCompare(attendanceDateKey(a.Date)));const payments=PARENT_CONTEXT.payments.filter(p=>String(p['Student ID'])===sid).sort((a,b)=>new Date(b['Payment Date'])-new Date(a['Payment Date']));const orders=PARENT_CONTEXT.orders.filter(o=>String(o['Student ID'])===sid&&!['yes','true'].includes(String(o.Archived||'').toLowerCase())).sort((a,b)=>new Date(b['Order Date'])-new Date(a['Order Date']));const state=parentPaymentState(sid);const present=attendance.filter(a=>a.Status==='Present').length;const absent=attendance.filter(a=>a.Status==='Absent').length;const attendanceRate=attendance.length?Math.round(present/attendance.length*100):0;const progressWidth=Math.min(100,Math.round(state.progress/4*100));
  const packageClasses=state.classes.slice(0,4).map((a,i)=>`<div class="parent-package-row"><span class="package-number">${i+1}</span><div><b>${esc(formatDateClient(a.Date))}</b><small>${esc(a['Actual Class Time']||'')}</small></div><span class="badge present">Present</span></div>`).join('')||'<div class="empty">No Present classes in the current package yet.</div>';
  const tournamentPanel=renderParentTournamentPanel(sid);
  const certificates=parentCertificateRecords(sid);
  dashboard.innerHTML=`<div id="parentActionRequired"></div>${tournamentPanel}<div class="parent-hero"><div><div class="eyebrow">MY CHILD</div><h2>${esc(s.student_name)}</h2><p>${esc(sid)} · ${esc(s.normal_class_time||'Class time not recorded')}</p></div><span class="badge blue">${esc(s.school||'School not recorded')}</span></div><div class="parent-metrics"><div class="parent-metric"><span>CLASSES USED</span><strong>${state.progress} / 4</strong><small>${esc(state.status)}</small></div><div class="parent-metric"><span>ATTENDANCE</span><strong>${attendanceRate}%</strong><small>${present} Present · ${absent} Absent</small></div><div class="parent-metric"><span>CURRENT CYCLE</span><strong>${esc(state.currentCycle)}</strong><small>4-class package</small></div><div class="parent-metric"><span>LAST PAYMENT</span><strong>${state.lastPayment?esc(formatDateClient(state.lastPayment['Payment Date'])):'-'}</strong><small>${state.lastPayment?'Payment recorded':'No payment recorded'}</small></div></div>
  <nav class="parent-quick-access" aria-label="Student information shortcuts">
    <button type="button" onclick="openParentPanel('package')"><span class="parent-quick-access-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M10 4v16M14 9h3m-3 4h3"/></svg></span><span>Package</span><span class="parent-quick-access-arrow" aria-hidden="true">↗</span></button>
    <button type="button" onclick="openParentPanel('attendance')"><span class="parent-quick-access-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m6 5 2 2 4-4"/></svg></span><span>Attendance</span><span class="parent-quick-access-arrow" aria-hidden="true">↗</span></button>
    <button type="button" onclick="openParentPanel('payments')"><span class="parent-quick-access-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="15" rx="3"/><path d="M2 10h20m-15 6h4"/></svg></span><span>Payments</span><span class="parent-quick-access-arrow" aria-hidden="true">↗</span></button>
    <button type="button" onclick="openParentPanel('orders')"><span class="parent-quick-access-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l2 14H4L6 7Zm3 0V5a3 3 0 0 1 6 0v2"/></svg></span><span>Orders</span><span class="parent-quick-access-arrow" aria-hidden="true">↗</span></button>
  </nav>
  <button class="parent-card parent-click-card parent-home-package" onclick="openParentPanel('package')"><div class="section-head"><div><div class="eyebrow">CURRENT PACKAGE</div><h3>4-class package</h3></div>${parentStatusBadge(state)}</div><div class="parent-progress"><div style="width:${progressWidth}%"></div></div><div class="progress-labels"><span>${state.progress} of 4 classes used</span><span>${Math.max(0,4-state.progress)} remaining</span></div><div class="parent-package-list">${packageClasses}</div></button><div class="parent-two-col parent-home-activity"><button class="parent-card parent-click-card" onclick="openParentPanel('attendance')"><div class="section-head"><div><div class="eyebrow">ATTENDANCE</div><h3>Attendance History</h3></div><span class="badge blue">${attendance.length} record${attendance.length===1?'':'s'}</span></div><div class="parent-list">${attendance.slice(0,3).map(a=>`<div class="parent-list-row"><div><b>${esc(formatDateClient(a.Date))}</b><small>${esc(a['Actual Class Time']||'')}</small></div>${a.Status==='Present'?'<span class="badge present">Present</span>':a.Status==='Absent'?'<span class="badge absent">Absent</span>':'<span class="badge neutral">Not marked</span>'}</div>`).join('')||'<div class="empty">No attendance records yet.</div>'}</div><div class="card-arrow">›</div></button><button class="parent-card parent-click-card" onclick="openParentPanel('payments')"><div class="section-head"><div><div class="eyebrow">PAYMENTS</div><h3>Payment History</h3></div><span class="badge blue">${payments.length} record${payments.length===1?'':'s'}</span></div><div class="parent-list">${payments.slice(0,3).map(p=>`<div class="parent-list-row"><div><b>Cycle ${esc(p['Cycle Number'])}</b><small>${esc(formatDateClient(p['Payment Date']))} · ${esc(p['Classes Covered']||'')}</small></div><div><strong>RM${esc(p.Amount||0)}</strong><span class="badge paid">${esc(p.Status||'')}</span></div></div>`).join('')||'<div class="empty">No payment records yet.</div>'}</div><div class="card-arrow">›</div></button></div><button class="parent-card parent-click-card parent-home-orders" onclick="openParentPanel('orders')"><div class="section-head"><div><div class="eyebrow">ORDERS</div><h3>My Orders</h3></div><span class="badge blue">${orders.length} order${orders.length===1?'':'s'}</span></div><div class="parent-list">${orders.slice(0,4).map(o=>`<div class="parent-list-row"><div><b>${esc(o.Product||'Order')}</b><small>${o.Product==='T Shirt'?`Size ${esc(o.Size||'-')} · `:''}Qty ${esc(o.Quantity||1)} · ${esc(formatDateClient(o['Order Date']))}</small></div><div class="parent-order-status"><span>${esc(o['Order Status']||'')}</span><small>${esc(orderPaymentDisplay(o).label)} · ${esc(o['Collection Status']||'')}</small></div></div>`).join('')||'<div class="empty">No orders recorded.</div>'}<div class="card-arrow">›</div></div></button>${renderParentCertificateDashboardSection(certificates)}`;
  renderActionRequired(state);
  hydrateParentCertificateCards();
  scheduleParentTournamentExpiry();
}

async function openTeacherParentPreview(studentId){
  const sid=String(studentId||'').trim();
  const teacherStudent=DATA.students.find(
    s=>String(s['Student ID'])===sid
  );

  if(!teacherStudent){
    appNotify('Student not found.');
    return;
  }

  try{
    teacherPreviewPreviousPage=
      document.querySelector('.page.active')?.id||'students';

    let account=null;
    let childIds=[sid];

    const {
      data:link,
      error:linkError
    }=await supabaseClient
      .from('parent_students')
      .select('parent_user_id')
      .eq('student_id',sid)
      .maybeSingle();

    if(linkError)throw dbError(linkError);

    if(link?.parent_user_id){
      const {
        data:parentAccount,
        error:parentError
      }=await supabaseClient
        .from('parent_accounts')
        .select('user_id,parent_name,email,whatsapp,active')
        .eq('user_id',link.parent_user_id)
        .maybeSingle();

      if(parentError)throw dbError(parentError);

      account=parentAccount||null;

      const {
        data:links,
        error:childrenError
      }=await supabaseClient
        .from('parent_students')
        .select('student_id')
        .eq('parent_user_id',link.parent_user_id);

      if(childrenError)throw dbError(childrenError);

      childIds=(links||[])
        .map(x=>String(x.student_id))
        .filter(Boolean);
    }

    const students=DATA.students
      .filter(s=>childIds.includes(String(s['Student ID'])))
      .map(s=>({
        student_id:s['Student ID'],
        student_name:s['Student Name'],
        school:s.School||'',
        age:s.Age||'',
        scrabble_experience:s['Scrabble Experience']||'',
        parent_guardian:s['Parent / Guardian']||'',
        whatsapp:s.WhatsApp||'',
        normal_class_time:s['Normal Class Time']||'',
        email:s.Email||'',
        registration_date:s['Registration Date']||'',
        active:String(s.Active||'Yes').toLowerCase()!=='no'
      }));

    if(!students.length){
      students.push({
        student_id:teacherStudent['Student ID'],
        student_name:teacherStudent['Student Name'],
        school:teacherStudent.School||'',
        age:teacherStudent.Age||'',
        scrabble_experience:teacherStudent['Scrabble Experience']||'',
        parent_guardian:teacherStudent['Parent / Guardian']||'',
        whatsapp:teacherStudent.WhatsApp||'',
        normal_class_time:teacherStudent['Normal Class Time']||'',
        email:teacherStudent.Email||'',
        registration_date:teacherStudent['Registration Date']||'',
        active:String(teacherStudent.Active||'Yes').toLowerCase()!=='no'
      });
    }

    PARENT_CONTEXT={
      account:account||{
        parent_name:teacherStudent['Parent / Guardian']||'Parent',
        email:teacherStudent.Email||'',
        active:true
      },
      students,
      attendance:DATA.attendance.filter(
        a=>childIds.includes(String(a['Student ID']))
      ),
      payments:DATA.payments.filter(
        p=>childIds.includes(String(p['Student ID']))
      ),
      orders:DATA.orders.filter(
        o=>childIds.includes(String(o['Student ID'])) &&
        !['yes','true'].includes(String(o.Archived||'').toLowerCase())
      ),
      achievements:[],
      selectedStudentId:sid
    };

    teacherPreviewMode=true;

    document
      .querySelectorAll('.page')
      .forEach(x=>x.classList.remove('active'));

    renderParentPortal();

    loadAchievementsSafely(childIds).then(records=>{
      if(!teacherPreviewMode)return;
      PARENT_CONTEXT.achievements=records;
      renderParentPortal();
      const banner=document.getElementById('teacherPreviewBanner');
      if(banner)banner.classList.remove('hidden');
    }).catch(()=>{});

    const banner=document.getElementById('teacherPreviewBanner');
    if(banner)banner.classList.remove('hidden');

    const previewText=document.getElementById('teacherPreviewText');
    if(previewText){
      previewText.textContent=
        `Viewing ${teacherStudent['Student Name']} and the children linked to this parent account.`;
    }

    const exit=document.getElementById('parentPortalExitButton');
    if(exit)exit.textContent='Back to Teacher Portal';

  }catch(error){
    appNotify(error?.message||'Unable to open Teacher Preview.');
  }
}

function closeTeacherParentPreview(){
  if(!teacherPreviewMode)return;
  teacherPreviewMode=false;
  closeParentPanel();
  document.getElementById('teacherPreviewBanner')?.classList.add('hidden');
  const exit=document.getElementById('parentPortalExitButton');
  if(exit)exit.textContent='Sign Out';
  hideParentPortal();
  page(teacherPreviewPreviousPage||'students');
}

function hideParentPortal(){document.getElementById('parentPortal')?.classList.add('hidden');document.querySelector('.app')?.classList.toggle('hidden',currentUserRole!=='teacher');}
async function run(fn,...args){
  if(!authReady)throw new Error('Please sign in first.');
  switch(fn){
    case 'getData': return loadRemoteData();
    case 'saveAttendance': {const r=args[0];const sid=String(r.studentId||'').trim();const date=String(r.date||'').slice(0,10);const status=String(r.status||'').trim();if(!sid||!date)throw new Error('Student and attendance date are required.');if(!['Present','Absent'].includes(status))throw new Error('Status must be Present or Absent.');const student=DATA.students.find(s=>String(s['Student ID'])===sid);if(!student)throw new Error('Student not found.');if(String(student.Active||'Yes').toLowerCase()==='no')throw new Error('Archived students cannot receive new attendance records.');const actual=status==='Present'?String(r.classTime||'').trim():'';if(status==='Present'&&!DATA.config.classTimes.includes(actual))throw new Error('Invalid class time.');const payload={student_id:sid,attendance_date:date,actual_class_time:actual,status,notes:String(r.notes||'')};if(r.attendanceId){const {error}=await supabaseClient.from('attendance').update(payload).eq('attendance_id',String(r.attendanceId));if(error)throw dbError(error)}else{payload.attendance_id=nextLocalId('ATT',DATA.attendance,'Attendance ID');const {error}=await supabaseClient.from('attendance').upsert(payload,{onConflict:'student_id,attendance_date'});if(error)throw dbError(error)}return {ok:true,action:'saved'};}
    case 'resetAttendance': {const {error}=await supabaseClient.from('attendance').delete().eq('student_id',String(args[0])).eq('attendance_date',String(args[1]).slice(0,10));if(error)throw dbError(error);return loadRemoteData();}
    case 'cancelClass': {
      const r=args[0]||{};
      const date=String(r.date||'').slice(0,10);
      const classTime=String(r.classTime||'').trim();
      if(!date||!['10:30 AM','2:00 PM'].includes(classTime))throw new Error('Valid class date and class time are required.');

      // Never cancel a session after attendance has been recorded for it.
      // A Present or Absent record both mean the session has already been processed.
      const {data:attendanceRows,error:attendanceError}=await supabaseClient
        .from('attendance')
        .select('attendance_id,student_id,actual_class_time,status')
        .eq('attendance_date',date);
      if(attendanceError)throw dbError(attendanceError);

      const attendanceIds=[...(attendanceRows||[])].map(x=>x.student_id).filter(Boolean);
      let studentsById={};
      if(attendanceIds.length){
        const {data:studentRows,error:studentError}=await supabaseClient
          .from('students')
          .select('student_id,student_name,normal_class_time')
          .in('student_id',attendanceIds);
        if(studentError)throw dbError(studentError);
        studentsById=Object.fromEntries((studentRows||[]).map(x=>[String(x.student_id),x]));
      }

      const blockingRecord=(attendanceRows||[]).find(row=>{
        const student=studentsById[String(row.student_id)];
        const recordedTime=String(row.actual_class_time||'').trim();
        const normalTime=String(student?.normal_class_time||'').trim();
        return recordedTime===classTime || (!recordedTime&&normalTime===classTime);
      });

      if(blockingRecord){
        const student=studentsById[String(blockingRecord.student_id)];
        throw new Error('This class cannot be cancelled because attendance has already been recorded for '+String(student?.student_name||'a student')+'. Reset the attendance record first, then try again.');
      }

      const payload={cancellation_date:date,class_time:classTime,cancelled_by:(await supabaseClient.auth.getUser()).data.user?.id||null};
      const {error}=await supabaseClient.from('class_cancellations').upsert(payload,{onConflict:'cancellation_date,class_time'});
      if(error)throw dbError(error);
      return loadRemoteData();
    }
    case 'restoreClassCancellation': {
      const date=String(args[0]?.date||'').slice(0,10);
      const classTime=String(args[0]?.classTime||'').trim();
      if(!date||!['10:30 AM','2:00 PM'].includes(classTime))throw new Error('Valid class date and class time are required.');
      const {error}=await supabaseClient.from('class_cancellations').delete().eq('cancellation_date',date).eq('class_time',classTime);
      if(error)throw dbError(error);
      return loadRemoteData();
    }
    
    case 'markPaymentReceived': {
      const sid=String(args[0]);
      const amount=Number(args[1]||50);
      if(amount!==50)throw new Error('Payment amount must be RM50.');

      const state=paymentStateFor(sid);
      const firstPayment=isNewUnpaidStudent(state);
      if(!firstPayment&&(state.progress!==4||state.status!=='Payment Due')){
        throw new Error('This student has not reached 4 attended classes yet.');
      }

      const present=DATA.attendance
        .filter(a=>String(a['Student ID'])===sid&&String(a.Status||'')==='Present')
        .sort((a,b)=>attendanceDateKey(a.Date).localeCompare(attendanceDateKey(b.Date)));

      const paid=DATA.payments
        .filter(p=>String(p['Student ID'])===sid&&String(p.Status||'').toLowerCase()==='paid')
        .sort((a,b)=>(Number(a['Cycle Number'])||0)-(Number(b['Cycle Number'])||0));

      // A new payment opens the next package. Any classes already attended
      // after the previous package are assigned to this new payment, up to 4.
      // If no such classes exist yet, the new payment starts with zero dates.
      const pendingClasses=present.slice(paid.length*4,paid.length*4+4);
      const ids=pendingClasses.map(a=>String(a['Attendance ID']||'')).filter(Boolean);
      const cycle=Math.max(0,...paid.map(p=>Number(p['Cycle Number'])||0))+1;
      const paymentId=nextLocalId('PAY',DATA.payments,'Payment ID');

      const payload={
        payment_id:paymentId,
        student_id:sid,
        cycle_number:cycle,
        amount:50,
        payment_date:String(args[2]||isoDate(new Date())).slice(0,10),
        classes_covered:pendingClasses.map(a=>formatDateClient(a.Date)).join(', '),
        status:'Paid',
        notes:firstPayment?'First month fee / registration payment':'',
        attendance_ids_covered:ids.join(','),
        payment_type:firstPayment?'First Month Fee':'Regular 4-Class Package',
        prepaid:'No'
      };

      const {error}=await supabaseClient.from('payments').insert(payload);
      if(error)throw dbError(error);
      return loadRemoteData();
    }
    case 'voidPayment': {const id=String(args[0]);const p=DATA.payments.find(x=>String(x['Payment ID'])===id);if(!p)throw new Error('Payment not found.');if(String(p.Status||'').toLowerCase()!=='paid')throw new Error('Only a Paid payment can be voided.');const notes=(p.Notes?String(p.Notes)+' | ':'')+'Voided on '+new Date().toLocaleString();const {error}=await supabaseClient.from('payments').update({status:'Void',notes}).eq('payment_id',id);if(error)throw dbError(error);return loadRemoteData();}
    case 'saveOrder': {const r=args[0];const product=String(r.product||'').trim();if(!['Scrabble Set','T Shirt'].includes(product))throw new Error('Choose Scrabble Set or T Shirt.');let sid=String(r.studentId||'').trim(),customer=String(r.customerName||'').trim(),phone=String(r.phone||'').trim();if(sid){const st=DATA.students.find(x=>String(x['Student ID'])===sid);if(!st)throw new Error('Selected student was not found.');if(!customer)customer=String(st['Student Name']||'');if(!phone)phone=String(st.WhatsApp||'')}if(!customer)throw new Error('Customer name is required.');const quantity=Math.max(1,Math.floor(Number(r.quantity)||1)),unitPrice=Math.max(0,Number(r.unitPrice)||0);if(product==='T Shirt'&&!String(r.size||'').trim())throw new Error('T Shirt size is required.');const orderStatus=String(r.orderStatus||'Pending Order'),paymentStatus=String(r.paymentStatus||'Unpaid'),collectionStatus=String(r.collectionStatus||'Not Collected');if(!['Pending Order','Pending Payment','Processing','Order Done'].includes(orderStatus))throw new Error('Invalid Order Status.');if(!['Unpaid','Paid'].includes(paymentStatus))throw new Error('Invalid Payment Status.');if(!['Not Collected','Collected'].includes(collectionStatus))throw new Error('Invalid Collection Status.');const payload={student_id:sid||null,customer_name:customer,phone,product,size:product==='T Shirt'?String(r.size||'').trim():'',quantity,unit_price:unitPrice,total:quantity*unitPrice,interest:'Yes',order_status:orderStatus,payment_status:paymentStatus,collection_status:collectionStatus,order_date:String(r.orderDate||isoDate(new Date())).slice(0,10),notes:String(r.notes||'')};if(r.orderId){const {error}=await supabaseClient.from('orders').update(payload).eq('order_id',String(r.orderId));if(error)throw dbError(error)}else{payload.order_id=nextLocalId('ORD',DATA.orders,'Order ID');payload.source='Manual';payload.archived=false;payload.form_source_hash='MANUAL';const {error}=await supabaseClient.from('orders').insert(payload);if(error)throw dbError(error)}return loadRemoteData();}
    case 'updateOrderStatus': {const id=String(args[0]),field=String(args[1]),value=String(args[2]);const map={'Order Status':'order_status','Payment Status':'payment_status','Collection Status':'collection_status'};const allowed={'Order Status':['Pending Order','Pending Payment','Processing','Order Done'],'Payment Status':['Unpaid','Paid'],'Collection Status':['Not Collected','Collected']};if(!map[field]||!allowed[field]?.includes(value))throw new Error('Invalid order status.');if(field==='Payment Status'){const current=orderRecord(id);if(current&&['Submitted','Verified'].includes(String(current['Payment Proof Status']||'')))throw new Error('Payment status is controlled by the payment proof actions.');}const {error}=await supabaseClient.from('orders').update({[map[field]]:value}).eq('order_id',id);if(error)throw dbError(error);return loadRemoteData();}
    case 'verifyOrderPaymentProof': {const id=String(args[0]);const note=String(args[1]||'').trim();const {data:current,error:readError}=await supabaseClient.from('orders').select('payment_proof_status,payment_status,order_status').eq('order_id',id).maybeSingle();if(readError)throw dbError(readError);if(!current)throw new Error('Order not found.');if(String(current.payment_proof_status||'')!=='Submitted')throw new Error('Only a submitted payment proof can be confirmed.');const {data:userData}=await supabaseClient.auth.getUser();const {error}=await supabaseClient.from('orders').update({payment_proof_status:'Verified',payment_status:'Paid',order_status:'Processing',payment_verified_at:new Date().toISOString(),payment_verified_by:userData.user?.id||null,payment_verification_notes:note}).eq('order_id',id);if(error)throw dbError(error);return loadRemoteData();}
    case 'rejectOrderPaymentProof': {const id=String(args[0]);const note=String(args[1]||'').trim();if(!note)throw new Error('Please enter a reason for rejecting the receipt.');const {data:current,error:readError}=await supabaseClient.from('orders').select('payment_proof_status').eq('order_id',id).maybeSingle();if(readError)throw dbError(readError);if(!current)throw new Error('Order not found.');if(String(current.payment_proof_status||'')!=='Submitted')throw new Error('Only a submitted payment proof can be rejected.');const {error}=await supabaseClient.from('orders').update({payment_proof_status:'Rejected',payment_status:'Unpaid',order_status:'Pending Payment',payment_verified_at:null,payment_verified_by:null,payment_verification_notes:note}).eq('order_id',id);if(error)throw dbError(error);return loadRemoteData();}
    case 'openOrderReceipt': {const id=String(args[0]);const {data,error}=await supabaseClient.functions.invoke('get-order-payment-receipt',{body:{order_id:id}});if(error)throw new Error(error.message||'Unable to open receipt.');if(!data?.url)throw new Error(data?.error||'Receipt is unavailable.');window.open(data.url,'_blank','noopener');return data;}
    case 'deleteOrder': {
      const id=String(args[0]||'').trim();
      if(!id)throw new Error('Order ID is required.');
      const {data,error}=await supabaseClient.functions.invoke('delete-order',{body:{order_id:id}});
      if(error){
        let message=error.message||'Unable to delete the order.';
        try{
          const responseBody=await error.context?.json?.();
          if(responseBody?.error)message=responseBody.error;
        }catch(_){}
        throw new Error(message);
      }
      if(!data?.success)throw new Error(data?.error||'Unable to delete the order.');
      const records=await loadRemoteData();
      return {records,receiptCleanupWarning:String(data.receipt_cleanup_warning||'')};
    }
    case 'archiveOrder': case 'restoreOrder': {const id=String(args[0]);const {error}=await supabaseClient.from('orders').update({archived:fn==='archiveOrder'}).eq('order_id',id);if(error)throw dbError(error);return loadRemoteData();}
    case 'bulkArchiveOrders': case 'bulkRestoreOrders': {const ids=(Array.isArray(args[0])?args[0]:[]).map(String).filter(Boolean);if(!ids.length)return loadRemoteData();const {error}=await supabaseClient.from('orders').update({archived:fn==='bulkArchiveOrders'}).in('order_id',ids);if(error)throw dbError(error);return loadRemoteData();}
    case 'archiveStudent': case 'restoreStudent': {const id=String(args[0]);const {error}=await supabaseClient.from('students').update({active:fn==='restoreStudent'}).eq('student_id',id);if(error)throw dbError(error);return loadRemoteData();}
    case 'getStudentDetail': {const sid=String(args[0]);const d=await loadRemoteData();const student=d.students.find(s=>String(s['Student ID'])===sid);if(!student)throw new Error('Student not found.');const achievements=await loadAchievementsSafely([sid]);return {student,attendance:d.attendance.filter(a=>String(a['Student ID'])===sid),payments:d.payments.filter(p=>String(p['Student ID'])===sid),orders:d.orders.filter(o=>String(o['Student ID'])===sid),achievements,paymentStatus:paymentStateFor(sid)};}
    case 'saveAchievement': {const r=args[0]||{};const sid=String(r.studentId||'').trim();const title=String(r.title||'').trim();if(!sid||!title)throw new Error('Student and achievement title are required.');const student=DATA.students.find(s=>String(s['Student ID'])===sid);if(!student)throw new Error('Student not found.');const user=(await supabaseClient.auth.getUser()).data.user;const payload={student_id:sid,title,category:String(r.category||'Achievement').trim()||'Achievement',achievement_date:String(r.achievementDate||isoDate(new Date())).slice(0,10),description:String(r.description||'').trim(),created_by:user?.id||null};let uploadedPath='';const file=r.file;if(file){if(file.size>10*1024*1024)throw new Error('Attachment must be 10 MB or smaller.');const allowed=['application/pdf','image/jpeg','image/png','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document'];if(file.type&&!allowed.includes(file.type))throw new Error('Use PDF, JPG, PNG, WEBP or DOCX for the attachment.');const cleanName=String(file.name||'attachment').replace(/[^a-zA-Z0-9._-]+/g,'_').slice(-120);uploadedPath=sid+'/'+crypto.randomUUID()+'-'+cleanName;const {error:uploadError}=await supabaseClient.storage.from('student-achievements').upload(uploadedPath,file,{contentType:file.type||'application/octet-stream',upsert:false});if(uploadError)throw dbError(uploadError);payload.file_path=uploadedPath;payload.file_name=file.name||cleanName;payload.file_type=file.type||'';payload.file_size=file.size||0;}const {error}=await supabaseClient.from('student_achievements').insert(payload);if(error){if(uploadedPath)await supabaseClient.storage.from('student-achievements').remove([uploadedPath]);throw dbError(error);}return loadRemoteData();}
    case 'deleteAchievement': {const id=String(args[0]||'');const {data:record,error:readError}=await supabaseClient.from('student_achievements').select('achievement_id,student_id,file_path').eq('achievement_id',id).maybeSingle();if(readError)throw dbError(readError);if(!record)throw new Error('Achievement record not found.');if(record.file_path){const {error:fileError}=await supabaseClient.storage.from('student-achievements').remove([record.file_path]);if(fileError)throw dbError(fileError);}const {error}=await supabaseClient.from('student_achievements').delete().eq('achievement_id',id);if(error)throw dbError(error);return loadRemoteData();}
    case 'saveStudent': {
      const r=args[0];
      const row={student_name:r.studentName.trim(),school:r.school.trim(),age:r.age?Number(r.age):null,
        scrabble_experience:r.experience,parent_guardian:r.parentGuardian.trim(),whatsapp:r.whatsapp.trim(),
        emergency_contact:r.emergency.trim(),normal_class_time:r.normalClassTime,email:r.email.trim(),
        registration_date:r.registrationDate||isoDate(new Date()),commitment_confirmed:r.commitment?'Yes':'No'};
      const {data,error}=await supabaseClient.rpc('academy_add_student',{p_details:row,p_paid:r.paid===true,p_link:r.link||null});
      if(error)throw dbError(error);
      return data;
    }
    case 'updateStudent': {const r=args[0]||{};const id=String(r.studentId||'').trim();if(!id)throw new Error('Student ID is required.');const existing=DATA.students.find(s=>String(s['Student ID'])===id);if(!existing)throw new Error('Student not found.');const name=String(r.studentName||'').trim();if(!name)throw new Error('Student name is required.');const normal=String(r.normalClassTime||'').trim();if(!['10:30 AM','2:00 PM'].includes(normal))throw new Error('Choose 10:30 AM or 2:00 PM.');const email=String(r.email||'').trim(),phone=String(r.whatsapp||'').trim();const payload={student_name:name,school:String(r.school||'').trim(),age:Number.isFinite(Number(r.age))&&String(r.age).trim()!==''?Number(r.age):null,scrabble_experience:String(r.experience||'').trim(),parent_guardian:String(r.parentGuardian||'').trim(),whatsapp:phone,emergency_contact:String(r.emergency||'').trim(),normal_class_time:normal,email,registration_date:String(r.registrationDate||existing['Registration Date']||isoDate(new Date())).slice(0,10),commitment_confirmed:r.commitment?'Yes':'No'};const {error}=await supabaseClient.from('students').update(payload).eq('student_id',id);if(error)throw dbError(error);return loadRemoteData();}
    case 'createFullBackup': {const data=await loadRemoteData();const payload={...data,exportedAt:new Date().toISOString(),note:'Scrabble Class Management Supabase backup'};const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='Scrabble_Class_Supabase_Backup_'+isoDate(new Date())+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return {ok:true,fileName:a.download};}
    case 'syncNewStudents': case 'syncFormOrders': return loadRemoteData();
    default: throw new Error('Online action not supported: '+fn);
  }
}
function setConnection(text,off=false){const el=document.getElementById('connection');if(!el)return;el.textContent=text;el.classList.toggle('off',off)}
function showBoot(){document.getElementById('bootScreen')?.classList.remove('hidden')}
function hideBoot(){document.getElementById('bootScreen')?.classList.add('hidden')}
function showLogin(message=''){document.querySelector('.app')?.classList.add('hidden');document.getElementById('loginScreen')?.classList.remove('hidden');const msg=document.getElementById('loginMessage');if(msg&&(message||msg.textContent==='Signing in…'))msg.textContent=message;setConnection('● Sign in required',true)}
function hideLogin(){document.getElementById('loginScreen')?.classList.add('hidden')}
function setLoginMode(mode){loginMode=mode==='parent'?'parent':'teacher';const teacher=document.getElementById('teacherLoginMode'),parent=document.getElementById('parentLoginMode'),eyebrow=document.getElementById('loginEyebrow'),title=document.getElementById('loginTitle'),subtitle=document.getElementById('loginSubtitle'),button=document.getElementById('loginButton'),email=document.getElementById('loginEmail'),password=document.getElementById('loginPassword'),msg=document.getElementById('loginMessage');teacher?.classList.toggle('active',loginMode==='teacher');parent?.classList.toggle('active',loginMode==='parent');if(loginMode==='parent'){eyebrow.textContent='PARENT PORTAL';title.textContent='Welcome back';subtitle.textContent="Sign in to view your child's class records.";button.querySelector('span')?.replaceChildren(document.createTextNode('Parent Sign In'));email.placeholder='Parent email';password.placeholder='Enter your password';}else{eyebrow.textContent='TEACHER PORTAL';title.textContent='Welcome back';subtitle.textContent='Sign in to access your online class records.';button.querySelector('span')?.replaceChildren(document.createTextNode('Sign In'));email.placeholder='Your login email';password.placeholder='Enter your password';}msg.textContent='';}
async function signIn(){
  const email=document.getElementById('loginEmail').value.trim(),pass=document.getElementById('loginPassword');
  const button=document.getElementById('loginButton'),msg=document.getElementById('loginMessage');
  if(button.disabled||!supabaseClient)return;
  if(!email||!pass.value){msg.textContent='Enter your email and password.';return;}
  button.disabled=true;msg.textContent='Signing in…';
  try{
    const {error}=await supabaseClient.auth.signInWithPassword({email,password:pass.value});
    if(error)throw error;
    pass.value=''; // The session listener routes by verified role, even if the other tab was selected.
  }catch(e){msg.textContent=e.message||'Sign-in failed.';}finally{button.disabled=false;}
}
function showPasswordChangeScreen(message=''){document.getElementById('passwordChangeScreen')?.classList.remove('hidden');document.getElementById('parentPortal')?.classList.add('hidden');document.querySelector('.app')?.classList.add('hidden');const msg=document.getElementById('passwordChangeMessage');if(msg)msg.textContent=message;const a=document.getElementById('newPassword');const b=document.getElementById('confirmNewPassword');if(a)a.focus();}
function hidePasswordChangeScreen(){document.getElementById('passwordChangeScreen')?.classList.add('hidden');}
function validateParentPassword(value){return value.length>=8&&/[A-Z]/.test(value)&&/[a-z]/.test(value)&&/[0-9]/.test(value);}
async function changeParentPassword(){if(passwordChangeInProgress)return;const newPassword=document.getElementById('newPassword')?.value||'',confirmPassword=document.getElementById('confirmNewPassword')?.value||'',button=document.getElementById('changePasswordButton'),msg=document.getElementById('passwordChangeMessage');if(!validateParentPassword(newPassword)){msg.textContent='Use at least 8 characters with uppercase, lowercase and a number.';return}if(newPassword!==confirmPassword){msg.textContent='The passwords do not match.';return}passwordChangeInProgress=true;if(button)button.disabled=true;msg.textContent='Updating password...';try{const {data,error}=await supabaseClient.auth.updateUser({password:newPassword,user_metadata:{must_change_password:false}});if(error)throw dbError(error);const uid=data.user?.id;if(!uid)throw new Error('Your session has expired. Please sign in again.');const {error:dbUpdateError}=await supabaseClient.rpc('complete_parent_first_login');if(dbUpdateError)throw dbError(dbUpdateError);msg.textContent='Password updated successfully.';document.getElementById('newPassword').value='';document.getElementById('confirmNewPassword').value='';await new Promise(resolve=>setTimeout(resolve,700));hidePasswordChangeScreen();await loadParentPortal();hideBoot();}catch(e){msg.textContent=e.message||'Unable to update your password.';}finally{passwordChangeInProgress=false;if(button)button.disabled=false;}}
async function signOut(){if(teacherPreviewMode){closeTeacherParentPreview();return;}
  try{
    const {error}=await supabaseClient.auth.signOut({scope:'local'});
    if(error)throw error;
    authReady=false;currentUserRole='guest';
    try{sessionStorage.removeItem('academy-checkout');}catch{}
    location.replace(location.pathname);
  }catch{appNotify('Sign-out could not be confirmed. Check your connection and try again.');}
}
async function enterSession(session){
  activeUserId=session?.user?.id||null;
  showBoot();

  if(!session){
    authReady=false;
    currentUserRole='guest';
    paymentReturnMessage='';
    parentPaymentProcessing=false;
    document.getElementById('registrationReviewPage')?.remove();
    document.getElementById('scQrTeacherOverlay')?.classList.add('hidden');
    document.getElementById('registrationBody')?.replaceChildren();
    document.body.classList.remove('modal-open');
    PARENT_CONTEXT={account:null,students:[],tournaments:[]};
    hideParentPortal();
    document.querySelector('.app')?.classList.add('hidden');
    document.getElementById('parentDetailModal')?.classList.add('hidden');
    document.getElementById('registrationModal')?.classList.add('hidden');
    hidePasswordChangeScreen();
    hideBoot();
    showLogin();
    return;
  }

  authReady=true;
  setConnection('● Loading...',false);

  try{
    // Always determine the portal from the authenticated Supabase account.
    // This survives refresh and does not depend on the login-mode button.
    const account=await getCurrentParentAccount();
    if(!authReady)return;

    if(account){
      if(account.active===false){
        await supabaseClient.auth.signOut();
        currentUserRole='guest';
        PARENT_CONTEXT={account:null,students:[],tournaments:[]};
        hideParentPortal();
        hidePasswordChangeScreen();
        hideBoot();
        showLogin('This parent account is inactive. Please contact the teacher.');
        return;
      }

      currentUserRole='parent';
      parentEntryNoticeShown=true;
      if(account.must_change_password===true){
        hideLogin();
        hideParentPortal();
        showPasswordChangeScreen();
        hideBoot();
        return;
      }
      hideLogin();
      await loadParentPortal();
      hideBoot();
      return;
    }

    const {data:isTeacher,error:roleError}=await supabaseClient.rpc('is_teacher');
    if(roleError)throw roleError;
    if(isTeacher!==true){
      const {data:list}=await supabaseClient.from('student_registrations').select('status,rejection_reason').eq('parent_user_id',session.user.id).order('submitted_at',{ascending:false});
      const pending=list?.filter(x=>x.status==='Pending Review').length||0;
      const notice=pending?pending+' application(s) waiting for teacher approval. Please do not register again.':
        list?.[0]?.status==='Rejected'?'Registration was not approved. '+(list[0].rejection_reason||'Please contact your teacher.'):'No approved account found. Please contact the teacher.';
      await supabaseClient.auth.signOut();hideBoot();showLogin(notice);return;
    }
    currentUserRole='teacher';
    hideParentPortal();
    hideLogin();
    const remote=await loadRemoteData();
    if(currentUserRole!=='teacher')return;
    DATA=remote;
    setConnection('● Online',false);
    renderAll();
    hideBoot();

  }catch(e){
    currentUserRole='guest';
    paymentReturnMessage='';
    parentPaymentProcessing=false;
    document.getElementById('registrationReviewPage')?.remove();
    document.getElementById('scQrTeacherOverlay')?.classList.add('hidden');
    document.getElementById('registrationBody')?.replaceChildren();
    document.body.classList.remove('modal-open');
    PARENT_CONTEXT={account:null,students:[],tournaments:[]};
    hideParentPortal();
    document.querySelector('.app')?.classList.add('hidden');
    document.getElementById('parentDetailModal')?.classList.add('hidden');
    document.getElementById('registrationModal')?.classList.add('hidden');
    hidePasswordChangeScreen();
    try{await supabaseClient.auth.signOut();}catch(_){}
    hideBoot();
    showLogin((loginMode==='parent'?'Parent login failed: ':'Online database connection failed: ')+(e.message||e));
  }
}

async function initSupabaseAuth(){
  setLoginMode('parent');
  for(const id of ['loginEmail','loginPassword'])document.getElementById(id).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();signIn();}});
  showBoot();
  supabaseClient.auth.onAuthStateChange((_event,session)=>{
    if(!authInitialised||_event==='TOKEN_REFRESHED')return;
    if(_event==='SIGNED_IN'&&authReady&&session?.user?.id===activeUserId)return;
    if(_event==='SIGNED_IN'&&authReady&&activeUserId&&session?.user?.id!==activeUserId){location.reload();return;}
    setTimeout(()=>enterSession(session),0);
  });

  const {data,error}=await supabaseClient.auth.getSession();
  if(error){
    authInitialised=true;
    hideBoot();
    showLogin(error.message);
    return;
  }

  await enterSession(data.session);
  authInitialised=true;
  window.__scAuthStartupDone=true;
}

/* ===== NAVIGATION & PAGE RENDERING ===== */
const tableSortState=new Map();

function tableSortContext(table){
  if(!table.dataset.sortTableKey){
    const pageId=table.closest('.page')?.id||'global';
    const tables=[...document.querySelectorAll('.app table')];
    const index=tables.indexOf(table);
    const headings=[...table.querySelectorAll(':scope > thead > tr:first-child > th')].map(th=>th.textContent.replace(/[↑↓]/g,'').trim()).join('|');
    table.dataset.sortTableKey=pageId+'::'+index+'::'+headings;
  }
  return table.dataset.sortTableKey;
}
function tableSortValue(value){
  const text=String(value||'').replace(/\s+/g,' ').trim();
  if(!text)return {type:'empty',value:''};
  const upper=text.toUpperCase();
  const time=upper.match(/^(?:AT\s+)?(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if(time){
    let hour=Number(time[1]);
    if(time[3]==='PM'&&hour!==12)hour+=12;
    if(time[3]==='AM'&&hour===12)hour=0;
    return {type:'number',value:hour*60+Number(time[2])};
  }
  const parsedDate=Date.parse(text);
  if(Number.isFinite(parsedDate)&&/\b\d{4}\b/.test(text))return {type:'number',value:parsedDate};
  const numeric=text.replace(/RM\s*/gi,'').replace(/,/g,'').replace(/%/g,'');
  if(/^-?\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?$/.test(numeric)){
    if(numeric.includes('/')){
      const parts=numeric.split('/').map(Number);
      return {type:'number',value:parts[1]?parts[0]/parts[1]:parts[0]};
    }
    return {type:'number',value:Number(numeric)};
  }
  return {type:'text',value:text.toLocaleLowerCase()};
}
function compareTableCells(a,b){
  const av=tableSortValue(a),bv=tableSortValue(b);
  if(av.type==='empty'&&bv.type!=='empty')return 1;
  if(av.type!=='empty'&&bv.type==='empty')return -1;
  if(av.type==='number'&&bv.type==='number')return av.value-bv.value;
  return String(av.value).localeCompare(String(bv.value),undefined,{numeric:true,sensitivity:'base'});
}
function sortGenericTable(table,index,direction){
  const body=table.tBodies[0];
  if(!body)return;
  const rows=[...body.rows].map((row,order)=>({row,order}));
  rows.sort((a,b)=>{
    const result=compareTableCells(a.row.cells[index]?.textContent||'',b.row.cells[index]?.textContent||'');
    if(!result)return a.order-b.order;
    return direction==='asc'?result:-result;
  });
  const fragment=document.createDocumentFragment();
  rows.forEach(item=>fragment.appendChild(item.row));
  body.appendChild(fragment);
}
function updateGenericTableIndicators(table,index,direction){
  [...table.tHead.rows[0].cells].forEach((th,headerIndex)=>{
    const indicator=th.querySelector('.student-sort-indicator');
    if(indicator)indicator.textContent=headerIndex===index?(direction==='asc'?' ↑':' ↓'):'';
    th.classList.toggle('table-sort-active',headerIndex===index);
  });
}
function decorateSortableTables(){
  document.querySelectorAll('.app table').forEach(table=>{
    if(table.closest('#tournament')||table.classList.contains('parent-tournament-table')||!table.tHead||!table.tBodies.length)return;
    const headers=[...table.tHead.rows[0].cells];
    headers.forEach((th,index)=>{
      if(th.dataset.sortableReady==='1'||th.querySelector('button,input,select,textarea'))return;
      const label=th.textContent.replace(/[↑↓]/g,'').trim();
      if(!label||/^(action|actions|select)$/i.test(label))return;
      th.dataset.sortableReady='1';
      th.classList.add('table-sortable-header');
      const button=document.createElement('button');
      button.type='button';
      button.className='student-sort-button';
      button.innerHTML='<span>'+esc(label)+'</span><span class="student-sort-indicator" aria-hidden="true"></span>';
      button.addEventListener('click',event=>{
        event.preventDefault();
        event.stopPropagation();
        const context=tableSortContext(table);
        const previous=tableSortState.get(context);
        const direction=previous&&previous.index===index&&previous.direction==='asc'?'desc':'asc';
        tableSortState.set(context,{index,direction});
        sortGenericTable(table,index,direction);
        updateGenericTableIndicators(table,index,direction);
      });
      th.textContent='';
      th.appendChild(button);
    });
    const state=tableSortState.get(tableSortContext(table));
    if(state){
      sortGenericTable(table,state.index,state.direction);
      updateGenericTableIndicators(table,state.index,state.direction);
    }
  });
}
function page(name){const target=document.getElementById(name);if(!target)return;document.querySelectorAll('.page').forEach(x=>x.classList.remove('active'));target.classList.add('active');document.querySelectorAll('.nav').forEach(x=>x.classList.remove('active'));const navName=name==='studentProfile'?'students':name;const activeNav=document.querySelector('.nav[data-page="'+navName+'"]');if(activeNav)activeNav.classList.add('active');document.getElementById('title').textContent=name==='studentProfile'?'Student Profile':name==='orderDashboard'?'Order Dashboard':name==='reviewRequests'?'Review Requests':name[0].toUpperCase()+name.slice(1);if(name==='attendance')renderAttendance();if(name==='students')renderStudents();if(name==='payments')renderPayments();if(name==='orders')renderOrders();if(name==='reports')renderReports();if(name==='reviewRequests')renderReviewRequests();decorateSortableTables()}

function navigateToSection(pageName,targetId){page(pageName);setTimeout(()=>{const target=document.getElementById(targetId);if(target)target.scrollIntoView({behavior:'smooth',block:'start'});},0)}
function renderAll(){if(currentUserRole!=='teacher')return;window.academyReviewSummary?.();document.querySelector('.app')?.classList.remove('hidden');document.getElementById('today').textContent=formatDateClient(isoDate(latestSunday()));document.getElementById('rStudents').textContent=DATA.students.length;renderHome();const active=document.querySelector('.page.active')?.id||'overview';if(active==='attendance')renderAttendance();else if(active==='students')renderStudents();else if(active==='payments')renderPayments();else if(active==='orders')renderOrders();else if(active==='reports')renderReports();else if(active==='reviewRequests')renderReviewRequests();else if(active==='studentProfile'&&currentProfileId)renderProfile(currentProfileId);if(currentUserRole==='teacher')loadTeacherReviewRequests();decorateSortableTables()}

function paymentStateFor(sid){return calculatePaymentState(DATA.payments,DATA.attendance,sid);}

function cycleFor(sid){return paymentStateFor(sid).progress}
function statusFor(c){return c>=4?'Payment Due':c===3?'Almost Due':'In Cycle'}
function isNewUnpaidStudent(state){return !!state&&!state.paid?.length&&Number(state.progress||0)===0}
function badge(c,state){const s=state?.status||statusFor(c);if(isNewUnpaidStudent(state))return '<span class="badge new-student">New Student · Payment Due</span>';const cls=s==='Payment Due'?'absent':s==='Almost Due'?'almost':'present';return `<span class="badge ${cls}">${s}</span>`}
function activeStudents(){return DATA.students.filter(s=>String(s.Active||'yes').toLowerCase()!=='no')}
function selectedAttendanceDate(){const value=document.getElementById('attDate')?.value;return value&&value>=CLASS_START_DATE?value:isoDate(latestSunday())}
function attendanceDateKey(value){if(!value)return '';const text=String(value);if(/^\d{4}-\d{2}-\d{2}$/.test(text))return text;const date=new Date(value);if(isNaN(date.getTime()))return text.slice(0,10);return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`}
function registrationDateKey(value){return attendanceDateKey(value);}
function attendanceForDate(date){return DATA.attendance.filter(a=>attendanceDateKey(a.Date)===date)}
function studentButton(studentId,name,extraClass=''){const student=DATA.students.find(s=>String(s['Student ID'])===String(studentId));const attendance=attendanceForDate(selectedAttendanceDate()).find(a=>String(a['Student ID'])===String(studentId)&&a.Status==='Present');const visualClass=extraClass==='normal-attendance'&&student&&attendance&&student['Normal Class Time']!==attendance['Actual Class Time']?'other-attendance':extraClass;return `<div class="att-row ${visualClass}"><button class="linkbtn" onclick="openStudent('${esc(studentId)}')">${esc(name)}</button></div>`}
function formatDateClient(v){if(!v)return '';const d=new Date(v);return isNaN(d)?String(v):d.toLocaleDateString(undefined,{day:'2-digit',month:'short',year:'numeric'})}
/* ===== ATTENDANCE ===== */
function renderHome(){
  const date=selectedAttendanceDate();
  const todayDate=isoDate(new Date());
  const isToday=date===todayDate;
  const displayDate=formatDateClient(date);
  const classHeading=document.getElementById('homeClassHeading');
  const attendanceEyebrow=document.getElementById('homeAttendanceEyebrow');
  if(classHeading)classHeading.textContent=isToday?"Today's Classes":'Classes on '+displayDate;
  if(attendanceEyebrow)attendanceEyebrow.textContent=isToday?'TODAY':displayDate.toUpperCase();
  const students=activeStudents().filter(s=>registrationDateKey(s['Registration Date'])<=date);
  const attendance=attendanceForDate(date);
  const byId=new Map(students.map(s=>[String(s['Student ID']),s]));
  const absentById=new Map();
  const sectionStats={};

  const cancellationsForDate=(DATA.cancellations||[]).filter(c=>attendanceDateKey(c.cancellation_date||c.Date)===date);
  const cancelledTimes=new Set(cancellationsForDate.map(c=>String(c.class_time||c['Class Time']||'').trim()));
  ['10:30 AM','2:00 PM'].forEach(time=>{
    const id=time==='10:30 AM'?'1030':'1400';
    const cancellationEl=document.getElementById('homeCancel'+id);
    if(cancellationEl){
      const cancelled=cancelledTimes.has(time);
      cancellationEl.innerHTML=cancelled?'<span class="home-class-cancelled-badge">Class Cancelled</span>':'';
      const card=cancellationEl.closest('.home-class-card');
      if(card)card.classList.toggle('is-cancelled',cancelled);
    }
    const panelStudents=students.filter(s=>String(s['Normal Class Time'])===time);
    const records=new Map(attendance.filter(a=>byId.has(String(a['Student ID']))).map(a=>[String(a['Student ID']),a]));
    let present=0,absent=0;
    panelStudents.forEach(s=>{
      const a=records.get(String(s['Student ID']));
      if(!a)return;
      if(a.Status==='Absent'){absent++;absentById.set(String(s['Student ID']),s);return;}
      if(a.Status==='Present'&&String(a['Actual Class Time'])===time)present++;
    });
    const otherSection=students.filter(s=>{
      if(String(s['Normal Class Time'])===time)return false;
      const a=records.get(String(s['Student ID']));
      return a?.Status==='Present'&&String(a['Actual Class Time'])===time;
    }).length;
    const marked=present+absent;
    sectionStats[time]={total:panelStudents.length,present,absent,other:otherSection,marked};
    const count=document.getElementById('c'+id),presentEl=document.getElementById('p'+id),absentEl=document.getElementById('a'+id),otherEl=document.getElementById('o'+id);
    const progress=document.getElementById('homeProgress'+id),status=document.getElementById('homeStatus'+id);
    if(count)count.textContent=panelStudents.length+' students';
    if(presentEl)presentEl.textContent=present;
    if(absentEl)absentEl.textContent=absent;
    if(otherEl)otherEl.textContent=otherSection;
    if(progress)progress.style.width=(panelStudents.length?Math.min(100,(marked/panelStudents.length)*100):0)+'%';
    if(status)status.textContent=marked+' of '+panelStudents.length+' marked';
  });

  attendance.forEach(a=>{if(a.Status==='Absent'){const s=byId.get(String(a['Student ID']));if(s)absentById.set(String(a['Student ID']),s);}});
  const absentStudents=[...absentById.values()].sort((a,b)=>String(a['Student Name']).localeCompare(String(b['Student Name'])));
  const absentCount=document.getElementById('homeAbsentCount');
  if(absentCount)absentCount.textContent=absentStudents.length;
  const absentBox=document.getElementById('homeAbsentStudents');
  if(absentBox){
    absentBox.innerHTML=absentStudents.length
      ? absentStudents.slice(0,5).map(s=>studentButton(s['Student ID'],s['Student Name'],'absent-attendance')).join('')+(absentStudents.length>5?'<button class="home-inline-link" type="button" onclick="page(\'attendance\')">View all '+absentStudents.length+' absent students →</button>':'')
      : '<div class="home-empty-state"><strong>No absences recorded</strong><span>Attendance is clear for the selected Sunday.</span></div>';
  }

  const due=students.filter(s=>cycleFor(s['Student ID'])>=4).length;
  const almostDue=students.filter(s=>cycleFor(s['Student ID'])===3).length;
  const activeOrders=DATA.orders.filter(o=>String(o.Archived||'').toLowerCase()!=='yes');
  const pendingOrders=activeOrders.filter(o=>['Pending Order','Pending Payment'].includes(String(o['Order Status']||''))).length;
  const unpaidOrders=activeOrders.filter(o=>String(o['Payment Status']||'').toLowerCase()==='unpaid').length;
  const pendingRegistrations=teacherRegistrationRequests.length;
  const pendingReviews=teacherReviewRequests.filter(r=>r.status==='Pending').length;
  const attentionCount=pendingRegistrations+pendingReviews+due+pendingOrders+(unpaidOrders>pendingOrders?unpaidOrders-pendingOrders:0);

  const activeEl=document.getElementById('homeActiveStudents');
  const markedEl=document.getElementById('homeAttendanceMarked');
  const dueEl=document.getElementById('homePaymentDue');
  const attentionEl=document.getElementById('homeAttentionCount');
  const overallAttendance=attendance.filter(a=>byId.has(String(a['Student ID'])));
  const overallPresent=overallAttendance.filter(a=>a.Status==='Present').length;
  const overallAbsent=overallAttendance.filter(a=>a.Status==='Absent').length;
  const overallOther=overallAttendance.filter(a=>a.Status==='Present'&&String(a['Actual Class Time']||'')!==String(byId.get(String(a['Student ID']))?.['Normal Class Time']||'')).length;
  if(activeEl)activeEl.textContent=activeStudents().length;
  if(markedEl)markedEl.textContent=overallPresent+' / '+students.length;
  const attendanceMeta=document.querySelector('.home-kpi:nth-child(2) .home-kpi-meta');
  if(attendanceMeta)attendanceMeta.innerHTML=(overallAbsent?overallAbsent+' absent':'No absences')+(overallOther?' · '+overallOther+' other section':'')+' <b>→</b>';
  if(dueEl)dueEl.textContent=due;
  if(attentionEl)attentionEl.textContent=attentionCount;

  const badge=document.getElementById('homeAttentionBadge');
  if(badge){
    badge.className='badge '+(attentionCount?'almost':'present');
    badge.textContent=attentionCount?attentionCount+' item'+(attentionCount===1?'':'s'):'Up to date';
  }

  const actionBox=document.getElementById('homeActionRequired');
  if(actionBox){
    const items=[];
    if(pendingRegistrations)items.push('<button class="home-attention-item critical" type="button" onclick="openTeacherRegistrations()"><span class="home-attention-icon">+</span><span class="home-attention-copy"><strong>'+pendingRegistrations+' New Registration'+(pendingRegistrations===1?'':'s')+'</strong><small>New student applications are waiting for teacher review.</small></span><b>Review →</b></button>');
    if(pendingReviews)items.push('<button class="home-attention-item critical" type="button" onclick="page(\'reviewRequests\')"><span class="home-attention-icon">↗</span><span class="home-attention-copy"><strong>'+pendingReviews+' Student Review Request'+(pendingReviews===1?'':'s')+'</strong><small>Archived student requests are waiting for a decision.</small></span><b>Review →</b></button>');
    if(due)items.push('<button class="home-attention-item warning" type="button" onclick="navigateToSection(\'payments\',\'paymentDueSection\')"><span class="home-attention-icon">RM</span><span class="home-attention-copy"><strong>'+due+' Package Payment'+(due===1?'':'s')+' Due</strong><small>Completed four class packages are ready for payment.</small></span><b>View →</b></button>');
    if(almostDue)items.push('<button class="home-attention-item info" type="button" onclick="navigateToSection(\'payments\',\'paymentAlmostSection\')"><span class="home-attention-icon">3/4</span><span class="home-attention-copy"><strong>'+almostDue+' Student'+(almostDue===1?'':'s')+' Almost Due</strong><small>One attended class remains in the current package.</small></span><b>View →</b></button>');
    if(pendingOrders)items.push('<button class="home-attention-item warning" type="button" onclick="navigateToSection(\'orders\',\'orderSummaryCards\')"><span class="home-attention-icon">OR</span><span class="home-attention-copy"><strong>'+pendingOrders+' Order'+(pendingOrders===1?'':'s')+' Need Attention</strong><small>Orders are waiting for the next processing step.</small></span><b>View →</b></button>');
    if(unpaidOrders>pendingOrders)items.push('<button class="home-attention-item info" type="button" onclick="page(\'orders\')"><span class="home-attention-icon">RM</span><span class="home-attention-copy"><strong>'+(unpaidOrders-pendingOrders)+' Additional Unpaid Order'+((unpaidOrders-pendingOrders)===1?'':'s')+'</strong><small>Unpaid orders outside the pending order count.</small></span><b>View →</b></button>');
    actionBox.innerHTML=items.length?items.join(''):'<div class="home-clear-state"><span>✓</span><div><strong>Everything is up to date</strong><small>No priority items are waiting for your attention.</small></div></div>';
  }

  renderHomeRecentActivity();
}
function renderHomeRecentActivity(){
  const target=document.getElementById('homeRecentActivity');
  if(!target)return;
  const activities=[];
  teacherRegistrationRequests.slice(0,3).forEach(r=>activities.push({time:r.submitted_at,title:'New registration',detail:r.student_name+' · '+r.parent_name,type:'critical'}));
  teacherReviewRequests.filter(r=>r.status==='Pending').slice(0,3).forEach(r=>{
    const s=reviewRequestStudent(r);
    activities.push({time:r.requested_at,title:'Review request',detail:(s?.['Student Name']||r.student_id),type:'critical'});
  });
  DATA.payments.slice(0,5).forEach(p=>activities.push({time:p['Payment Date'],title:'Payment recorded',detail:(DATA.students.find(s=>String(s['Student ID'])===String(p['Student ID']))?.['Student Name']||p['Student ID'])+' · RM'+(p.Amount||0),type:'normal'}));
  DATA.orders.filter(o=>String(o.Archived||'').toLowerCase()!=='yes').slice(0,5).forEach(o=>activities.push({time:o['Order Date'],title:'Order activity',detail:(o['Customer Name']||o['Customer']||o['Student Name']||o['Order ID']||'Order'),type:'normal'}));
  activities.sort((a,b)=>new Date(b.time||0)-new Date(a.time||0));
  const recent=activities.slice(0,5);
  target.innerHTML=recent.length?recent.map(a=>'<div class="home-activity-row"><span class="home-activity-dot '+a.type+'"></span><div><strong>'+esc(a.title)+'</strong><small>'+esc(a.detail)+'</small></div><time>'+esc(homeRelativeTime(a.time))+'</time></div>').join(''):'<div class="home-empty-state"><strong>No recent activity</strong><span>New operational activity will appear here.</span></div>';
}
function homeRelativeTime(value){
  if(!value)return 'Recently';
  const time=new Date(value).getTime(),now=Date.now(),diff=Math.max(0,now-time);
  if(!Number.isFinite(time))return formatDateClient(value);
  const mins=Math.floor(diff/60000);
  if(mins<1)return 'Just now';
  if(mins<60)return mins+' min'+(mins===1?'':'s')+' ago';
  const hours=Math.floor(mins/60);
  if(hours<24)return hours+' hr'+(hours===1?'':'s')+' ago';
  const days=Math.floor(hours/24);
  if(days<7)return days+' day'+(days===1?'':'s')+' ago';
  return formatDateClient(value);
}
function focusHomeAttention(){
  const target=document.getElementById('homeActionRequired');
  if(target)target.scrollIntoView({behavior:'smooth',block:'start'});
}
function setHomeDate(delta){let d=new Date(selectedAttendanceDate()+'T12:00:00');if(delta===0)d=latestSunday();else d.setDate(d.getDate()+delta);if(d.getDay()!==0)d=latestSunday(d);const date=isoDate(d);document.getElementById('attDate').value=date;document.getElementById('today').textContent=formatDateClient(date);renderHome()}
function setAttDate(delta){let d=new Date(selectedAttendanceDate()+'T12:00:00');if(delta===0)d=latestSunday();else d.setDate(d.getDate()+delta);if(d.getDay()!==0)d=latestSunday(d);document.getElementById('attDate').value=isoDate(d);renderAttendance();renderHome()}
function openAttendance(time){page('attendance');document.getElementById('attDate').value=isoDate(latestSunday());renderAttendance()}
function renderAttendance(){
  const date=selectedAttendanceDate();
  document.getElementById('attDate').value=date;
  const students=activeStudents().filter(s=>registrationDateKey(s['Registration Date'])<=date).sort((a,b)=>{
    const ta=a['Normal Class Time']||'99';
    const tb=b['Normal Class Time']||'99';
    return ta.localeCompare(tb)||String(a['Student Name']).localeCompare(String(b['Student Name']));
  });
  const cancellations=(DATA.cancellations||[]).filter(c=>attendanceDateKey(c.cancellation_date||c.Date)===date);
  const cancelledTimes=new Set(cancellations.map(c=>String(c.class_time||c['Class Time']||'').trim()));
  const cancellationBtn=document.getElementById('classCancellationBtn');
  if(cancellationBtn){
    const hasCancellation=cancelledTimes.size>0;
    cancellationBtn.textContent=hasCancellation?'Class Cancelled':'Cancel Class';
    cancellationBtn.classList.toggle('cancelled',hasCancellation);
  }
  const marked=students.filter(s=>DATA.attendance.some(a=>String(a['Student ID'])===String(s['Student ID'])&&String(a.Date).slice(0,10)===date)).length;
  document.getElementById('attSummary').textContent=marked+' / '+students.length+' marked';
  const notice=cancellations.length
    ? `<div class="attendance-cancellation-notice"><div><strong>Class cancelled for this Sunday</strong><span>${esc(cancellations.map(c=>c.class_time).join(' and '))}</span></div><button class="secondary" type="button" onclick="openClassCancellation()">Manage</button></div>`
    : '';
  document.getElementById('attContent').innerHTML=`<div class="panel">${notice}<div class="scroll"><table><thead><tr><th>Student</th><th>Normal Class</th><th>Actual Class</th><th>Status</th><th>Attendance</th></tr></thead><tbody>${students.map(s=>attendanceRow(s,date,cancelledTimes)).join('')||'<tr><td colspan="5" class="empty">No active students registered.</td></tr>'}</tbody></table></div></div>`;
}

function viewAttendanceList(time){page('attendance');document.getElementById('attDate').value=selectedAttendanceDate();renderAttendance()}
function attendanceRow(s,date,cancelledTimes=new Set()){
  const a=DATA.attendance.find(x=>String(x['Student ID'])===String(s['Student ID'])&&attendanceDateKey(x.Date)===date);
  const status=a?.Status||'Not marked';
  const time=a?.['Actual Class Time']||'';
  const normalTime=String(s['Normal Class Time']||'');
  const normalCancelled=cancelledTimes.has(normalTime);
  const effectiveCancelled=!a&&normalCancelled;
  const statusHtml=effectiveCancelled
    ? '<span class="badge cancelled">Class Cancelled</span>'
    : status==='Present'
      ? '<span class="badge present">Present</span>'
      : status==='Absent'
        ? '<span class="badge absent">Absent</span>'
        : '<span class="badge neutral">Not marked</span>';
  const actions=`<div class="att-actions">
    <button class="att-btn ${status==='Present'&&time==='10:30 AM'?'selected':''}" ${cancelledTimes.has('10:30 AM')?'disabled title="10:30 AM class is cancelled"':''} onclick="setAttendance('${esc(s['Student ID'])}','${date}','10:30 AM','Present')">10:30 AM</button>
    <button class="att-btn ${status==='Present'&&time==='2:00 PM'?'selected':''}" ${cancelledTimes.has('2:00 PM')?'disabled title="2:00 PM class is cancelled"':''} onclick="setAttendance('${esc(s['Student ID'])}','${date}','2:00 PM','Present')">2:00 PM</button>
    <button class="att-btn absent ${status==='Absent'?'selected':''}" ${effectiveCancelled?'disabled title="Normal class is cancelled"':''} onclick="setAttendance('${esc(s['Student ID'])}','${date}','', 'Absent')">Absent</button>
    <button class="att-btn" onclick="resetAttendanceAction('${esc(s['Student ID'])}','${date}')">Reset</button>
  </div>`;
  return `<tr class="${effectiveCancelled?'attendance-cancelled-row':''}"><td><button class="linkbtn" onclick="openStudent('${esc(s['Student ID'])}')">${esc(s['Student Name'])}</button><div class="subtle">${esc(s['Student ID'])}</div></td><td>${esc(normalTime)}</td><td>${esc(time||'-')}</td><td>${statusHtml}</td><td>${effectiveCancelled?'<div class="cancelled-message">No attendance required</div>'+actions:actions}</td></tr>`;
}
async function setAttendance(studentId,date,classTime,status){const existing=DATA.attendance.find(a=>String(a['Student ID'])===String(studentId)&&attendanceDateKey(a.Date)===date);try{await run('saveAttendance',{attendanceId:existing?.['Attendance ID']||'',studentId,date,classTime,status,notes:''});DATA=await run('getData');renderAll()}catch(e){appNotify(e.message||e)}}
async function resetAttendanceAction(studentId,date){try{DATA=await run('resetAttendance',studentId,date);renderAll()}catch(e){appNotify(e.message||e)}}
function showClassCancellationError(message){
  document.getElementById('modalContent').innerHTML=`<div class="modal-head class-cancel-head"><div><div class="eyebrow error-eyebrow">CANCELLATION BLOCKED</div><h3>Class cannot be cancelled</h3><p>Attendance must be cleared before this session is cancelled.</p></div><button class="modal-close" type="button" onclick="openClassCancellation()" aria-label="Close">×</button></div>
  <div class="modal-body class-cancel-body"><div class="class-cancel-error"><div class="class-cancel-error-icon">!</div><div><strong>Attendance has already been recorded.</strong><span>${esc(message)}</span></div></div><div class="class-cancel-footer"><button class="secondary" type="button" onclick="openClassCancellation()">Back to Sessions</button></div></div>`;
  document.getElementById('modal').classList.add('show');
}
async function saveClassCancellation(date,classTime){
  try{
    DATA=await run('cancelClass',{date,classTime});
    renderAll();
    appNotify(classTime+' class cancelled for '+formatDateClient(date)+'.','success','Class Cancelled');
    return true;
  }catch(e){
    const message=String(e?.message||e);
    if(message.toLowerCase().includes('attendance has already been recorded')||message.toLowerCase().includes('attendance has been recorded')){
      showClassCancellationError(message);
    }else{
      appNotify(message,'error','Class Not Cancelled');
    }
    return false;
  }
}
async function restoreClassCancellation(date,classTime){
  try{
    DATA=await run('restoreClassCancellation',{date,classTime});
    renderAll();
    appNotify(classTime+' class restored for '+formatDateClient(date)+'.','success','Class Restored');
  }catch(e){appNotify(e.message||e,'error','Restore Failed')}
}
function cancellationHasAttendance(classTime,date=selectedAttendanceDate()){
  return DATA.attendance.some(a=>{
    if(attendanceDateKey(a.Date)!==date)return false;
    const actual=String(a['Actual Class Time']||'').trim();
    const student=DATA.students.find(s=>String(s['Student ID'])===String(a['Student ID']));
    const normal=String(student?.['Normal Class Time']||'').trim();
    return actual===classTime||(!actual&&normal===classTime);
  });
}
function cancellationAttendanceMessage(classTime,date=selectedAttendanceDate()){
  const record=DATA.attendance.find(a=>{
    if(attendanceDateKey(a.Date)!==date)return false;
    const actual=String(a['Actual Class Time']||'').trim();
    const student=DATA.students.find(s=>String(s['Student ID'])===String(a['Student ID']));
    const normal=String(student?.['Normal Class Time']||'').trim();
    return actual===classTime||(!actual&&normal===classTime);
  });
  if(!record)return '';
  const student=DATA.students.find(s=>String(s['Student ID'])===String(record['Student ID']));
  return String(student?.['Student Name']||'A student');
}
function openClassCancellation(){
  const date=selectedAttendanceDate();
  const cancellations=(DATA.cancellations||[]).filter(c=>attendanceDateKey(c.cancellation_date||c.Date)===date);
  const cancelled=new Set(cancellations.map(c=>String(c.class_time||'').trim()));
  const allCancelled=cancelled.has('10:30 AM')&&cancelled.has('2:00 PM');
  const option=(time,label,desc)=>`<button class="class-cancel-option ${cancelled.has(time)?'selected':''}" type="button" onclick="selectCancellationOption('${time}')"><span class="class-cancel-option-main"><span class="class-cancel-icon ${cancelled.has(time)?'is-cancelled':''}">${cancelled.has(time)?'✓':'×'}</span><span><strong>${label}</strong><small>${desc}</small></span></span><span class="cancel-option-state ${cancelled.has(time)?'is-cancelled':''}">${cancelled.has(time)?'Class Cancelled':'Cancel Class'}</span></button>`;
  const content=`<div class="modal-head class-cancel-head"><div><div class="eyebrow">CLASS MANAGEMENT</div><h3>Class Cancellation</h3><p>Manage cancelled sessions for <strong>${esc(formatDateClient(date))}</strong>.</p></div><button class="modal-close" type="button" onclick="closeModal()" aria-label="Close">×</button></div>
  <div class="modal-body class-cancel-body">
    <div class="class-cancel-intro"><div class="class-cancel-intro-icon">!</div><div><strong>Cancel a session only before attendance is recorded.</strong><span>A cancelled session does not create attendance and does not consume a student's package class.</span></div></div>
    <div class="class-cancel-options">${option('10:30 AM','10:30 AM','Morning session')}${option('2:00 PM','2:00 PM','Afternoon session')}
      <button class="class-cancel-option both-option ${allCancelled?'selected':''}" type="button" onclick="selectCancellationOption('BOTH')"><span class="class-cancel-option-main"><span class="class-cancel-icon ${allCancelled?'is-cancelled':''}">${allCancelled?'✓':'×'}</span><span><strong>Both sessions</strong><small>10:30 AM and 2:00 PM</small></span></span><span class="cancel-option-state ${allCancelled?'is-cancelled':''}">${allCancelled?'Classes Cancelled':'Cancel Both'}</span></button>
    </div>
    <div class="class-cancel-footer"><span><strong>${cancelled.size}</strong> of 2 sessions cancelled</span><button class="secondary" type="button" onclick="closeModal()">Close</button></div>
  </div>`;
  document.getElementById('modalContent').innerHTML=content;
  document.getElementById('modal').classList.add('show');
}
function selectCancellationOption(choice){
  const date=selectedAttendanceDate();
  const cancellations=(DATA.cancellations||[]).filter(c=>attendanceDateKey(c.cancellation_date||c.Date)===date);
  const cancelled=new Set(cancellations.map(c=>String(c.class_time||'').trim()));
  const selected=choice==='BOTH'?['10:30 AM','2:00 PM']:[choice];
  const allSelected=selected.every(t=>cancelled.has(t));
  const restoring=allSelected;
  if(!restoring){
    const blocked=selected.find(time=>cancellationHasAttendance(time,date));
    if(blocked){
      const studentName=cancellationAttendanceMessage(blocked,date);
      document.getElementById('modalContent').innerHTML=`<div class="modal-head class-cancel-head"><div><div class="eyebrow error-eyebrow">CANCELLATION BLOCKED</div><h3>Class cannot be cancelled</h3><p>Attendance has already been recorded for this session.</p></div><button class="modal-close" type="button" onclick="openClassCancellation()" aria-label="Close">×</button></div>
      <div class="modal-body class-cancel-body"><div class="class-cancel-error"><div class="class-cancel-error-icon">!</div><div><strong>${esc(blocked)} session has attendance recorded.</strong><span>Student: <b>${esc(studentName)}</b>. Reset the attendance record first, then try again.</span></div></div><div class="class-cancel-footer"><button class="secondary" type="button" onclick="openClassCancellation()">Back to Sessions</button></div></div>`;
      return;
    }
  }
  const label=choice==='BOTH'?'both class sessions':choice+' class';
  const title=restoring?'Restore Class':'Cancel Class';
  const message=restoring?'Restore '+label+' for '+formatDateClient(date)+'?':'Cancel '+label+' for '+formatDateClient(date)+'?';
  document.getElementById('modalContent').innerHTML=`<div class="modal-head class-cancel-head"><div><div class="eyebrow">${restoring?'RESTORE SESSION':'CONFIRM CANCELLATION'}</div><h3>${title}</h3><p>${esc(formatDateClient(date))}</p></div><button class="modal-close" type="button" onclick="openClassCancellation()" aria-label="Close">×</button></div>
  <div class="modal-body class-cancel-body"><div class="class-cancel-confirm ${restoring?'restore':'danger-confirm'}"><div class="class-cancel-confirm-icon">${restoring?'✓':'!'}</div><div><strong>${esc(message)}</strong><span>${restoring?'The session will return to the normal attendance list.':'No attendance record will be created, and the session will not consume a package class.'}</span></div></div>
  <div class="class-cancel-footer"><button class="secondary" type="button" onclick="openClassCancellation()">Go Back</button><button class="${restoring?'secondary':'danger'} class-cancel-submit" type="button" onclick="applyCancellationSelection('${choice}',${restoring})">${restoring?'Restore Class':'Cancel Class'}</button></div></div>`;
}
async function applyCancellationSelection(choice,restoring){
  const date=selectedAttendanceDate();
  const times=choice==='BOTH'?['10:30 AM','2:00 PM']:[choice];
  if(!restoring){
    const blocked=times.find(time=>cancellationHasAttendance(time,date));
    if(blocked){
      selectCancellationOption(blocked);
      return;
    }
  }
  closeModal();
  for(const time of times){
    if(restoring)await restoreClassCancellation(date,time);
    else if(!await saveClassCancellation(date,time))break;
  }
}

function setStudentView(view){
  studentView=view;
  ['active','archived'].forEach(function(value){
    const control=document.getElementById(value==='active'?'activeStudentsBtn':'archivedStudentsBtn');
    if(control){const selected=value===view;control.classList.toggle('active',selected);control.setAttribute('aria-pressed',String(selected));}
  });
  renderStudents();
}
// UI-only action menu: render above overflowing table containers so the
// last student's menu is never clipped. No student-management action changes.
let studentMenuHost=null;
let studentMenuOpenedAt=0;
function closeStudentActionMenus(){
  document.querySelectorAll('.student-action-menu.show').forEach(function(menu){
    menu.classList.remove('show');
    menu.style.position='';menu.style.left='';menu.style.top='';menu.style.width='';menu.style.maxHeight='';
    menu.style.overflowY='';menu.style.zIndex='';
    const wrap=menu._studentWrap;
    if(wrap&&wrap.isConnected)wrap.appendChild(menu);
    if(menu._studentAnchor&&menu._studentAnchor.isConnected)menu._studentAnchor.setAttribute('aria-expanded','false');
    menu._studentWrap=null;menu._studentAnchor=null;
  });
  studentMenuHost=null;
}
function toggleStudentActionMenu(event,id){
  event.stopPropagation();
  const menu=document.getElementById('studentActionMenu-'+String(id).replace(/[^a-zA-Z0-9_-]/g,'_'));
  if(!menu)return;
  const wasOpen=menu.classList.contains('show');
  closeStudentActionMenus();
  if(wasOpen)return;
  const anchor=event.currentTarget;
  const wrap=anchor.closest('.student-action-wrap');
  menu._studentWrap=wrap;menu._studentAnchor=anchor;
  document.body.appendChild(menu);
  menu.classList.add('show');
  anchor.setAttribute('aria-expanded','true');
  menu.style.position='fixed';menu.style.width='min(260px, calc(100vw - 24px))';
  menu.style.maxHeight='min(300px, calc(100dvh - 30px))';menu.style.overflowY='auto';menu.style.zIndex='20010';
  const rect=anchor.getBoundingClientRect();
  const width=menu.getBoundingClientRect().width;
  const height=menu.getBoundingClientRect().height;
  const left=Math.max(12,Math.min(rect.right-width,window.innerWidth-width-12));
  const below=window.innerHeight-rect.bottom;
  const top=below>=height+12||below>rect.top?Math.min(rect.bottom+9,window.innerHeight-height-12):Math.max(12,rect.top-height-9);
  menu.style.left=left+'px';menu.style.top=top+'px';
  studentMenuHost=menu;
  studentMenuOpenedAt=Date.now();
  if(event.detail===0)menu.querySelector('button')?.focus();
}
function runStudentAction(event,fn,id){event.stopPropagation();closeStudentActionMenus();fn(id)}
document.addEventListener('click',event=>{if(!event.target.closest('.student-action-wrap')&&!event.target.closest('.student-action-menu'))closeStudentActionMenus()});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&studentMenuHost){const anchor=studentMenuHost._studentAnchor;closeStudentActionMenus();anchor?.focus();}});
window.addEventListener('resize',closeStudentActionMenus);
document.addEventListener('scroll',event=>{if(studentMenuHost&&Date.now()-studentMenuOpenedAt>250&&!event.target.closest?.('.student-action-menu'))closeStudentActionMenus()},true);
/* ===== STUDENTS ===== */
function setStudentSort(key){
  if(studentSortKey===key)studentSortDirection=studentSortDirection==='asc'?'desc':'asc';
  else{studentSortKey=key;studentSortDirection='asc';}
  renderStudents();
}
function studentSortValue(student,key,state){
  if(key==='id')return String(student['Student ID']||'').trim();
  if(key==='studentName')return String(student['Student Name']||'').trim();
  if(key==='normalTime'){
    const text=String(student['Normal Class Time']||'').trim().toUpperCase();
    const m=text.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/);
    if(!m)return Number.POSITIVE_INFINITY;
    let hour=Number(m[1]);const minute=Number(m[2]);if(m[3]==='PM'&&hour!==12)hour+=12;if(m[3]==='AM'&&hour===12)hour=0;
    return hour*60+minute;
  }
  if(key==='currentCycle')return Number(state.currentCycle)||0;
  if(key==='classes')return Number(state.progress)||0;
  if(key==='status'){
    const order={'Paid':1,'Almost Due':2,'Payment Due':3};
    return order[state.status]||99;
  }
  if(key==='enrollment'){
    const value=student['Registration Date'];
    const keyValue=attendanceDateKey(value);
    return keyValue?Date.parse(keyValue+'T00:00:00'):0;
  }
  return '';
}
function compareStudentValues(a,b,key,stateA,stateB){
  const av=studentSortValue(a,key,stateA),bv=studentSortValue(b,key,stateB);
  if(typeof av==='number'&&typeof bv==='number')return av-bv;
  return String(av).localeCompare(String(bv),undefined,{numeric:true,sensitivity:'base'});
}
function studentSortIndicator(key){
  if(studentSortKey!==key)return '';
  return studentSortDirection==='asc'?' ↑':' ↓';
}
let teacherReviewRequests=[];let teacherRegistrationRequests=[];

async function loadTeacherReviewRequests(){
  if(currentUserRole!=='teacher')return;
  try{
    const [reviewResult,registrationResult]=await Promise.all([
      supabaseClient.from('student_review_requests').select('*').order('requested_at',{ascending:false}),
      supabaseClient.from('student_registrations').select('registration_id,student_name,parent_name,parent_email,status,submitted_at,preferred_class_time').eq('status','Pending Review').order('submitted_at',{ascending:false})
    ]);
    if(reviewResult.error)throw dbError(reviewResult.error);
    teacherReviewRequests=reviewResult.data||[];
    if(registrationResult.error){
      console.error('Registration attention load failed',registrationResult.error);
      teacherRegistrationRequests=[];
    }else{
      teacherRegistrationRequests=registrationResult.data||[];
    }
    renderTeacherReviewRequestPanel();
    renderHome();
    if(document.getElementById('reviewRequests')?.classList.contains('active'))renderReviewRequests();
  }catch(e){
    console.error('Review requests load failed',e);
  }
}

function reviewRequestStudent(request){
  return DATA.students.find(s=>String(s['Student ID'])===String(request.student_id))||null;
}

function renderTeacherReviewRequestPanel(){
  const panel=document.getElementById('studentReviewRequestPanel');
  if(!panel)return;
  const archivedView=studentView==='archived';
  panel.classList.toggle('hidden',!archivedView);
  if(!archivedView){
    panel.innerHTML='';
    return;
  }
  const pending=teacherReviewRequests.filter(r=>r.status==='Pending');
  panel.innerHTML=`
    <button type="button" class="review-request-panel" onclick="page('reviewRequests')">
      <div class="review-request-panel-icon">↗</div>
      <div class="review-request-panel-copy">
        <div class="eyebrow">REVIEW REQUESTS</div>
        <h3>Archived Student Review Requests</h3>
        <p>${pending.length?pending.length+' request'+(pending.length===1?'':'s')+' waiting for review.':'No pending review requests.'}</p>
      </div>
      <div class="review-request-panel-side"><span class="badge ${pending.length?'almost':'neutral'}">${pending.length}</span><strong>Open →</strong></div>
    </button>`;
}
function renderReviewRequests(){
  const target=document.getElementById('reviewRequestsContent');
  if(!target)return;
  const pending=teacherReviewRequests.filter(r=>r.status==='Pending');
  const history=teacherReviewRequests.filter(r=>r.status!=='Pending');
  const requestRows=teacherReviewRequests.map(r=>{
    const s=reviewRequestStudent(r);
    const statusClass=r.status==='Pending'?'almost':r.status==='Approved'?'paid':'absent';
    return `
      <button type="button" class="review-request-row" onclick="openStudentReviewRequest('${esc(r.request_id)}')">
        <div class="review-request-row-main">
          <strong>${esc(s?.['Student Name']||r.student_id)}</strong>
          <span>${esc(r.student_id)} · ${esc(s?.['Parent / Guardian']||'Parent')} · ${esc(formatDateClient(r.requested_at))}</span>
        </div>
        <span class="badge ${statusClass}">${esc(r.status)}</span>
        <span class="detail-chevron">›</span>
      </button>`;
  }).join('');

  target.innerHTML=`
    <div class="page-intro review-page-intro">
      <div><div class="eyebrow">STUDENT MANAGEMENT</div><h2>Review Requests</h2><p>Review requests from parents of archived students before deciding whether to reactivate the student.</p></div>
      <span class="badge ${pending.length?'almost':'neutral'}">${pending.length} Pending</span>
    </div>
    <div class="panel review-request-list-panel">
      <div class="row"><div><h3>Requests</h3><div class="subtle">Pending requests appear first. Previous decisions remain available for reference.</div></div><span class="badge blue">${teacherReviewRequests.length}</span></div>
      <div class="review-request-list">${requestRows||'<div class="empty">No review requests have been submitted.</div>'}</div>
    </div>`;
}

async function openStudentReviewRequest(requestId){
  const request=teacherReviewRequests.find(r=>String(r.request_id)===String(requestId));
  if(!request)return;
  const s=reviewRequestStudent(request);
  const target=document.getElementById('reviewRequestsContent');
  if(!target||!s)return;

  const sid=String(s['Student ID']);
  const payments=DATA.payments.filter(p=>String(p['Student ID'])===sid).sort((a,b)=>new Date(b['Payment Date'])-new Date(a['Payment Date']));
  const attendance=DATA.attendance.filter(a=>String(a['Student ID'])===sid).sort((a,b)=>attendanceDateKey(b.Date).localeCompare(attendanceDateKey(a.Date)));
  const statusClass=request.status==='Pending'?'almost':request.status==='Approved'?'paid':'absent';

  target.innerHTML=`
    <div class="review-detail-top">
      <button type="button" class="secondary" onclick="renderReviewRequests()">← Back to Requests</button>
      <span class="badge ${statusClass}">${esc(request.status)}</span>
    </div>

    <div class="review-detail-grid">
      <div class="panel">
        <div class="eyebrow">STUDENT DETAILS</div>
        <h2>${esc(s['Student Name'])}</h2>
        <div class="review-detail-fields">
          <div><small>Student ID</small><strong>${esc(s['Student ID'])}</strong></div>
          <div><small>School</small><strong>${esc(s.School||'-')}</strong></div>
          <div><small>Normal Class</small><strong>${esc(s['Normal Class Time']||'-')}</strong></div>
          <div><small>Registration Date</small><strong>${esc(formatDateClient(s['Registration Date']))}</strong></div>
          <div><small>Parent / Guardian</small><strong>${esc(s['Parent / Guardian']||'-')}</strong></div>
          <div><small>WhatsApp</small><strong>${esc(s.WhatsApp||'-')}</strong></div>
        </div>
      </div>

      <div class="panel">
        <div class="eyebrow">REQUEST</div>
        <h2>Parent Review Request</h2>
        <div class="review-request-meta">
          <div><small>Submitted</small><strong>${esc(formatDateClient(request.requested_at))}</strong></div>
          <div><small>Status</small><strong>${esc(request.status)}</strong></div>
        </div>
        <div class="review-request-message">The parent has requested an administrator review of this archived student.</div>
      </div>
    </div>

    <div class="panel review-history-panel">
      <div class="row"><div><div class="eyebrow">PAYMENT HISTORY</div><h3>Previous Payments</h3></div><span class="badge blue">${payments.length}</span></div>
      <div class="review-payment-list">${payments.map(p=>`
        <div class="review-payment-row">
          <div><strong>Cycle ${esc(p['Cycle Number']||'-')}</strong><small>${esc(formatDateClient(p['Payment Date']))} · ${esc(p['Classes Covered']||'No class dates recorded')}</small></div>
          <div><strong>RM${esc(p.Amount||0)}</strong><span class="badge ${String(p.Status||'').toLowerCase()==='paid'?'paid':'absent'}">${esc(p.Status||'')}</span></div>
        </div>`).join('')||'<div class="empty">No payment history recorded.</div>'}</div>
    </div>

    ${request.status==='Pending'?`
      <div class="review-decision-panel">
        <div><div class="eyebrow">ADMINISTRATOR DECISION</div><h3>Choose what should happen to this student</h3><p>The student is currently archived. Activate only after reviewing the student details and history.</p></div>
        <div class="review-decision-actions">
          <button class="primary" onclick="reviewStudentRequest('${esc(request.request_id)}','activate')">Activate Student</button>
          <button class="secondary" onclick="reviewStudentRequest('${esc(request.request_id)}','keep')">Keep Archived</button>
        </div>
      </div>`:`
      <div class="review-decision-result ${request.status==='Approved'?'approved':'kept'}">
        <strong>${request.status==='Approved'?'Student Activated':'Student Remains Archived'}</strong>
        <span>Reviewed ${request.reviewed_at?esc(formatDateClient(request.reviewed_at)):'previously'}.</span>
      </div>`}
  `;
}

async function reviewStudentRequest(requestId,decision){
  const request=teacherReviewRequests.find(r=>String(r.request_id)===String(requestId));
  if(!request||request.status!=='Pending')return;
  const s=reviewRequestStudent(request);
  if(!s)return;

  const decisionLabel=decision==='activate'?'activate this student':'keep this student archived';
  if(!(await appConfirm('Please confirm that you want to '+decisionLabel+'.','Review Request')))return;

  try{
    const user=(await supabaseClient.auth.getUser()).data.user;
    if(!user?.id)throw new Error('Your session has expired. Please sign in again.');

    const activate=decision==='activate';
    const {error:studentError}=await supabaseClient
      .from('students')
      .update({active:activate})
      .eq('student_id',String(s['Student ID']));
    if(studentError)throw dbError(studentError);

    const {data:updated,error:requestError}=await supabaseClient
      .from('student_review_requests')
      .update({
        status:activate?'Approved':'Kept Archived',
        reviewed_at:new Date().toISOString(),
        reviewed_by:user.id
      })
      .eq('request_id',request.request_id)
      .eq('status','Pending')
      .select()
      .single();
    if(requestError)throw dbError(requestError);

    const index=teacherReviewRequests.findIndex(r=>String(r.request_id)===String(requestId));
    if(index>=0)teacherReviewRequests[index]=updated;

    DATA=await loadRemoteData();
    renderStudents();
    renderTeacherReviewRequestPanel();
    renderReviewRequests();
    appNotify(activate?'Student activated successfully.':'Student remains archived.');
  }catch(e){
    appNotify(e.message||'Unable to complete the review.');
  }
}

function renderStudents(){
  closeStudentActionMenus();
  const q=(document.getElementById('studentSearch')?.value||'').toLowerCase();
  const students=DATA.students
    .filter(s=>(studentView==='archived'?String(s.Active||'').toLowerCase()==='no':String(s.Active||'yes').toLowerCase()!=='no'))
    .filter(s=>Object.values(s).some(v=>String(v).toLowerCase().includes(q)));
  const prepared=students.map(s=>({s,state:paymentStateFor(s['Student ID'])}));
  prepared.sort((a,b)=>{
    const result=compareStudentValues(a.s,b.s,studentSortKey,a.state,b.state);
    return studentSortDirection==='asc'?result:-result;
  });
  const rows=prepared.map(({s,state})=>{
    const progress=state.progress;
    const currentCycle=state.currentCycle||1;
    const archived=String(s.Active||'').toLowerCase()==='no';
    const safeId=String(s['Student ID']).replace(/[^a-zA-Z0-9_-]/g,'_');
    const finalAction=archived?'Restore Student':'Archive Student';
    const finalFn=archived?'restoreStudent':'archiveStudent';
    const action=`<div class="student-action-wrap"><button class="student-action-trigger" type="button" aria-label="Actions for ${esc(s['Student Name'])}" aria-haspopup="menu" aria-expanded="false" aria-controls="studentActionMenu-${safeId}" onclick="toggleStudentActionMenu(event,'${esc(s['Student ID'])}')"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg></button><div class="student-action-menu" id="studentActionMenu-${safeId}" role="menu"><button type="button" onclick="runStudentAction(event,editStudent,'${esc(s['Student ID'])}')">Edit Student</button><button type="button" onclick="runStudentAction(event,openTeacherParentPreview,'${esc(s['Student ID'])}')">View Parent Portal</button><button type="button" onclick="runStudentAction(event,generateParentLoginDetails,'${esc(s['Student ID'])}')">Generate Password &amp; Email</button><div class="student-action-divider"></div><button type="button" class="danger" onclick="runStudentAction(event,${finalFn},'${esc(s['Student ID'])}')">${finalAction}</button></div></div>`;
    return `<tr class="clickable" onclick="openStudent('${esc(s['Student ID'])}')"><td><span class="student-id-chip">${esc(s['Student ID'])}</span></td><td><span class="student-name">${esc(s['Student Name'])}</span></td><td>${esc(s['Normal Class Time']||'')}</td><td>${currentCycle}</td><td><span class="student-progress-value">${progress} <span>/ 4</span></span></td><td>${badge(progress,state)}</td><td>${esc(formatDateClient(s['Registration Date']))}</td><td class="student-actions-cell">${action}</td></tr>`;
  }).join('');
  document.getElementById('studentsBody').innerHTML=rows||'<tr><td colspan="8" class="empty">No students match this view. Try another search or filter.</td></tr>';
  const count=document.getElementById('studentDirectoryCount');
  if(count)count.textContent=prepared.length+' '+(prepared.length===1?'student':'students');
  renderTeacherReviewRequestPanel();
  const headers={id:'ID',studentName:'Student',normalTime:'Normal Time',currentCycle:'Current Cycle',classes:'Classes',status:'Status',enrollment:'Enrollment'};
  Object.entries(headers).forEach(([key,label])=>{
    const button=document.querySelector(`#students thead [data-student-sort="${key}"]`);
    if(!button)return;
    button.innerHTML=`${label}<span class="student-sort-indicator">${studentSortIndicator(key)}</span>`;
    button.setAttribute('aria-sort',studentSortKey===key?(studentSortDirection==='asc'?'ascending':'descending'):'none');
  });
}
async function archiveStudent(id){if(!(await appConfirm('Historical attendance, payment and order records will remain preserved.','Archive Student?')))return;try{DATA=await run('archiveStudent',id);renderAll()}catch(e){appNotify(e.message||e)}}
async function restoreStudent(id){try{DATA=await run('restoreStudent',id);renderAll()}catch(e){appNotify(e.message||e)}}
function renderProfile(id){if(document.getElementById('studentProfile').classList.contains('active'))openStudent(id)}
/* ===== PAYMENTS ===== */
function renderPayments(){const active=activeStudents();const states=active.map(s=>({s,state:paymentStateFor(s['Student ID'])}));const due=states.filter(x=>x.state.progress===4&&x.state.status==='Payment Due');const almost=states.filter(x=>x.state.progress===3&&x.state.status==='Almost Due');document.getElementById('payDueCount').textContent=due.length;document.getElementById('payAlmostCount').textContent=almost.length;document.getElementById('payHistoryCount').textContent=DATA.payments.filter(p=>String(p.Status||'').toLowerCase()==='paid').length;document.getElementById('dueBadge').textContent=due.length;document.getElementById('paymentStudentCount').textContent=active.length;document.getElementById('paymentStudents').innerHTML=states.map(({s,state})=>{const cycle=state.currentCycle||1;const amount=state.activePrepaid?'RM50':state.progress===4?'RM50':'-';const action=state.progress===4&&state.status==='Payment Due'?`<button class="primary" onclick="pay('${esc(s['Student ID'])}')">Record Payment</button>`:isNewUnpaidStudent(state)?`<button class="primary" onclick="pay('${esc(s['Student ID'])}')">Record Payment</button>`:'<span class="badge paid">Paid</span>';return `<tr><td><button class="linkbtn" onclick="openStudent('${esc(s['Student ID'])}')">${esc(s['Student Name'])}</button></td><td>${esc(s['Student ID'])}</td><td>${cycle}</td><td>${state.progress} / 4</td><td>${badge(state.progress,state)}</td><td>${amount}</td><td>${esc(state.lastPayment?formatDateClient(state.lastPayment['Payment Date']):'-')}</td><td>${action}</td></tr>`}).join('')||'<tr><td colspan="8" class="empty">No active students.</td></tr>';document.getElementById('paymentsDue').innerHTML=due.map(({s})=>`<div class="pay-row"><div><button class="linkbtn" onclick="openStudent('${esc(s['Student ID'])}')">${esc(s['Student Name'])}</button><div class="subtle">${esc(s['Student ID'])} · 4 / 4 attended</div></div><b>RM50</b><button class="primary" onclick="pay('${esc(s['Student ID'])}')">Record Payment</button></div>`).join('')||'<div class="empty">No payments due.</div>';document.getElementById('paymentsAlmost').innerHTML=almost.map(({s})=>`<div class="pay-row"><div><button class="linkbtn" onclick="openStudent('${esc(s['Student ID'])}')">${esc(s['Student Name'])}</button><div class="subtle">${esc(s['Student ID'])} · 3 / 4 attended</div></div><span class="badge almost">Almost Due</span><button class="secondary" onclick="openStudent('${esc(s['Student ID'])}')">View</button></div>`).join('')||'<div class="empty">No students are almost due.</div>';const paymentHistoryRows=[...DATA.payments].sort((a,b)=>new Date(b['Payment Date'])-new Date(a['Payment Date']));
  window.paymentHistoryRows=paymentHistoryRows;
  const topRows=paymentHistoryRows.slice(0,5);
  document.getElementById('paymentsHistory').innerHTML=topRows.map(paymentHistoryTableRow).join('')||'<tr><td colspan="6" class="empty">No payments recorded.</td></tr>';
  updatePaymentHistoryPanel(paymentHistoryRows)
}

function paymentHistoryCoveredAttendance(payment){
  const sid=String(payment['Student ID']||'');
  const attendance=DATA.attendance
    .filter(a=>String(a['Student ID'])===sid&&String(a.Status||'')==='Present')
    .sort((a,b)=>attendanceDateKey(a.Date).localeCompare(attendanceDateKey(b.Date)));

  const paid=DATA.payments
    .filter(p=>String(p['Student ID'])===sid&&String(p.Status||'').toLowerCase()==='paid')
    .sort((a,b)=>(Number(a['Cycle Number'])||0)-(Number(b['Cycle Number'])||0));

  const paymentIndex=paid.findIndex(p=>String(p['Payment ID']||'')===String(payment['Payment ID']||''));
  if(paymentIndex<0)return [];

  // Payment history follows the same four-class package boundaries as the
  // payment state. Only attendance that already happened is displayed.
  return attendance.slice(paymentIndex*4,paymentIndex*4+4);
}
function paymentHistoryClassMarkup(payment){
  const classes=paymentHistoryCoveredAttendance(payment);
  if(classes.length){
    const chips=classes.map(a=>`<span class="payment-class-chip">${esc(formatDateClient(a.Date))}</span>`).join('');
    return `<div class="payment-class-chips">${chips}</div>`;
  }
  const raw=String(payment['Classes Covered']||'').trim();
  if(raw){
    const chips=raw.split(',').map(x=>x.trim()).filter(Boolean).map(x=>`<span class="payment-class-chip">${esc(x)}</span>`).join('');
    if(chips)return `<div class="payment-class-chips">${chips}</div>`;
  }
  if(String(payment['Payment Type']||'').toLowerCase().includes('first month'))return '<span class="payment-class-first">First Month Fee</span>';
  return '<span class="payment-class-empty">No class dates recorded</span>';
}
function paymentHistoryTableRow(p){
  const sid=String(p['Student ID']||'');
  const st=DATA.students.find(x=>String(x['Student ID'])===sid);
  const status=String(p.Status||'');
  return `<tr><td><button class="linkbtn" onclick="openStudent('${esc(sid)}')">${esc(st?.['Student Name']||sid)}</button></td><td>${esc(p['Cycle Number']||'-')}</td><td>RM${esc(p.Amount||0)}</td><td>${esc(formatDateClient(p['Payment Date']))}</td><td>${status.toLowerCase()==='paid'?'<span class="badge paid">Paid</span>':'<span class="badge absent">'+esc(status||'')+'</span>'}</td><td class="payment-classes-cell">${paymentHistoryClassMarkup(p)}</td></tr>`;
}
function updatePaymentHistoryPanel(rows){
  const count=document.getElementById('paymentHistoryPanelCount');
  if(count)count.textContent=rows.length+' payment'+(rows.length===1?'':'s');
  renderPaymentHistoryPanel(rows);
}
function renderPaymentHistoryPanel(rows){
  const target=document.getElementById('paymentHistoryList');
  if(!target)return;
  const query=String(document.getElementById('paymentHistorySearch')?.value||'').trim().toLowerCase();
  const filtered=rows.filter(p=>{
    const sid=String(p['Student ID']||'').toLowerCase();
    const st=DATA.students.find(x=>String(x['Student ID'])===String(p['Student ID']));
    const name=String(st?.['Student Name']||'').toLowerCase();
    return !query||sid.includes(query)||name.includes(query);
  });
  target.innerHTML=filtered.length?filtered.map(p=>{
    const sid=String(p['Student ID']||'');
    const st=DATA.students.find(x=>String(x['Student ID'])===sid);
    const status=String(p.Status||'');
    return `<button class="payment-history-item" type="button" onclick="openStudent('${esc(sid)}')">
      <div class="payment-history-item-head"><div><strong>${esc(st?.['Student Name']||sid)}</strong><small>${esc(sid)} · Cycle ${esc(p['Cycle Number']||'-')}</small></div><strong>RM${esc(p.Amount||0)}</strong></div>
      <div class="payment-history-item-meta"><span>${esc(formatDateClient(p['Payment Date']))}</span>${status.toLowerCase()==='paid'?'<span class="badge paid">Paid</span>':'<span class="badge absent">'+esc(status||'')+'</span>'}</div>
      <div class="payment-history-item-classes"><span class="payment-history-item-label">Classes Covered</span>${paymentHistoryClassMarkup(p,false)}</div>
    </button>`;
  }).join(''):'<div class="empty">No payment records match your search.</div>';
}
function filterPaymentHistoryPanel(){renderPaymentHistoryPanel(window.paymentHistoryRows||[])}
function openPaymentHistoryPanel(){
  const panel=document.getElementById('paymentHistoryPanel');
  if(!panel)return;
  panel.classList.remove('hidden');
  panel.setAttribute('aria-hidden','false');
  document.body.classList.add('payment-history-open');
  updatePaymentHistoryPanel(window.paymentHistoryRows||[]);
  setTimeout(()=>document.getElementById('paymentHistorySearch')?.focus(),40);
}
function closePaymentHistoryPanel(){
  const panel=document.getElementById('paymentHistoryPanel');
  if(!panel)return;
  panel.classList.add('hidden');
  panel.setAttribute('aria-hidden','true');
  document.body.classList.remove('payment-history-open');
}
async function pay(id){
  const state=paymentStateFor(id);
  const firstPayment=isNewUnpaidStudent(state);
  const message=firstPayment
    ? 'This RM50 payment is the student’s first month fee and registration payment. It will start Cycle 1.'
    : 'This payment will cover the oldest 4 unpaid Present classes.';
  const title=firstPayment?'Confirm First Month Fee · RM50':'Confirm RM50 Payment?';
  if(!(await appConfirm(message,title,'PAYMENT')))return;
  try{DATA=await run('markPaymentReceived',id,50,isoDate(new Date()));renderAll()}
  catch(e){appNotify(e.message||e,'error','Payment Error',{variant:'payment'})}
}
function setOrderTab(product){orderTab=product;selectedOrderIds.clear();document.getElementById('tabSets').classList.toggle('active',product==='Scrabble Set');document.getElementById('tabShirts').classList.toggle('active',product==='T Shirt');document.getElementById('orderTitle').textContent=product==='Scrabble Set'?'Scrabble Sets':'T Shirts';renderOrders()}
function studentName(id){return DATA.students.find(s=>String(s['Student ID'])===String(id))?.['Student Name']||id}
async function changeOrder(id,field,value){try{DATA=await run('updateOrderStatus',id,field,value);renderOrders()}catch(e){appNotify(e.message||e)}}
function editOrder(id){const o=DATA.orders.find(x=>String(x['Order ID'])===String(id));if(!o)return;showOrderForm(o)}
function toggleOrderCustomer(){const other=document.getElementById('oType').value==='other';document.getElementById('studentBox').style.display=other?'none':'block';document.getElementById('otherBox').style.display=other?'block':'none'}
let orderView='active';let currentOrderId='';
let activeOrderActionMenu=null;
let orderActionMenuCloseTimer=null;
let orderActionMenuListenersReady=false;
function setOrderView(view){orderView=view;selectedOrderIds.clear();renderOrders()}
function toggleOrderSelection(id,checked){if(checked)selectedOrderIds.add(String(id));else selectedOrderIds.delete(String(id));updateOrderBulkBar()}
function toggleAllOrders(checked){const q=(document.getElementById('orderSearch')?.value||'').toLowerCase();const visible=DATA.orders.filter(o=>(orderView==='archived'?String(o.Archived||'').toLowerCase()==='yes':String(o.Archived||'no').toLowerCase()!=='yes')).filter(o=>o.Product===orderTab&&Object.values(o).some(v=>String(v).toLowerCase().includes(q)));visible.forEach(o=>checked?selectedOrderIds.add(String(o['Order ID'])):selectedOrderIds.delete(String(o['Order ID'])));renderOrders()}
function updateOrderBulkBar(){
  const count=selectedOrderIds.size;
  const label=document.getElementById('orderSelectedCount');
  const action=document.getElementById('orderBulkAction');
  const deleteButton=document.getElementById('orderBulkDelete');
  const deletable=[...selectedOrderIds].filter(id=>{const order=orderRecord(id);return order&&!isOrderProtectedFromDelete(order)}).length;
  if(label)label.textContent=count?count+' selected':'';
  if(action){action.textContent=orderView==='archived'?'Restore Selected':'Archive Selected';action.disabled=count===0;action.classList.toggle('disabled',count===0)}
  if(deleteButton){deleteButton.disabled=deletable===0;deleteButton.classList.toggle('disabled',deletable===0);deleteButton.title=deletable?deletable+' eligible orders':'No eligible unpaid orders selected';}
}

/* ===== ORDERS ===== */
function isOrderProtectedFromDelete(order){
  const paymentStatus=String(order?.['Payment Status']||'').trim().toLowerCase();
  const proofStatus=String(order?.['Payment Proof Status']||'').trim().toLowerCase();
  return paymentStatus==='paid'||proofStatus==='verified';
}
function ensureOrderActionMenuListeners(){
  if(orderActionMenuListenersReady)return;
  orderActionMenuListenersReady=true;
  document.addEventListener('pointerdown',event=>{
    if(!activeOrderActionMenu)return;
    const {trigger,menu}=activeOrderActionMenu;
    if(!trigger?.contains(event.target)&&!menu?.contains(event.target))closeOrderActionMenu();
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&activeOrderActionMenu){
      const trigger=activeOrderActionMenu.trigger;
      closeOrderActionMenu();
      trigger?.focus?.();
    }
  });
  window.addEventListener('resize',closeOrderActionMenu);
  window.addEventListener('scroll',closeOrderActionMenu,true);
  window.addEventListener('blur',closeOrderActionMenu);
}
function closeOrderActionMenu(){
  if(orderActionMenuCloseTimer){
    clearTimeout(orderActionMenuCloseTimer);
    orderActionMenuCloseTimer=null;
  }
  if(!activeOrderActionMenu)return;
  const current=activeOrderActionMenu;
  activeOrderActionMenu=null;
  current.menu?.remove();
  current.trigger?.setAttribute('aria-expanded','false');
}
function queueCloseOrderActionMenu(){
  if(orderActionMenuCloseTimer)clearTimeout(orderActionMenuCloseTimer);
  orderActionMenuCloseTimer=setTimeout(closeOrderActionMenu,220);
}
function positionOrderActionMenu(){
  if(!activeOrderActionMenu)return;
  const {trigger,menu}=activeOrderActionMenu;
  if(!trigger?.isConnected||!menu?.isConnected){
    closeOrderActionMenu();
    return;
  }
  const rect=trigger.getBoundingClientRect();
  const menuRect=menu.getBoundingClientRect();
  const width=menuRect.width||204;
  const height=menuRect.height||140;
  const left=Math.max(8,Math.min(rect.right-width,window.innerWidth-width-8));
  let top=rect.bottom+6;
  if(top+height>window.innerHeight-8)top=Math.max(8,rect.top-height-6);
  menu.style.left=left+'px';
  menu.style.top=top+'px';
}
function showOrderActionMenu(trigger,orderId,archived,forceOpen=false){
  if(!trigger)return;
  const supportsHover=!!(window.matchMedia&&window.matchMedia('(hover: hover) and (pointer: fine)').matches);
  if(!forceOpen&&!supportsHover)return;
  ensureOrderActionMenuListeners();
  if(orderActionMenuCloseTimer){
    clearTimeout(orderActionMenuCloseTimer);
    orderActionMenuCloseTimer=null;
  }
  if(activeOrderActionMenu?.trigger===trigger&&activeOrderActionMenu.menu?.isConnected){
    positionOrderActionMenu();
    return;
  }
  closeOrderActionMenu();
  const order=orderRecord(orderId);
  if(!order)return;
  const protectedOrder=isOrderProtectedFromDelete(order);
  const menu=document.createElement('div');
  menu.className='order-action-menu';
  menu.setAttribute('role','menu');
  menu.setAttribute('aria-label','Order actions');
  menu.dataset.orderId=String(orderId);
  menu.innerHTML=
    '<button type="button" role="menuitem" data-order-action="view"><span class="order-action-menu-icon">↗</span><span>Manage</span></button>'+
    '<button type="button" role="menuitem" data-order-action="'+(archived?'restore':'archive')+'"><span class="order-action-menu-icon">'+(archived?'↶':'▣')+'</span><span>'+(archived?'Restore Order':'Archive Order')+'</span></button>'+
    '<button type="button" role="menuitem" data-order-action="delete" class="order-action-delete" '+(protectedOrder?'disabled aria-disabled="true" title="Paid orders are protected from deletion"':'')+'><span class="order-action-menu-icon">⌫</span><span>Delete Order</span></button>'+
    (protectedOrder?'<div class="order-action-protected-note">Paid orders are protected. Archive this order instead.</div>':'');
  menu.addEventListener('mouseenter',()=>{
    if(orderActionMenuCloseTimer){
      clearTimeout(orderActionMenuCloseTimer);
      orderActionMenuCloseTimer=null;
    }
  });
  menu.addEventListener('mouseleave',queueCloseOrderActionMenu);
  menu.addEventListener('focusin',()=>{
    if(orderActionMenuCloseTimer){
      clearTimeout(orderActionMenuCloseTimer);
      orderActionMenuCloseTimer=null;
    }
  });
  menu.addEventListener('focusout',event=>{
    if(!menu.contains(event.relatedTarget)&&!trigger.contains(event.relatedTarget))queueCloseOrderActionMenu();
  });
  menu.addEventListener('click',event=>{
    const item=event.target.closest('button[data-order-action]');
    if(!item||item.disabled)return;
    const action=item.dataset.orderAction;
    const selectedId=menu.dataset.orderId;
    closeOrderActionMenu();
    if(action==='view')openOrder(selectedId);
    else if(action==='archive')archiveOrderAction(selectedId);
    else if(action==='restore')restoreOrderAction(selectedId);
    else if(action==='delete')deleteOrderAction(selectedId);
  });
  document.body.appendChild(menu);
  activeOrderActionMenu={trigger,menu};
  trigger.setAttribute('aria-expanded','true');
  positionOrderActionMenu();
}
function renderOrders(){
  const ordersPage=document.getElementById('orders');
  if(ordersPage)ordersPage.classList.toggle('orders-scrabble-view',orderTab!=='T Shirt');
  const q=(document.getElementById('orderSearch')?.value||'').toLowerCase();
  const visible=DATA.orders.filter(o=>(
    orderView==='archived'
      ? String(o.Archived||'').toLowerCase()==='yes'
      : String(o.Archived||'no').toLowerCase()!=='yes'
  ));
  const rows=visible.filter(o=>o.Product===orderTab&&Object.values(o).some(v=>String(v).toLowerCase().includes(q))).sort((a,b)=>new Date(b['Order Date'])-new Date(a['Order Date']));
  const awaiting=visible.filter(o=>String(o['Payment Proof Status']||'')==='Submitted'&&String(o['Payment Status']||'').toLowerCase()!=='paid').length;
  const unpaid=visible.filter(o=>String(o['Payment Status']||'').toLowerCase()!=='paid'&&String(o['Payment Proof Status']||'')!=='Submitted').length;
  const processing=visible.filter(o=>o['Order Status']==='Processing').length;
  const done=visible.filter(o=>o['Order Status']==='Order Done').length;
  const summary=document.getElementById('orderSummaryCards');
  if(summary)summary.innerHTML='<div class="order-stat"><span>AWAITING CONFIRMATION</span><strong>'+awaiting+'</strong></div><div class="order-stat"><span>AWAITING PAYMENT</span><strong>'+unpaid+'</strong></div><div class="order-stat"><span>PROCESSING</span><strong>'+processing+'</strong></div><div class="order-stat"><span>ORDER DONE</span><strong>'+done+'</strong></div>';
  const rowIds=new Set(rows.map(o=>String(o['Order ID'])));
  selectedOrderIds=new Set([...selectedOrderIds].filter(id=>rowIds.has(String(id))));
  const count=document.getElementById('orderCount');
  if(count)count.textContent=rows.length;
  const title=document.getElementById('orderTitle');
  if(title)title.textContent=(orderTab==='T Shirt'?'T Shirts':'Scrabble Sets')+(orderView==='archived'?' · Archived':'');
  const body=document.getElementById('ordersBody');
  if(!body)return;
  const allSelected=rows.length>0&&rows.every(o=>selectedOrderIds.has(String(o['Order ID'])));
  body.innerHTML=rows.map(o=>{
    const archived=String(o.Archived||'').toLowerCase()==='yes';
    const size=orderTab==='T Shirt'?esc(o.Size||''):'-';
    const checked=selectedOrderIds.has(String(o['Order ID']))?'checked':'';
    const orderId=String(o['Order ID']||'');
    const orderIdSafe=esc(orderId);
    return '<tr>'+
      '<td class="order-select-cell" data-label="Select"><input class="order-select" type="checkbox" '+checked+' aria-label="Select order '+orderIdSafe+'" onchange="toggleOrderSelection(\''+orderIdSafe+'\',this.checked)"></td>'+
      '<td class="order-id-cell" data-label="Order ID">'+orderIdSafe+'</td>'+
      '<td data-label="Customer"><b>'+esc(o['Customer Name']||'')+'</b></td>'+
      '<td data-label="Student">'+(o['Student ID']?'<button class="linkbtn" onclick="openStudent(\''+esc(o['Student ID'])+'\')">'+esc(studentName(o['Student ID']))+'</button>':'Non student')+'</td>'+
      '<td class="order-size-column" data-label="Size">'+size+'</td>'+
      '<td data-label="Qty">'+esc(o.Quantity||1)+'</td>'+
      '<td data-label="Total">RM'+esc(o.Total||0)+'</td>'+
      '<td data-label="Order">'+esc(o['Order Status']||'')+'</td>'+
      '<td data-label="Payment">'+esc(String(o['Payment Proof Status']||'')==='Submitted'&&String(o['Payment Status']||'').toLowerCase()!=='paid'?'Awaiting Confirmation':o['Payment Status']||'')+'</td>'+
      '<td data-label="Collection">'+esc(o['Collection Status']||'')+'</td>'+
      '<td data-label="Date">'+esc(formatDateClient(o['Order Date']))+'</td>'+
      '<td class="order-action-cell" data-label="Action"><button type="button" class="secondary order-action-trigger" aria-haspopup="menu" aria-expanded="false" aria-label="Actions for order '+orderIdSafe+'" '+
        'onmouseenter="showOrderActionMenu(this,\''+orderIdSafe+'\','+archived+',false)" onmouseleave="queueCloseOrderActionMenu()" '+
        'onfocus="showOrderActionMenu(this,\''+orderIdSafe+'\','+archived+',true)" onblur="queueCloseOrderActionMenu()" '+
        'onclick="showOrderActionMenu(this,\''+orderIdSafe+'\','+archived+',true)">'+
        '<span>Manage</span><span class="order-action-chevron" aria-hidden="true"></span></button></td>'+
      '</tr>';
  }).join('')||'<tr><td colspan="12" class="empty">No orders in this view.</td></tr>';
  const toolbar=document.querySelector('#orders .toolbar');
  if(toolbar){
    let active=document.getElementById('orderViewActive');
    if(!active){
      active=document.createElement('button');
      active.id='orderViewActive';
      active.className='secondary';
      active.textContent='Active Orders';
      active.onclick=()=>setOrderView('active');
      toolbar.insertBefore(active,toolbar.lastElementChild);
    }
    let archivedBtn=document.getElementById('orderViewArchived');
    if(!archivedBtn){
      archivedBtn=document.createElement('button');
      archivedBtn.id='orderViewArchived';
      archivedBtn.className='secondary';
      archivedBtn.textContent='Archived Orders';
      archivedBtn.onclick=()=>setOrderView('archived');
      toolbar.insertBefore(archivedBtn,toolbar.lastElementChild);
    }
  }
  const selectAll=document.getElementById('orderSelectAll');
  if(selectAll){
    selectAll.checked=allSelected;
    selectAll.indeterminate=rows.length>0&&!allSelected&&rows.some(o=>selectedOrderIds.has(String(o['Order ID'])));
  }
  updateOrderBulkBar();
}
async function bulkArchiveRestoreOrders(){
  const ids=[...selectedOrderIds];if(!ids.length)return;
  const action=orderView==='archived'?'restore':'archive';
  const verb=action==='archive'?'Archive':'Restore';
  const message=action==='archive'?'Archive '+ids.length+' selected order'+(ids.length===1?'':'s')+'?\n\nThe orders will stay in the database and be hidden from the respective Parent Portal.':'Restore '+ids.length+' selected order'+(ids.length===1?'':'s')+'?\n\nThe orders will become visible again in the respective Parent Portal.';
  if(!(await appConfirm(message,verb+' Selected Orders?')))return;
  try{DATA=await run(action==='archive'?'bulkArchiveOrders':'bulkRestoreOrders',ids);selectedOrderIds.clear();renderOrders();}catch(e){appNotify(e.message||e)}
}
async function bulkDeleteSelectedOrders(){
  const selected=[...selectedOrderIds];if(!selected.length)return;
  const eligible=selected.filter(id=>{const order=orderRecord(id);return order&&!isOrderProtectedFromDelete(order)});
  const protectedCount=selected.length-eligible.length;
  if(!eligible.length){appNotify('All selected orders have paid or verified payments. Archive these orders instead.','warning','Deletion Protected');return;}
  const summary='Permanently delete '+eligible.length+' unpaid order'+(eligible.length===1?'':'s')+'?'+(protectedCount?'\n\n'+protectedCount+' paid or verified order'+(protectedCount===1?'':'s')+' will be skipped.':'')+'\n\nDeleted orders and their private payment receipts cannot be recovered.';
  if(!(await appConfirm(summary,'Delete Selected Orders?','PERMANENT ACTION')))return;
  const deleted=[],failed=[];
  for(const id of eligible){try{const result=await run('deleteOrder',id);DATA=result.records;deleted.push(id);}catch(error){failed.push({id,message:error&&error.message?error.message:'Deletion failed'});}}
  selectedOrderIds.clear();renderOrders();
  if(failed.length)appNotify(deleted.length+' order(s) deleted. '+failed.length+' failed: '+failed.map(x=>x.id+': '+x.message).join('; '),'warning','Bulk deletion partially completed',{duration:10000});
  else appNotify(deleted.length+' unpaid order(s) permanently deleted.'+(protectedCount?' '+protectedCount+' protected order(s) skipped.':''),'success','Orders Deleted');
}

function orderRecord(id){return DATA.orders.find(o=>String(o['Order ID'])===String(id))}
function renderOrderDashboard(order){
  const student=order&&order['Student ID']?DATA.students.find(s=>String(s['Student ID'])===String(order['Student ID'])):null;
  const size=order.Product==='T Shirt'?`<div class="order-field"><label>Size</label><input id="dSize" value="${esc(order.Size||'')}"></div>`:''; 
  const proof=String(order['Payment Proof Status']||'Not Submitted');
  const payment=orderPaymentDisplay(order);
  const orderStatus=String(order['Order Status']||'Pending Order');
  const collectionLabel=String(order['Collection Status']||'Not Collected');
  const total=Number(order.Total)||Number(order.Quantity||0)*Number(order['Unit Price']||0);
  const verifiedAt=order['Payment Verified At']?formatDateClient(order['Payment Verified At']):'';
  const statusTone=orderStatus==='Order Done'?'paid':orderStatus==='Processing'?'blue':'neutral';
  const proofBlock=order['Payment Receipt Path']?`<div class="order-proof-panel"><div class="order-panel-head"><div><div class="eyebrow">PAYMENT PROOF</div><h3>${esc(order['Payment Receipt Name']||'Payment receipt')}</h3></div><span class="badge ${proof==='Verified'?'paid':proof==='Rejected'?'absent':'almost'}">${esc(proof)}</span></div><p class="subtle">${verifiedAt?`Verified ${esc(verifiedAt)}`:proof==='Submitted'?'Receipt submitted and waiting for confirmation.':'Payment proof requires review.'}</p><div class="inline-actions order-proof-actions"><button class="secondary" onclick="openOrderReceipt('${esc(order['Order ID'])}')">View Receipt</button>${proof==='Submitted'?`<button class="primary" onclick="verifyOrderPayment('${esc(order['Order ID'])}')">Confirm Payment</button><button class="secondary danger-button" onclick="rejectOrderPayment('${esc(order['Order ID'])}')">Reject Proof</button>`:''}</div>${order['Payment Verification Notes']?`<div class="order-note"><b>Verification note</b><span>${esc(order['Payment Verification Notes'])}</span></div>`:''}</div>`:`<div class="order-proof-panel order-proof-empty"><div class="order-panel-head"><div><div class="eyebrow">PAYMENT PROOF</div><h3>No receipt submitted</h3></div><span class="badge neutral">Not Submitted</span></div><p class="subtle">The customer has not submitted payment proof for this order.</p></div>`;
  const paymentControl=proof==='Submitted'?`<select id="dPaymentStatus" disabled><option selected>Awaiting Confirmation</option></select>`:proof==='Verified'?`<select id="dPaymentStatus" disabled><option selected>Paid</option></select>`:`<select id="dPaymentStatus"><option ${order['Payment Status']==='Unpaid'?'selected':''}>Unpaid</option><option ${order['Payment Status']==='Paid'?'selected':''}>Paid</option></select>`;
  const statusOptions=['Pending Order','Pending Payment','Processing','Order Done'];
  const statusSelect=statusOptions.map(v=>`<option ${orderStatus===v?'selected':''}>${v}</option>`).join('');
  const statusControl=proof==='Submitted'?`<select id="dOrderStatus" disabled><option selected>Awaiting Confirmation</option></select>`:proof==='Rejected'?`<select id="dOrderStatus" disabled><option selected>Pending Payment</option></select>`:`<select id="dOrderStatus">${statusSelect}</select>`;
  document.getElementById('orderDashboardContent').innerHTML=`<div class="order-dashboard-shell">
    <div class="order-dashboard-head panel">
      <div class="order-title-block"><div class="eyebrow">ORDER ${esc(order['Order ID'])}</div><h2>${esc(order['Customer Name']||'Customer')}</h2><p class="subtle">${esc(order.Product||'Order')} <span class="order-dot">•</span> ${esc(formatDateClient(order['Order Date']))}</p></div>
      <div class="order-head-side"><div class="order-total"><small>ORDER TOTAL</small><strong>RM ${total.toFixed(2)}</strong></div><div class="order-head-badges"><span class="badge ${payment.badge}">${esc(payment.label)}</span><span class="badge ${statusTone}">${esc(orderStatus)}</span></div></div>
    </div>
    <div class="order-status-grid">
      <div class="order-status-card"><div class="order-status-icon">₿</div><small>PAYMENT</small><strong>${esc(payment.label)}</strong><span>${proof==='Verified'?'Payment confirmed':proof==='Submitted'?'Receipt awaiting review':'No receipt submitted'}</span></div>
      <div class="order-status-card"><div class="order-status-icon">✓</div><small>ORDER STATUS</small><strong>${esc(orderStatus)}</strong><span>Current processing stage</span></div>
      <div class="order-status-card"><div class="order-status-icon">□</div><small>COLLECTION</small><strong>${esc(collectionLabel)}</strong><span>${collectionLabel==='Collected'?'Order handed over':'Awaiting collection'}</span></div>
      <div class="order-status-card"><div class="order-status-icon">▣</div><small>PAYMENT PROOF</small><strong>${esc(proof)}</strong><span>${verifiedAt?esc(verifiedAt):'Review required'}</span></div>
    </div>
    <div class="order-dashboard-main">
      <div class="order-left-column">
        <div class="panel order-customer-panel"><div class="section-title">Customer Information</div><div class="profile-grid order-customer-grid"><div class="info"><small>Customer Name</small><b>${esc(order['Customer Name']||'')}</b></div><div class="info"><small>Student ID</small><b>${esc(order['Student ID']||'Non student')}</b></div><div class="info"><small>Phone</small><b>${esc(order.Phone||'Not provided')}</b></div><div class="info"><small>Email</small><b>${esc(student?.Email||'-')}</b></div></div></div>
        <div class="panel order-management-panel"><div class="section-title">Order Management</div><p class="section-subtitle">Update the order details and fulfilment status.</p><div class="order-form-grid"><div class="order-field full"><label>Product</label><select id="dProduct"><option ${order.Product==='Scrabble Set'?'selected':''}>Scrabble Set</option><option ${order.Product==='T Shirt'?'selected':''}>T Shirt</option></select></div>${size}<div class="order-field"><label>Quantity</label><input id="dQty" type="number" min="1" value="${esc(order.Quantity||1)}"></div><div class="order-field"><label>Unit Price</label><input id="dPrice" type="number" min="0" step="0.01" value="${esc(order['Unit Price']||0)}"></div><div class="order-field"><label>Order Status</label>${statusControl}</div><div class="order-field"><label>Payment</label>${paymentControl}</div><div class="order-field"><label>Collection Status</label><select id="dCollectionStatus"><option ${collectionLabel==='Not Collected'?'selected':''}>Not Collected</option><option ${collectionLabel==='Collected'?'selected':''}>Collected</option></select></div><div class="order-field"><label>Order Date</label><input id="dDate" type="date" value="${esc(String(order['Order Date']||'').slice(0,10))}"></div><div class="order-field full"><label>Notes</label><textarea id="dNotes" placeholder="Add an internal note about this order...">${esc(order.Notes||'')}</textarea></div></div><div class="order-form-footer"><span>Changes are saved to the order record.</span><button class="primary" onclick="saveOrderDashboard('${esc(order['Order ID'])}')">Save Order</button></div></div>
      </div>
      <div class="order-right-column">${proofBlock}<div class="panel order-summary-panel"><div class="section-title">Order Summary</div><div class="order-summary-row"><span>Product</span><b>${esc(order.Product||'-')}</b></div><div class="order-summary-row"><span>Quantity</span><b>${esc(order.Quantity||1)}</b></div><div class="order-summary-row"><span>Unit Price</span><b>RM ${Number(order['Unit Price']||0).toFixed(2)}</b></div><div class="order-summary-row total"><span>Total</span><strong>RM ${total.toFixed(2)}</strong></div></div></div>
    </div>
  </div>`;
}
async function openOrderReceipt(id){try{await run('openOrderReceipt',id)}catch(e){appNotify(e.message||e)}}
async function verifyOrderPayment(id){const note=await appPrompt('Add an optional note for the payment verification record.','Payment checked in bank account.','Verify Payment','Verification note');if(note===null)return;try{DATA=await run('verifyOrderPaymentProof',id,note);openOrder(id)}catch(e){appNotify(e.message||e)}}
async function rejectOrderPayment(id){const note=await appPrompt('Enter the reason shown in the payment verification record.','Receipt does not match the bank transaction.','Reject Payment Proof','Reason for rejection');if(note===null)return;try{DATA=await run('rejectOrderPaymentProof',id,note);openOrder(id)}catch(e){appNotify(e.message||e)}}
function openOrder(id){const order=orderRecord(id);if(!order)return;currentOrderId=id;page('orderDashboard');renderOrderDashboard(order)}
async function saveOrderDashboard(id){const order=orderRecord(id);if(!order)return;const product=document.getElementById('dProduct').value;const size=document.getElementById('dSize')?.value||'';if(product==='T Shirt'&&!size.trim())return appNotify('T Shirt size is required.');const proof=String(order['Payment Proof Status']||'Not Submitted');const storedPayment=String(order['Payment Status']||'Unpaid');const paymentSelect=document.getElementById('dPaymentStatus');const paymentStatus=proof==='Submitted'?'Unpaid':proof==='Verified'?'Paid':(paymentSelect?.value||storedPayment);const orderStatus=proof==='Submitted'?'Pending Payment':proof==='Rejected'?'Pending Payment':(document.getElementById('dOrderStatus')?.value||order['Order Status']||'Pending Order');try{DATA=await run('saveOrder',{orderId:id,studentId:order['Student ID'],customerName:order['Customer Name'],phone:order.Phone,product,size,quantity:Number(document.getElementById('dQty').value),unitPrice:Number(document.getElementById('dPrice').value),orderStatus,paymentStatus,collectionStatus:document.getElementById('dCollectionStatus').value,orderDate:document.getElementById('dDate').value,notes:document.getElementById('dNotes').value});openOrder(id)}catch(e){appNotify(e.message||e)}}
async function archiveOrderAction(id){
  const order=orderRecord(id);
  if(!order)return;
  if(!(await appConfirm('The order will remain in your database and order history. It will be hidden from the active order list and Parent Portal.','Archive Order?','ORDER ARCHIVE')))return;
  try{
    DATA=await run('archiveOrder',id);
    renderOrders();
    appNotify('The order has been moved to Archived Orders.','success','Order Archived');
  }catch(e){
    appNotify(e.message||e,'error','Archive Failed');
  }
}
async function restoreOrderAction(id){
  try{
    DATA=await run('restoreOrder',id);
    renderOrders();
    appNotify('The order is active again.','success','Order Restored');
  }catch(e){
    appNotify(e.message||e,'error','Restore Failed');
  }
}
async function deleteOrderAction(id){
  const order=orderRecord(id);
  if(!order)return;
  if(isOrderProtectedFromDelete(order)){
    appNotify('This order has a paid or verified payment. Archive the order instead.','warning','Deletion Protected');
    return;
  }
  const customer=String(order['Customer Name']||'this customer');
  const message='Permanently delete order '+String(id)+' for '+customer+'?\n\nThe order record will be removed. Any uploaded payment receipt for this unpaid order will also be removed from private storage. This action cannot be undone.';
  if(!(await appConfirm(message,'Delete Order Permanently?','PERMANENT ACTION')))return;
  try{
    const result=await run('deleteOrder',id);
    DATA=result.records;
    selectedOrderIds.delete(String(id));
    closeOrderActionMenu();
    renderOrders();
    if(result.receiptCleanupWarning){
      appNotify('The order was deleted, but its private receipt file needs administrator cleanup: '+result.receiptCleanupWarning,'warning','Order Deleted With Cleanup Warning',{duration:8000});
    }else{
      appNotify('Order '+String(id)+' was permanently deleted.','success','Order Deleted');
    }
  }catch(e){
    appNotify(e.message||'Unable to delete the order.','error','Delete Failed');
  }
}
function showOrderForm(existing){const students=DATA.students.filter(s=>String(s.Active||'yes').toLowerCase()!=='no').map(s=>`<option value="${esc(s['Student ID'])}" ${existing&&String(existing['Student ID'])===String(s['Student ID'])?'selected':''}>${esc(s['Student Name'])} (${esc(s['Student ID'])})</option>`).join('');const nonStudent=existing&&!existing['Student ID'];showModal(`<h2>${existing?'Edit':'Add'} Order</h2><div class="form"><label>Customer type</label><select id="oType" onchange="toggleOrderCustomer()"><option value="student" ${!nonStudent?'selected':''}>Student</option><option value="other" ${nonStudent?'selected':''}>Non student</option></select><div id="studentBox" style="display:${nonStudent?'none':'block'}"><label>Student</label><select id="oStudent"><option value="">Choose student</option>${students}</select></div><div id="otherBox" style="display:${nonStudent?'block':'none'}"><label>Customer name</label><input id="oName" value="${esc(existing?.['Customer Name']||'')}"><label>Phone</label><input id="oPhone" value="${esc(existing?.Phone||'')}"></div><label>Product</label><select id="oProduct" onchange="toggleOrderProduct()"><option ${orderTab==='Scrabble Set'?'selected':''}>Scrabble Set</option><option ${orderTab==='T Shirt'?'selected':''}>T Shirt</option></select><div id="oSizeBox" style="display:${orderTab==='T Shirt'?'block':'none'}"><label>Size</label><input id="oSize" value="${esc(existing?.Size||'')}"></div><label>Quantity</label><input id="oQty" type="number" min="1" value="${esc(existing?.Quantity||1)}"><label>Unit Price</label><input id="oPrice" type="number" min="0" step="0.01" value="${esc(existing?.['Unit Price']||0)}"><label>Order Status</label><select id="oStatus"><option ${!existing||existing['Order Status']==='Pending Order'?'selected':''}>Pending Order</option><option ${existing?.['Order Status']==='Pending Payment'?'selected':''}>Pending Payment</option><option ${existing?.['Order Status']==='Processing'?'selected':''}>Processing</option><option ${existing?.['Order Status']==='Order Done'?'selected':''}>Order Done</option></select><label>Payment</label><select id="oPayment"><option ${!existing||existing['Payment Status']==='Unpaid'?'selected':''}>Unpaid</option><option ${existing?.['Payment Status']==='Paid'?'selected':''}>Paid</option></select><label>Collection</label><select id="oCollection"><option ${!existing||existing['Collection Status']==='Not Collected'?'selected':''}>Not Collected</option><option ${existing?.['Collection Status']==='Collected'?'selected':''}>Collected</option></select><label>Order Date</label><input id="oDate" type="date" value="${esc(existing?String(existing['Order Date']).slice(0,10):isoDate(new Date()))}"><label>Notes</label><textarea id="oNotes">${esc(existing?.Notes||'')}</textarea><div class="actions"><button class="secondary" onclick="closeModal()">Cancel</button><button class="primary" onclick="saveOrderForm('${esc(existing?.['Order ID']||'')}')">Save</button></div></div>`)}
function toggleOrderProduct(){document.getElementById('oSizeBox').style.display=document.getElementById('oProduct').value==='T Shirt'?'block':'none'}
async function saveOrderForm(orderId){const other=document.getElementById('oType').value==='other';const studentId=other?'':document.getElementById('oStudent').value;const product=document.getElementById('oProduct').value;const size=document.getElementById('oSize')?.value||'';if(!other&&!studentId)return appNotify('Choose a student or select Non student.');if(other&&!document.getElementById('oName').value.trim())return appNotify('Customer name is required.');if(product==='T Shirt'&&!size.trim())return appNotify('T Shirt size is required.');try{DATA=await run('saveOrder',{orderId,studentId,customerName:other?document.getElementById('oName').value:'',phone:other?document.getElementById('oPhone').value:'',product,size,quantity:Number(document.getElementById('oQty').value),unitPrice:Number(document.getElementById('oPrice').value),orderStatus:document.getElementById('oStatus').value,paymentStatus:document.getElementById('oPayment').value,collectionStatus:document.getElementById('oCollection').value,orderDate:document.getElementById('oDate').value,notes:document.getElementById('oNotes').value});closeModal();renderAll()}catch(e){appNotify(e.message||e)}}
function showModal(html){document.getElementById('modalContent').innerHTML=html;document.getElementById('modal').classList.add('show')}
function closeModal(){document.getElementById('modal').classList.remove('show')}
async function syncNow(){try{await refreshOnline(false)}catch(e){}}
async function createBackup(){const button=document.getElementById('backupButton');if(button)button.disabled=true;try{const result=await run('createFullBackup');appNotify('Local backup downloaded: '+result.fileName)}catch(e){appNotify(e.message||e)}finally{if(button)button.disabled=false}}
const backupButton=document.createElement('button');backupButton.id='backupButton';backupButton.className='secondary';backupButton.textContent='Backup & Export';backupButton.onclick=createBackup;document.querySelector('#reports .toolbar')?.appendChild(backupButton);
async function saveAchievementRecord(studentId){const title=document.getElementById('achievementTitle')?.value.trim();if(!title)return appNotify('Achievement title is required.','warning','Achievement');const file=document.getElementById('achievementFile')?.files?.[0]||null;try{DATA=await run('saveAchievement',{studentId,title,category:document.getElementById('achievementCategory')?.value||'Achievement',achievementDate:document.getElementById('achievementDate')?.value||isoDate(new Date()),description:document.getElementById('achievementDescription')?.value||'',file});appNotify('Achievement record saved.','success','Achievement Saved',{variant:'registration'});openStudent(studentId);}catch(e){appNotify(e.message||e,'error','Achievement Not Saved');}}
async function deleteAchievementRecord(id,studentId){if(!(await appConfirm('This achievement record and its attachment will be removed.','Delete Achievement?','ACHIEVEMENT RECORD')))return;try{DATA=await run('deleteAchievement',id);appNotify('Achievement record deleted.','success','Achievement Removed');openStudent(studentId);}catch(e){appNotify(e.message||e,'error','Achievement Not Deleted');}}
async function downloadAchievement(path,fileName='Achievement'){if(!path)return;try{const {data,error}=await supabaseClient.storage.from('student-achievements').createSignedUrl(path,300,{download:fileName});if(error)throw dbError(error);if(!data?.signedUrl)throw new Error('Attachment is unavailable.');window.open(data.signedUrl,'_blank','noopener');}catch(e){appNotify(e.message||e,'error','Download Unavailable');}}
async function voidPaymentAction(paymentId){if(!(await appConfirm('The payment history will remain, while its four attendance records become uncovered.','Void Payment?')))return;try{DATA=await run('voidPayment',paymentId);renderAll()}catch(e){appNotify(e.message||e)}}
let profileReturnPage='students';
function openStudent(id){currentProfileId=String(id);profileReturnPage='students';page('studentProfile');document.getElementById('profileBack').textContent='← Back to Students';document.getElementById('profileBack').onclick=()=>page('students');document.getElementById('profileContent').innerHTML='<div class="panel">Loading student profile...</div>';run('getStudentDetail',String(id)).then(renderProfileData).catch(e=>{document.getElementById('profileContent').innerHTML='<div class="panel"><h3>Unable to load profile</h3><p>'+esc(e.message||e)+'</p></div>'})}
function openStudentFromReport(id){currentProfileId=String(id);profileReturnPage='reports';page('studentProfile');document.getElementById('profileBack').textContent='← Back to Reports';document.getElementById('profileBack').onclick=()=>page('reports');document.getElementById('profileContent').innerHTML='<div class="panel">Loading student profile...</div>';run('getStudentDetail',String(id)).then(renderProfileData).catch(e=>{document.getElementById('profileContent').innerHTML='<div class="panel"><h3>Unable to load profile</h3><p>'+esc(e.message||e)+'</p></div>'})}
function renderProfileData(d){
  const s=d.student||{};
  const attendance=[...(d.attendance||[])].sort((a,b)=>new Date(b.Date)-new Date(a.Date));
  const payments=[...(d.payments||[])].sort((a,b)=>new Date(b['Payment Date'])-new Date(a['Payment Date']));
  const orders=[...(d.orders||[])].sort((a,b)=>new Date(b['Order Date'])-new Date(a['Order Date']));
  const achievements=[...(d.achievements||[])].sort((a,b)=>new Date(b.achievement_date)-new Date(a.achievement_date));
  const present=attendance.filter(a=>a.Status==='Present').length;
  const absent=attendance.filter(a=>a.Status==='Absent').length;
  const paymentState=d.paymentStatus||{};
  const cycle=Number(paymentState.progress ?? 0);
  const status=paymentState.status||statusFor(cycle);
  const currentCycle=Number(paymentState.currentCycle||1);
  const active=String(s.Active||'Yes').toLowerCase()!=='no';
  const commitment=String(s['Commitment Confirmed']||'').toLowerCase()==='yes';
  document.getElementById('profileContent').innerHTML=`
    <div class="profile-hero panel">
      <div class="profile-hero-main">
        <div class="profile-avatar">${esc(String(s['Student Name']||'?').trim().charAt(0).toUpperCase())}</div>
        <div><div class="eyebrow">STUDENT PROFILE · ${esc(s['Student ID']||'')}</div><h2 class="profile-name">${esc(s['Student Name']||'')}</h2><div class="profile-meta">${esc(s.School||'School not recorded')} <span>·</span> ${esc(s['Normal Class Time']||'Class time not set')}</div></div>
      </div>
      <div class="profile-hero-actions">${isNewUnpaidStudent(paymentState)?'<span class="badge new-student">New Student · Payment Due</span>':''}<span class="status-pill ${active?'status-active':'status-archived'}"><span class="status-dot"></span>${active?'Active':'Archived'}</span><button class="primary" onclick="editStudent('${esc(s['Student ID'])}')">Edit Details</button></div>
    </div>

    <div class="profile-kpis">
      <div class="profile-kpi"><span>ATTENDANCE</span><strong>${present}</strong><small>Present records</small></div>
      <div class="profile-kpi"><span>ABSENCES</span><strong>${absent}</strong><small>Absent records</small></div>
      <div class="profile-kpi"><span>PACKAGE</span><strong>${cycle} / 4</strong><small>${esc(status)}</small></div>
      <div class="profile-kpi"><span>ORDERS</span><strong>${orders.length}</strong><small>Linked orders</small></div>
    </div>

    <div class="profile-section-title"><div><div class="eyebrow">RECORD</div><h3>Student Information</h3></div><span class="profile-section-note">ID ${esc(s['Student ID']||'')}</span></div>
    <div class="profile-info-grid">
      <div class="profile-info-card"><span>Student ID</span><strong>${esc(s['Student ID']||'-')}</strong></div>
      <div class="profile-info-card"><span>Student Name</span><strong>${esc(s['Student Name']||'-')}</strong></div>
      <div class="profile-info-card"><span>School</span><strong>${esc(s.School||'-')}</strong></div>
      <div class="profile-info-card"><span>Age</span><strong>${esc(s.Age||'-')}</strong></div>
      <div class="profile-info-card"><span>Scrabble Experience</span><strong>${esc(s['Scrabble Experience']||'-')}</strong></div>
      <div class="profile-info-card"><span>Normal Class</span><strong>${esc(s['Normal Class Time']||'-')}</strong></div>
      <div class="profile-info-card"><span>Registration Date</span><strong>${esc(formatDateClient(s['Registration Date'])||'-')}</strong></div>
      <div class="profile-info-card"><span>Programme Commitment</span><strong class="${commitment?'success':'warning'}">${commitment?'Confirmed':'Not confirmed'}</strong></div>
    </div>

    <div class="profile-section-title"><div><div class="eyebrow">CONTACT</div><h3>Parent / Guardian</h3></div></div>
    <div class="profile-contact-grid">
      <div class="profile-contact-card"><span>Parent / Guardian</span><strong>${esc(s['Parent / Guardian']||'-')}</strong></div>
      <div class="profile-contact-card"><span>WhatsApp</span><strong>${esc(s.WhatsApp||'-')}</strong></div>
      <div class="profile-contact-card"><span>Emergency Contact</span><strong>${esc(s['Emergency Contact']||'-')}</strong></div>
      <div class="profile-contact-card"><span>Email</span><strong>${esc(s.Email||'-')}</strong></div>
    </div>

    <div class="profile-section-title"><div><div class="eyebrow">HISTORY</div><h3>Attendance</h3></div><span class="profile-section-note">${attendance.length} record${attendance.length===1?'':'s'}</span></div>
    <div class="panel profile-table-panel scroll"><table><thead><tr><th>Date</th><th>Normal Class</th><th>Actual Class</th><th>Status</th><th>Notes</th></tr></thead><tbody>${attendance.map(a=>`<tr><td>${esc(formatDateClient(a.Date))}</td><td>${esc(s['Normal Class Time']||'-')}</td><td>${esc(a['Actual Class Time']||'-')}</td><td>${a.Status==='Present'?'<span class="badge present">Present</span>':'<span class="badge absent">Absent</span>'}</td><td>${esc(a.Notes||'')}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No attendance records.</td></tr>'}</tbody></table></div>

        ${renderTeacherAchievementPanel(achievements,s["Student ID"])}

    <div class="profile-section-title"><div><div class="eyebrow">FINANCIAL</div><h3>Payment Cycle</h3></div><span class="profile-section-note">Cycle ${currentCycle}</span></div>
    <div class="profile-payment-card panel"><div class="profile-payment-top"><div><span class="profile-payment-label">Current package progress</span><strong>${cycle} / 4 classes</strong></div><span class="badge ${cycle===4?'absent':cycle===3?'almost':'present'}">${esc(status)}</span></div><div class="profile-progress"><div style="width:${Math.min(100,cycle/4*100)}%"></div></div></div>
    <div class="panel profile-table-panel scroll"><table><thead><tr><th>Payment ID</th><th>Cycle</th><th>Amount</th><th>Payment Date</th><th>Classes Covered</th><th>Status</th><th>Notes</th></tr></thead><tbody>${payments.map(p=>`<tr><td>${esc(p['Payment ID']||'')}</td><td>${esc(p['Cycle Number']||'')}</td><td>RM${esc(p.Amount||0)}</td><td>${esc(formatDateClient(p['Payment Date']))}</td><td>${esc(p['Classes Covered']||'')}</td><td>${String(p.Status||'').toLowerCase()==='paid'?'<span class="badge paid">Paid</span>':'<span class="badge absent">'+esc(p.Status||'')+'</span>'}</td><td>${esc(p.Notes||'')}</td></tr>`).join('')||'<tr><td colspan="7" class="empty">No payment records.</td></tr>'}</tbody></table></div>

    <div class="profile-section-title"><div><div class="eyebrow">ORDERS</div><h3>Linked Orders</h3></div><span class="profile-section-note">${orders.length} order${orders.length===1?'':'s'}</span></div>
    <div class="panel profile-table-panel scroll"><table><thead><tr><th>Order ID</th><th>Product</th><th>Size</th><th>Qty</th><th>Total</th><th>Order Status</th><th>Payment</th><th>Collection</th><th>Date</th></tr></thead><tbody>${orders.map(o=>`<tr><td><button class="linkbtn" onclick="openOrder('${esc(o['Order ID'])}')">${esc(o['Order ID'])}</button></td><td>${esc(o.Product||'')}</td><td>${o.Product==='T Shirt'?esc(o.Size||''):'-'}</td><td>${esc(o.Quantity||1)}</td><td>RM${esc(o.Total||0)}</td><td>${esc(o['Order Status']||'')}</td><td>${esc(String(o['Payment Proof Status']||'')==='Submitted'?'Awaiting Confirmation':o['Payment Status']||'')}</td><td>${esc(o['Collection Status']||'')}</td><td>${esc(formatDateClient(o['Order Date']))}</td></tr>`).join('')||'<tr><td colspan="9" class="empty">No linked orders.</td></tr>'}</tbody></table></div>`;
  decorateSortableTables();
}
/* ===== REPORTS ===== */
function getReportPeriod(){
  const mode=document.getElementById('reportRange')?.value||'month';
  const month=document.getElementById('reportMonth')?.value||`2026-${String(new Date().getMonth()+1).padStart(2,'0')}`;
  const [y,m]=month.split('-').map(Number);
  let start=`${y}-${String(m).padStart(2,'0')}-01`;
  let end=`${y}-${String(m).padStart(2,'0')}-31`;
  if(mode==='lastMonth'){
    const d=new Date(y,m-2,1); const ey=d.getFullYear(),em=d.getMonth()+1;
    start=`${ey}-${String(em).padStart(2,'0')}-01`;
    end=new Date(ey,em,0).toISOString().slice(0,10);
  }else if(mode==='quarter'){
    const qm=Math.floor((m-1)/3)*3+1;
    start=`${y}-${String(qm).padStart(2,'0')}-01`;
    end=new Date(y,qm+2,0).toISOString().slice(0,10);
  }else if(mode==='year'){
    start=`${y}-01-01`; end=`${y}-12-31`;
  }else if(mode==='custom'){
    start=document.getElementById('reportStartDate')?.value||start;
    end=document.getElementById('reportEndDate')?.value||end;
  }else{
    end=new Date(y,m,0).toISOString().slice(0,10);
  }
  if(start>end)[start,end]=[end,start];
  return {mode,month,start,end,label:mode==='custom'?`${start} to ${end}`:mode==='year'?String(y):mode==='quarter'?`Q${Math.floor((m-1)/3)+1} ${y}`:mode==='lastMonth'?new Date(y,m-2,1).toLocaleDateString('en-MY',{month:'long',year:'numeric'}):new Date(y,m-1,1).toLocaleDateString('en-MY',{month:'long',year:'numeric'})};
}
function syncReportPicker(){
  const month=document.getElementById('reportMonth')?.value||'';
  const match=/^(\d{4})-(\d{2})$/.exec(month);
  if(!match)return;
  const year=Number(match[1]), monthNo=Number(match[2]);
  const yearEl=document.getElementById('reportPickerYear');
  if(yearEl)yearEl.textContent=String(year);
  document.querySelectorAll('#reportPickerMonths button[data-month]').forEach(btn=>{
    btn.classList.toggle('selected',Number(btn.dataset.month)===monthNo);
  });
}
function toggleReportPeriodPicker(){
  const picker=document.getElementById('reportPeriodPicker');
  const trigger=document.querySelector('.report-period-trigger');
  if(!picker)return;
  const open=picker.classList.toggle('hidden')===false;
  if(trigger)trigger.setAttribute('aria-expanded',open?'true':'false');
  syncReportPicker();
}
function shiftReportPickerYear(delta){
  const current=document.getElementById('reportMonth')?.value||'';
  const match=/^(\d{4})-(\d{2})$/.exec(current);
  const year=match?Number(match[1]):new Date().getFullYear();
  const monthNo=match?Number(match[2]):new Date().getMonth()+1;
  document.getElementById('reportMonth').value=String(year+delta)+'-'+String(monthNo).padStart(2,'0');
  syncReportPicker();
}
function selectReportPickerMonth(monthNo){
  const year=Number(document.getElementById('reportPickerYear')?.textContent)||new Date().getFullYear();
  document.getElementById('reportRange').value='month';
  document.getElementById('reportMonth').value=String(year)+'-'+String(monthNo).padStart(2,'0');
  const picker=document.getElementById('reportPeriodPicker');
  const trigger=document.querySelector('.report-period-trigger');
  if(picker)picker.classList.add('hidden');
  if(trigger)trigger.setAttribute('aria-expanded','false');
  renderReports();
}
function setReportRange(){
  document.getElementById('reportRange').value='month';
  renderReports();
}
function renderReports(){
  const period=getReportPeriod();
  const {month,start,end}=period;
  document.getElementById('reportMonth').value=month;
  const periodSummary=document.getElementById('reportPeriodSummary');
  if(periodSummary)periodSummary.textContent=period.label;
  syncReportPicker();
  const inRange=value=>{const v=String(value||'').slice(0,10);return v>=start&&v<=end;};
  const active=activeStudents();
  const attendance=DATA.attendance.filter(a=>inRange(a.Date));
  const present=attendance.filter(a=>a.Status==='Present');
  const absent=attendance.filter(a=>a.Status==='Absent');
  const marked=present.length+absent.length;
  const attendanceRate=marked?Math.round(present.length/marked*100):0;
  const payments=DATA.payments.filter(p=>inRange(p['Payment Date']));
  const paidPayments=payments.filter(p=>String(p.Status||'').toLowerCase()==='paid');
  const orders=DATA.orders.filter(o=>inRange(o['Order Date'])&&String(o.Archived||'').toLowerCase()!=='yes');
  const paidAmount=paidPayments.reduce((sum,p)=>sum+(Number(p.Amount)||0),0);
  const orderRevenue=orders.reduce((sum,o)=>sum+(Number(o.Total)||0),0);
  const states=active.map(s=>({s,state:paymentStateFor(s['Student ID'])}));
  const due=states.filter(x=>x.state.status==='Payment Due');
  const almost=states.filter(x=>x.state.status==='Almost Due');
  const lowAttendance=active.filter(s=>{
    const sa=attendance.filter(a=>String(a['Student ID'])===String(s['Student ID']));
    const m=sa.filter(a=>['Present','Absent'].includes(a.Status));
    return m.length>=2&&sa.filter(a=>a.Status==='Present').length/m.length<.75;
  });
  const pendingOrders=orders.filter(o=>['Pending Order','Pending Payment','Processing'].includes(o['Order Status'])).length;
  const completedOrders=orders.filter(o=>o['Order Status']==='Order Done').length;
  const collectedOrders=orders.filter(o=>o['Collection Status']==='Collected').length;
  const classSessions=new Set(attendance.map(a=>String(a.Date||'').slice(0,10)+'|'+String(a['Actual Class Time']||a['Normal Class Time']||''))).size;
  const tournamentResults=0;
  const collectionBase=paidAmount+(due.length*50);
  const collectionRate=collectionBase?Math.round(paidAmount/collectionBase*100):0;
  document.getElementById('rStudents').textContent=active.length;
  document.getElementById('rAttendanceRate').textContent=attendanceRate+'%';
  document.getElementById('rAttendanceDetail').textContent=present.length+' present of '+marked+' marked';
  document.getElementById('rPaymentRevenue').textContent='RM'+paidAmount.toFixed(2);
  document.getElementById('rPayments').textContent=paidPayments.length+' paid payments';
  document.getElementById('rOrderRevenue').textContent='RM'+orderRevenue.toFixed(2);
  document.getElementById('rOrderCount').textContent=orders.length+' active orders';
  document.getElementById('rClassesConducted').textContent=classSessions;
  document.getElementById('rClassesDetail').textContent=classSessions+' class session'+(classSessions===1?'':'s')+' recorded';
  document.getElementById('rTournamentResults').textContent='…';
  document.getElementById('rTournamentDetail').textContent='Loading tournament results';
  refreshTournamentReportCount(start,end);
  document.getElementById('rMonthBadge').textContent=period.label;
  document.getElementById('rPaymentBadge').textContent=due.length+' due';
  document.getElementById('rOrderBadge').textContent=orders.length;
  document.getElementById('rStudentBadge').textContent=active.length;
  const attention=[
    {count:due.length,label:'Payment due',action:"navigateToSection('payments','paymentDueSection')",cls:'danger'},
    {count:almost.length,label:'Almost due',action:"navigateToSection('payments','paymentAlmostSection')",cls:'warning'},
    {count:lowAttendance.length,label:'Low attendance',action:"navigateToSection('attendance','attContent')",cls:'warning'},
    {count:pendingOrders,label:'Pending orders',action:"navigateToSection('orders','orderSummaryCards')",cls:'info'}
  ].filter(x=>x.count>0);
  document.getElementById('rAttentionCount').textContent=attention.reduce((n,x)=>n+x.count,0);
  document.getElementById('rNeedsAttention').innerHTML=attention.length?attention.map(x=>`<button class="attention-card ${x.cls}" onclick="${x.action}"><strong>${x.count}</strong><span>${esc(x.label)}</span><b>View →</b></button>`).join(''):'<div class="attention-clear"><strong>✓</strong><span>Nothing needs attention right now.</span></div>';
  document.getElementById('attendanceSummary').innerHTML=`<div class="report-stat-row"><span>Present</span><strong>${present.length}</strong></div><div class="report-stat-row"><span>Absent</span><strong>${absent.length}</strong></div><div class="report-stat-row"><span>Marked</span><strong>${marked}</strong></div><div class="report-progress"><div style="width:${attendanceRate}%"></div></div><div class="subtle">${attendanceRate}% attendance rate for marked records.</div>`;
  const paymentDueValue=due.length*50;
  document.getElementById('paymentSummary').innerHTML=`<div class="report-stat-row"><span>Paid packages</span><strong>${paidPayments.length}</strong></div><div class="report-stat-row"><span>Collected</span><strong>RM${paidAmount.toFixed(2)}</strong></div><div class="report-stat-row"><span>Current payment due</span><strong>${due.length}</strong></div><div class="report-stat-row"><span>Outstanding value</span><strong>RM${paymentDueValue.toFixed(2)}</strong></div><div class="report-stat-row"><span>Collection rate</span><strong>${collectionRate}%</strong></div><div class="report-stat-row"><span>Almost due</span><strong>${almost.length}</strong></div>`;
  const buckets=[0,0,0,0,0];
  states.forEach(x=>buckets[Math.min(4,Math.max(0,Number(x.state.progress)||0))]++);
  document.getElementById('packageSummary').innerHTML=buckets.map((n,i)=>`<div class="package-bar"><div class="package-label"><span>${i} / 4 classes</span><strong>${n}</strong></div><div class="package-track"><div style="width:${active.length?Math.round(n/active.length*100):0}%"></div></div></div>`).join('');
  const statusCount=status=>orders.filter(o=>o['Order Status']===status).length;
  const orderSets=orders.filter(o=>o.Product==='Scrabble Set').reduce((n,o)=>n+(Number(o.Quantity)||1),0);
  const orderShirts=orders.filter(o=>o.Product==='T Shirt').reduce((n,o)=>n+(Number(o.Quantity)||1),0);
  document.getElementById('orderSummary').innerHTML=`<div class="report-stat-row"><span>Scrabble Sets</span><strong>${orderSets}</strong></div><div class="report-stat-row"><span>T Shirts</span><strong>${orderShirts}</strong></div><div class="report-stat-row"><span>Pending / Processing</span><strong>${pendingOrders}</strong></div><div class="report-stat-row"><span>Completed</span><strong>${completedOrders}</strong></div><div class="report-stat-row"><span>Collected</span><strong>${collectedOrders}</strong></div><div class="report-stat-row"><span>Sales value</span><strong>RM${orderRevenue.toFixed(2)}</strong></div>`;
  document.getElementById('reportSnapshot').innerHTML=`<div class="report-stat-row"><span>Attendance records</span><strong>${attendance.length}</strong></div><div class="report-stat-row"><span>Class sessions</span><strong>${classSessions}</strong></div><div class="report-stat-row"><span>Payment records</span><strong>${payments.length}</strong></div><div class="report-stat-row"><span>Orders placed</span><strong>${orders.length}</strong></div><div class="report-stat-row"><span>Tournament results</span><strong>${tournamentResults}</strong></div><div class="report-stat-row"><span>Students needing payment</span><strong>${due.length}</strong></div>`;
  const studentRows=active.map(s=>{
    const sid=String(s['Student ID']);
    const sa=attendance.filter(a=>String(a['Student ID'])===sid);
    const so=orders.filter(o=>String(o['Student ID'])===sid);
    const state=paymentStateFor(sid);
    const sp=sa.filter(a=>['Present','Absent'].includes(a.Status)).length;
    const sr=sp?Math.round(sa.filter(a=>a.Status==='Present').length/sp*100):0;
    return `<tr class="clickable report-student-row" data-student-name="${esc(String(s['Student Name']).toLowerCase())}" data-student-id="${esc(sid.toLowerCase())}" data-attendance="${sr}" data-payment-status="${esc(state.status)}" onclick="openStudentFromReport('${esc(sid)}')"><td><b>${esc(s['Student Name'])}</b></td><td>${esc(sid)}</td><td>${esc(s['Normal Class Time']||'-')}</td><td><span class="badge present">${sa.filter(a=>a.Status==='Present').length}</span></td><td><span class="badge absent">${sa.filter(a=>a.Status==='Absent').length}</span></td><td><span class="badge ${state.status==='Payment Due'?'absent':state.status==='Almost Due'?'almost':'present'}">${esc(state.status)}</span></td><td>${esc(state.progress)} / 4</td><td>${so.length}</td></tr>`;
  }).join('');
  document.getElementById('reportStudents').innerHTML=studentRows||'<tr><td colspan="8" class="empty">No active students.</td></tr>';

  const shiftMonth=(ym,delta)=>{
    const [y,m]=ym.split('-').map(Number);
    const d=new Date(y,m-1+delta,1);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  };
  const monthLabel=ym=>{
    const [y,m]=ym.split('-').map(Number);
    return new Date(y,m-1,1).toLocaleDateString('en-MY',{month:'short',year:'2-digit'});
  };
  const trendMonths=Array.from({length:6},(_,i)=>shiftMonth('2026-09',i));
  const trend=trendMonths.map(m=>{
    const a=DATA.attendance.filter(x=>String(x.Date||'').slice(0,7)===m);
    const p=a.filter(x=>x.Status==='Present').length;
    const md=a.filter(x=>['Present','Absent'].includes(x.Status)).length;
    const ps=DATA.payments.filter(x=>String(x['Payment Date']||'').slice(0,7)===m&&String(x.Status||'').toLowerCase()==='paid');
    const os=DATA.orders.filter(x=>String(x['Order Date']||'').slice(0,7)===m&&String(x.Archived||'').toLowerCase()!=='yes');
    return {m,p,rate:md?Math.round(p/md*100):0,payment:ps.reduce((n,x)=>n+(Number(x.Amount)||0),0),orders:os.reduce((n,x)=>n+(Number(x.Total)||0),0)};
  });
  const maxMoney=Math.max(1,...trend.map(x=>Math.max(x.payment,x.orders)));
  document.getElementById('reportMonthlyTrend').innerHTML=trend.map(x=>`<div class="trend-row"><div class="trend-label"><strong>${monthLabel(x.m)}</strong><span>${x.rate}% attendance</span></div><div class="trend-bars"><div class="trend-track"><div class="trend-payment" style="width:${Math.round(x.payment/maxMoney*100)}%"></div><div class="trend-orders" style="width:${Math.round(x.orders/maxMoney*100)}%"></div></div><small>RM${x.payment.toFixed(0)} payments · RM${x.orders.toFixed(0)} orders</small></div></div>`).join('')||'<div class="empty">No monthly data.</div>';

  const classTimes=[...new Set(active.map(s=>s['Normal Class Time']).filter(Boolean))];
  document.getElementById('rClassTimeBadge').textContent=classTimes.length+' sections';
  const classRows=classTimes.map(time=>{
    const ids=new Set(active.filter(s=>s['Normal Class Time']===time).map(s=>String(s['Student ID'])));
    const a=attendance.filter(x=>ids.has(String(x['Student ID'])));
    const p=a.filter(x=>x.Status==='Present').length;
    const md=a.filter(x=>['Present','Absent'].includes(x.Status)).length;
    return {time,count:ids.size,p,rate:md?Math.round(p/md*100):0};
  });
  document.getElementById('reportClassTimes').innerHTML=classRows.length?classRows.map(x=>`<div class="report-bar-row"><div class="row"><span>${esc(x.time)}</span><strong>${x.rate}%</strong></div><div class="report-bar-track"><div style="width:${x.rate}%"></div></div><small>${x.p} present · ${x.count} active students</small></div>`).join(''):'<div class="empty">No class sections configured.</div>';

  const growthRows=active.map(s=>{
    const sid=String(s['Student ID']);
    const sa=attendance.filter(a=>String(a['Student ID'])===sid);
    const p=sa.filter(a=>a.Status==='Present').length;
    const ab=sa.filter(a=>a.Status==='Absent').length;
    const md=p+ab;
    return {name:s['Student Name'],sid,p,abs:ab,marked:md,rate:md?Math.round(p/md*100):0};
  }).sort((a,b)=>b.rate-a.rate||b.p-a.p||String(a.name).localeCompare(String(b.name)));
  window.reportAttendanceOverviewRows=growthRows;
  document.getElementById('reportStudentGrowth').innerHTML=growthRows.length?growthRows.slice(0,5).map(x=>`<button class="student-growth-card" onclick="openStudentFromReport('${esc(x.sid)}')"><div class="student-growth-head"><span>${esc(x.name)}</span><strong>${x.rate}%</strong></div><div class="report-bar-track"><div style="width:${x.rate}%"></div></div><small>${x.p} present · ${x.abs} absent · ${x.marked} marked</small></button>`).join(''):'<div class="empty">No active students.</div>';
  updateReportAttendancePanel(growthRows);
}
function updateReportAttendancePanel(rows){
  const count=document.getElementById('reportAttendanceCount');
  const period=document.getElementById('reportAttendancePanelPeriod');
  if(count)count.textContent=rows.length+' student'+(rows.length===1?'':'s');
  if(period)period.textContent=document.getElementById('reportPeriodSummary')?.textContent||'Selected reporting period';
  renderReportAttendanceList(rows);
}
function renderReportAttendanceList(rows){
  const target=document.getElementById('reportAttendanceList');
  if(!target)return;
  const query=String(document.getElementById('reportAttendanceSearch')?.value||'').trim().toLowerCase();
  const filtered=rows.filter(x=>!query||String(x.name).toLowerCase().includes(query)||String(x.sid).toLowerCase().includes(query));
  target.innerHTML=filtered.length?filtered.map(x=>`<button class="report-attendance-item" type="button" onclick="openStudentFromReport('${esc(x.sid)}')"><div class="report-attendance-item-head"><span>${esc(x.name)}</span><strong>${x.rate}%</strong></div><div class="report-bar-track"><div style="width:${x.rate}%"></div></div><small>${x.p} present · ${x.abs} absent · ${x.marked} marked</small></button>`).join(''):'<div class="empty">No students match your search.</div>';
}
function filterReportAttendancePanel(){
  renderReportAttendanceList(window.reportAttendanceOverviewRows||[]);
}
function openReportAttendancePanel(){
  const panel=document.getElementById('reportAttendancePanel');
  if(!panel)return;
  panel.classList.remove('hidden');
  panel.setAttribute('aria-hidden','false');
  document.body.classList.add('report-panel-open');
  updateReportAttendancePanel(window.reportAttendanceOverviewRows||[]);
  setTimeout(()=>document.getElementById('reportAttendanceSearch')?.focus(),40);
}
function closeReportAttendancePanel(){
  const panel=document.getElementById('reportAttendancePanel');
  if(!panel)return;
  panel.classList.add('hidden');
  panel.setAttribute('aria-hidden','true');
  document.body.classList.remove('report-panel-open');
}
async function refreshTournamentReportCount(start,end){
  const valueEl=document.getElementById('rTournamentResults');
  const detailEl=document.getElementById('rTournamentDetail');
  if(!valueEl||!detailEl)return;
  valueEl.textContent='…';
  detailEl.textContent='Loading tournament results';
  try{
    const {data:tournaments,error:tournamentError}=await supabaseClient
      .from('tournaments')
      .select('tournament_id,event_date')
      .gte('event_date',start)
      .lte('event_date',end);
    if(tournamentError)throw tournamentError;
    const ids=(tournaments||[]).map(x=>x.tournament_id).filter(Boolean);
    if(!ids.length){
      valueEl.textContent='0';
      detailEl.textContent='No tournament results in period';
      return;
    }
    const {data:awards,error:awardError}=await supabaseClient
      .from('tournament_awards')
      .select('award_id')
      .in('tournament_id',ids);
    if(awardError)throw awardError;
    const count=(awards||[]).length;
    valueEl.textContent=String(count);
    detailEl.textContent=count+' tournament result'+(count===1?'':'s')+' recorded';
  }catch(error){
    console.warn('Tournament report data is temporarily unavailable:',error);
    valueEl.textContent='0';
    detailEl.textContent='Tournament data unavailable';
  }
}

function filterReportStudents(){
  const query=String(document.getElementById('reportStudentSearch')?.value||'').trim().toLowerCase();
  const filter=document.getElementById('reportPerformanceFilter')?.value||'all';
  document.querySelectorAll('#reportStudents .report-student-row').forEach(row=>{
    const matchesText=!query||row.dataset.studentName.includes(query)||row.dataset.studentId.includes(query);
    const rate=Number(row.dataset.attendance||0);
    const status=row.dataset.paymentStatus||'';
    const matchesFilter=filter==='all'||(filter==='attendance'&&rate>=75)||(filter==='low'&&rate<75)||(filter==='due'&&status==='Payment Due');
    row.style.display=matchesText&&matchesFilter?'':'none';
  });
}

function exportReportCsv(){
  const period=getReportPeriod();
  const {start,end}=period;
  const active=activeStudents();
  const inRange=value=>{const v=String(value||'').slice(0,10);return v>=start&&v<=end;};
  const attendance=DATA.attendance.filter(a=>inRange(a.Date));
  const orders=DATA.orders.filter(o=>inRange(o['Order Date'])&&String(o.Archived||'').toLowerCase()!=='yes');
  const rows=active.map(s=>{
    const sid=String(s['Student ID']);
    const sa=attendance.filter(a=>String(a['Student ID'])===sid);
    const state=paymentStateFor(sid);
    const so=orders.filter(o=>String(o['Student ID'])===sid);
    return [s['Student Name'],sid,s['Normal Class Time']||'',sa.filter(a=>a.Status==='Present').length,sa.filter(a=>a.Status==='Absent').length,state.currentCycle,state.progress+'/4',so.length];
  });
  const csv=[['Student','ID','Normal Time','Present','Absent','Cycle','Package','Orders'],...rows].map(row=>row.map(v=>`"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=`scrabble-report-${start}-to-${end}.csv`;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
}
function printReport(){window.print();}

function showStudentForm(){
  showModal(`<div class="student-form-modal">
    <div class="student-form-header"><div><div class="eyebrow">STUDENT MANAGEMENT</div><h2>Add New Student</h2><p>Create a student record. Only confirm payment if you received RM50.</p></div><button class="modal-close" onclick="closeModal()" aria-label="Close">×</button></div>
    <div class="form-section"><div class="form-section-heading"><span>01</span><div><h3>Student Information</h3><p>Core student details and Scrabble experience.</p></div></div>
      <div class="formgrid"><div><label>Student Name <em>*</em></label><input id="sName" required placeholder="Full name"></div><div><label>School</label><input id="sSchool" placeholder="School name"></div></div>
      <div class="formgrid"><div><label>Age</label><input id="sAge" type="number" min="1" max="18" placeholder="Age"></div><div><label>Scrabble Experience</label><select id="sExperience"><option value="">Choose experience</option><option>Never played before</option><option>Beginner.</option><option>Intermediate.</option></select></div></div>
    </div>
    <div class="form-section"><div class="form-section-heading"><span>02</span><div><h3>Class & Registration</h3><p>Set the student's regular class and registration date.</p></div></div>
      <div class="formgrid"><div><label>Normal Class Time <em>*</em></label><select id="sClass"><option value="">Choose class</option><option>10:30 AM</option><option>2:00 PM</option></select></div><div><label>Registration Date</label><input id="sDate" type="date" value="${isoDate(new Date())}"></div></div>
    </div>
    <div class="form-section"><div class="form-section-heading"><span>03</span><div><h3>Parent / Guardian</h3><p>Primary contact and emergency information.</p></div></div>
      <div class="formgrid"><div><label>Parent / Guardian</label><input id="sParent" placeholder="Parent or guardian name"></div><div><label>Email</label><input id="sEmail" type="email" placeholder="Parent / guardian email"></div></div>
      <div class="formgrid"><div><label>WhatsApp Number</label><input id="sWhatsApp" placeholder="Phone / WhatsApp"></div><div><label>Emergency Contact</label><input id="sEmergency" placeholder="Emergency phone number"></div></div>
    </div>
    <div class="form-section commitment-section"><div class="form-section-heading"><span>04</span><div><h3>Programme Confirmation</h3><p>Record the parent or guardian's programme commitment.</p></div></div><label class="commitment-check"><input id="sCommitment" type="checkbox"><span>Parent / guardian confirms the programme attendance, limited seating and photo use commitments.</span></label></div>
    <div class="form-section"><label class="commitment-check"><input type="checkbox" id="sPaid"><span>I received RM50 for the first four classes on the registration date.</span></label>
    <p class="subtle">Leave unchecked if the parent still needs to pay.</p><p id="sWarning" role="status"></p></div>
    <div class="form-actions"><button class="secondary" onclick="closeModal()">Cancel</button><button id="sCreate" class="primary" onclick="saveStudentForm()">Create Student</button></div>
  </div>`);
  for(const key of ['sName','sEmail','sWhatsApp'])document.getElementById(key).oninput=()=>{
    const m=window.academyMatches?.({student_name:document.getElementById('sName').value,parent_email:document.getElementById('sEmail').value,parent_whatsapp:document.getElementById('sWhatsApp').value})||[];
    document.getElementById('sWarning').textContent=m.length?'Check existing students first — '+m.map(x=>x['Student ID']+' · '+x['Student Name']).join(', '):'';
  };
}

async function saveStudentForm(){
  const record={studentName:document.getElementById('sName').value,school:document.getElementById('sSchool').value,age:document.getElementById('sAge').value,experience:document.getElementById('sExperience').value,parentGuardian:document.getElementById('sParent').value,whatsapp:document.getElementById('sWhatsApp').value,emergency:document.getElementById('sEmergency').value,normalClassTime:document.getElementById('sClass').value,email:document.getElementById('sEmail').value,registrationDate:document.getElementById('sDate').value,commitment:document.getElementById('sCommitment').checked};
  if(!String(record.studentName).trim())return appNotify('Student name is required.');
  if(!record.normalClassTime)return appNotify('Choose the normal class time.');
  const button=document.getElementById('sCreate');
  if(button.disabled||!['sEmail','sAge','sDate'].every(k=>document.getElementById(k).reportValidity()))return;
  if(document.getElementById('sWarning').textContent && !await appConfirm(document.getElementById('sWarning').textContent+'. Is this a different child?','Possible duplicate'))return;
  record.paid=document.getElementById('sPaid').checked;
  button.disabled=true;
  try{
    if(record.email.trim()){
      const {data,error}=await supabaseClient.from('parent_accounts').select('user_id,email,parent_name').eq('active',true);
      if(error)throw error;
      const matches=data.filter(a=>a.email?.trim().toLowerCase()===record.email.trim().toLowerCase());
      if(matches.length===1){
        const a=matches[0];
        if(!await appConfirm('Link '+record.studentName+' to '+a.parent_name+' ('+a.email+')? This gives that account access to this student. Cancel to check or change the email.','Confirm parent account'))return;
        record.link=a.user_id;
      }
    }
    const sid=await run('saveStudent',record);
    closeModal();appNotify(sid+' saved. '+(record.paid?'RM50 recorded.':'First payment due.')+(record.link?' Parent linked.':' No parent account linked.'),'success');
    try{await refreshOnline(true);page('students');}catch{appNotify('Student saved. Refresh before making any other changes.');}
  }catch(e){appNotify(e.message||'Check the student list before trying again.');}finally{button.disabled=false;}
}
function editStudent(id){
  const s=DATA.students.find(x=>String(x['Student ID'])===String(id));
  if(!s)return appNotify('Student not found.');
  const active=String(s.Active||'Yes').toLowerCase()!=='no';
  showModal(`<div class="student-form-modal edit-student-modal">
    <div class="student-form-header"><div><div class="eyebrow">STUDENT RECORD · ${esc(s['Student ID'])}</div><h2>Edit Student Details</h2><p>Update selected information for this existing student record.</p></div><button class="modal-close" onclick="closeModal()" aria-label="Close">×</button></div>
    <div class="edit-identity-strip"><div><span>Student ID</span><strong>${esc(s['Student ID'])}</strong></div><div><span>Record status</span><strong class="${active?'success':'danger-text'}">${active?'Active':'Archived'}</strong></div><div><span>Registered</span><strong>${esc(formatDateClient(s['Registration Date'])||'-')}</strong></div></div>
    <div class="form-section"><div class="form-section-heading"><span>01</span><div><h3>Student Details</h3><p>Identity and programme information.</p></div></div>
      <div class="formgrid"><div><label>Student Name <em>*</em></label><input id="eName" required value="${esc(s['Student Name']||'')}"></div><div><label>School</label><input id="eSchool" value="${esc(s.School||'')}"></div></div>
      <div class="formgrid"><div><label>Age</label><input id="eAge" type="number" min="1" max="18" value="${esc(s.Age||'')}"></div><div><label>Scrabble Experience</label><select id="eExperience"><option value="">Choose experience</option><option ${s['Scrabble Experience']==='Never played before'?'selected':''}>Never played before</option><option ${s['Scrabble Experience']==='Beginner.'?'selected':''}>Beginner.</option><option ${s['Scrabble Experience']==='Intermediate.'?'selected':''}>Intermediate.</option></select></div></div>
    </div>
    <div class="form-section"><div class="form-section-heading"><span>02</span><div><h3>Class Placement</h3><p>Manage the student's regular class assignment.</p></div></div>
      <div class="formgrid"><div><label>Normal Class Time <em>*</em></label><select id="eClass"><option ${s['Normal Class Time']==='10:30 AM'?'selected':''}>10:30 AM</option><option ${s['Normal Class Time']==='2:00 PM'?'selected':''}>2:00 PM</option></select></div><div><label>Registration Date</label><input id="eDate" type="date" value="${esc(String(s['Registration Date']||'').slice(0,10))}"></div></div>
    </div>
    <div class="form-section"><div class="form-section-heading"><span>03</span><div><h3>Parent / Guardian</h3><p>Keep contact details current for programme communication.</p></div></div>
      <div class="formgrid"><div><label>Parent / Guardian</label><input id="eParent" value="${esc(s['Parent / Guardian']||'')}"></div><div><label>Email</label><input id="eEmail" type="email" value="${esc(s.Email||'')}"></div></div>
      <div class="formgrid"><div><label>WhatsApp Number</label><input id="eWhatsApp" value="${esc(s.WhatsApp||'')}"></div><div><label>Emergency Contact</label><input id="eEmergency" value="${esc(s['Emergency Contact']||'')}"></div></div>
    </div>
    <div class="form-section commitment-section"><div class="form-section-heading"><span>04</span><div><h3>Programme Confirmation</h3><p>Review the recorded parent or guardian commitment.</p></div></div><label class="commitment-check"><input id="eCommitment" type="checkbox" ${String(s['Commitment Confirmed']||'').toLowerCase()==='yes'?'checked':''}><span>Parent / guardian confirms the programme attendance, limited seating and photo use commitments.</span></label></div>
    <div class="form-actions"><button class="secondary" onclick="closeModal()">Cancel</button><button class="primary" onclick="saveEditStudentForm('${esc(s['Student ID'])}')">Save Changes</button></div>
  </div>`);
}

async function saveEditStudentForm(id){
  const record={studentId:id,studentName:document.getElementById('eName').value,school:document.getElementById('eSchool').value,age:document.getElementById('eAge').value,experience:document.getElementById('eExperience').value,parentGuardian:document.getElementById('eParent').value,whatsapp:document.getElementById('eWhatsApp').value,emergency:document.getElementById('eEmergency').value,normalClassTime:document.getElementById('eClass').value,email:document.getElementById('eEmail').value,registrationDate:document.getElementById('eDate').value,commitment:document.getElementById('eCommitment').checked};
  if(!String(record.studentName).trim())return appNotify('Student name is required.');
  if(!record.normalClassTime)return appNotify('Choose the normal class time.');
  try{DATA=await run('updateStudent',record);closeModal();renderAll();if(document.getElementById('studentProfile')?.classList.contains('active'))openStudent(id);appNotify('Student information updated successfully.');}catch(e){appNotify(e.message||e)}
}
