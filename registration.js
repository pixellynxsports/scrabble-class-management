/* New student registration workflow */
(function(){
  const ready=()=>window.supabase&&window.SUPABASE_URL&&window.SUPABASE_PUBLISHABLE_KEY;
  let client=null;
  function db(){
    // Share the authenticated application client instead of creating a second auth listener.
    if(typeof supabaseClient !== 'undefined' && supabaseClient) return supabaseClient;
    if(!client){if(!ready())throw new Error('Supabase configuration is not ready.');client=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_PUBLISHABLE_KEY);}
    return client;
  }
  const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  function ensureModal(){
    let m=document.getElementById('registrationModal'); if(m)return m;
    m=document.createElement('div');m.id='registrationModal';m.className='registration-modal hidden';m.innerHTML=`<div class="registration-backdrop" data-close-registration></div><div class="registration-card"><div class="registration-header"><div><div class="eyebrow">BANTING SCRABBLE ACADEMY</div><h2 id="registrationTitle">Register New Student</h2><p id="registrationSubtitle" class="subtle">Choose how you want to register.</p></div><button class="modal-close" type="button" data-close-registration aria-label="Close">×</button></div><div id="registrationBody"></div></div>`;
    document.body.appendChild(m);m.querySelectorAll('[data-close-registration]').forEach(x=>x.addEventListener('click',close));return m;
  }
  function close(){document.getElementById('registrationModal')?.classList.add('hidden');}
  function open(){const m=ensureModal();document.getElementById('registrationTitle').textContent='Register New Student';document.getElementById('registrationSubtitle').textContent='Choose how you want to register.';document.getElementById('registrationBody').innerHTML=`<div class="registration-choice-grid"><button type="button" class="registration-choice" id="regNew"><span class="registration-choice-icon">+</span><strong>New Parent</strong><small>I do not have a Parent Portal account.</small></button><button type="button" class="registration-choice" id="regExisting"><span class="registration-choice-icon">↗</span><strong>Existing Parent</strong><small>I already have a Parent Portal account.</small></button></div>`;m.classList.remove('hidden');document.getElementById('regNew').onclick=()=>newParent();document.getElementById('regExisting').onclick=()=>existingParent();}
  function newParent(){const m=ensureModal();document.getElementById('registrationTitle').textContent='New Parent Registration';document.getElementById('registrationSubtitle').textContent='Create your Parent Portal account and register your student.';document.getElementById('registrationBody').innerHTML=`<form id="newParentForm" class="registration-form"><div class="registration-form-section"><div class="eyebrow">01 · PARENT ACCOUNT</div><div class="formgrid"><div><label>Parent / Guardian Name <em>*</em></label><input id="regParentName" required></div><div><label>Email <em>*</em></label><input id="regParentEmail" type="email" required></div></div><div class="formgrid"><div><label>WhatsApp Number</label><input id="regWhatsApp"></div><div><label>Emergency Contact</label><input id="regEmergency"></div></div><div class="formgrid"><div><label>Create Password <em>*</em></label><input id="regPassword" type="password" autocomplete="new-password" required></div><div><label>Confirm Password <em>*</em></label><input id="regPassword2" type="password" autocomplete="new-password" required></div></div><div class="subtle">At least 8 characters with uppercase, lowercase and a number.</div></div><div class="registration-form-section"><div class="eyebrow">02 · STUDENT</div><div class="formgrid"><div><label>Student Name <em>*</em></label><input id="regStudentName" required></div><div><label>School</label><input id="regSchool"></div></div><div class="formgrid"><div><label>Age</label><input id="regAge" type="number" min="1" max="18"></div><div><label>Scrabble Experience</label><select id="regExperience"><option value="">Choose experience</option><option>Never played before</option><option>Beginner.</option><option>Intermediate.</option></select></div></div><div><label>Preferred Class <em>*</em></label><select id="regClass" required><option value="">Choose class</option><option>10:30 AM</option><option>2:00 PM</option></select></div></div><label class="commitment-check"><input id="regDeclaration" type="checkbox" required><span>I confirm the information provided is correct and agree to teacher review.</span></label><div id="registrationMessage" class="subtle"></div><div class="form-actions"><button type="button" class="secondary" id="regBack">Back</button><button type="submit" class="primary">Submit Registration</button></div></form>`;document.getElementById('regBack').onclick=open;document.getElementById('newParentForm').onsubmit=submitNew;}
  // Open the real existing-parent registration, reusing the signed-in account.
  // Teacher preview is a read-only representation of a parent: never permit submission.
  async function existingParent(){
    if(typeof teacherPreviewMode !== 'undefined' && teacherPreviewMode){
      appNotify('Teacher preview is read only. Sign in as the parent to add a child.');
      return;
    }
    const trigger=document.querySelector('#parentRegistrationEntry');
    if(trigger){trigger.disabled=true;trigger.setAttribute('aria-busy','true');}
    try{
      const c=db();
      const {data, error:userError}=await c.auth.getUser();
      if(userError) throw userError;
      if(!data?.user){
        appNotify('Please sign in to your Parent Portal account to register another child.');
        return;
      }
      const {data:a,error}=await c.from('parent_accounts')
        .select('user_id,parent_name,email,whatsapp,active')
        .eq('user_id',data.user.id).maybeSingle();
      if(error)throw error;
      if(!a||a.active===false){
        appNotify('An active Parent Portal account is required to register another child.');
        return;
      }
      showExisting(a);
    }catch(error){
      appNotify(error?.message||'Unable to open the registration. Please try again.');
    }finally{
      if(trigger){trigger.disabled=false;trigger.removeAttribute('aria-busy');}
    }
  }
  function showExisting(a){
    const m=ensureModal();
    document.getElementById('registrationTitle').textContent='Register Another Child';
    document.getElementById('registrationSubtitle').textContent='The student will be linked to your existing Parent Portal account after teacher approval.';
    const name=esc(a.parent_name||'Parent');
    const email=esc(a.email||'');
    const whatsapp=esc(a.whatsapp||'Not provided');
    document.getElementById('registrationBody').innerHTML=`
      <form id="existingParentForm" class="registration-form ph13-registration-form">
        <div class="registration-form-section ph13-account-section">
          <div class="eyebrow">01 · EXISTING PARENT ACCOUNT</div>
          <p class="ph13-help">Your current account will be used. There is no new password or account registration.</p>
          <div class="ph13-parent-facts">
            <div><small>Parent / Guardian</small><strong>${name}</strong></div>
            <div><small>Account email</small><strong>${email}</strong></div>
            <div><small>WhatsApp</small><strong>${whatsapp}</strong></div>
          </div>
        </div>
        <div class="registration-form-section">
          <div class="eyebrow">02 · NEW STUDENT INFORMATION</div>
          <div class="formgrid">
            <div><label for="regStudentName">Student Name <em>*</em></label><input id="regStudentName" name="student_name" maxlength="150" autocomplete="off" required></div>
            <div><label for="regSchool">School</label><input id="regSchool" name="school" maxlength="180"></div>
          </div>
          <div class="formgrid">
            <div><label for="regAge">Age</label><input id="regAge" name="age" type="number" min="1" max="18"></div>
            <div><label for="regExperience">Scrabble Experience</label><select id="regExperience" name="experience"><option value="">Choose experience</option><option>Never played before</option><option>Beginner.</option><option>Intermediate.</option></select></div>
          </div>
          <div class="formgrid">
            <div><label for="regClass">Preferred Class <em>*</em></label><select id="regClass" name="class_time" required><option value="">Choose class</option><option>10:30 AM</option><option>2:00 PM</option></select></div>
            <div><label for="regEmergency">Emergency Contact (optional)</label><input id="regEmergency" name="emergency_contact" autocomplete="tel" inputmode="tel" maxlength="80" placeholder="Phone number or contact details"></div>
          </div>
        </div>
        <label class="commitment-check"><input id="regDeclaration" type="checkbox" required><span>I confirm the information provided is correct and agree to teacher review.</span></label>
        <p class="ph13-help">The student will appear in your portal only after the teacher approves this application. A Student ID is assigned after approval.</p>
        <div id="registrationMessage" class="subtle ph13-registration-message" role="status" aria-live="polite"></div>
        <div class="form-actions"><button type="button" class="secondary" id="regBack">Cancel</button><button type="submit" class="primary" id="regSubmitExisting">Submit Registration</button></div>
      </form>`;
    m.classList.remove('hidden');
    document.getElementById('regBack').onclick=close;
    document.getElementById('existingParentForm').onsubmit=e=>submitExisting(e,a);
    document.getElementById('regStudentName').focus();
  }
  async function invoke(body){
    const {data,error}=await db().functions.invoke('submit-student-registration',{body});
    if(error){
      // Surface validation/session errors returned by the existing Edge Function,
      // rather than a generic "non-2xx" message. Never log or display credentials.
      let reason=data?.error;
      if(!reason && error.context && typeof error.context.json==='function'){
        try{const detail=await error.context.json();reason=detail?.error;}catch(_error){}
      }
      throw new Error(reason||error.message||'Unable to submit registration.');
    }
    if(!data?.success)throw new Error(data?.error||'Unable to submit registration.');
    return data;
  }
  function valid(p){return p.length>=8&&/[A-Z]/.test(p)&&/[a-z]/.test(p)&&/[0-9]/.test(p);}
  async function submitNew(e){e.preventDefault();const msg=document.getElementById('registrationMessage'),p=document.getElementById('regPassword').value,p2=document.getElementById('regPassword2').value;if(!valid(p)){msg.textContent='Use at least 8 characters with uppercase, lowercase and a number.';return}if(p!==p2){msg.textContent='The passwords do not match.';return}msg.textContent='Submitting registration...';try{const d=await invoke({registration_type:'new_parent',parent_name:regParentName.value.trim(),parent_email:regParentEmail.value.trim(),parent_whatsapp:regWhatsApp.value.trim(),emergency_contact:regEmergency.value.trim(),student_name:regStudentName.value.trim(),school:regSchool.value.trim(),age:regAge.value||null,scrabble_experience:regExperience.value,preferred_class_time:regClass.value,password:p});document.getElementById('registrationTitle').textContent='Registration Submitted';document.getElementById('registrationSubtitle').textContent='Pending teacher review';document.getElementById('registrationBody').innerHTML=`<div class="registration-success"><div class="registration-success-icon">✓</div><h3>Registration received</h3><p>Your registration is waiting for teacher approval.</p><p class="subtle">Registration ID: ${esc(d.registration_id)}</p><button type="button" class="primary" id="regDone">Done</button></div>`;document.getElementById('regDone').onclick=close;}catch(err){msg.textContent=err.message||'Unable to submit registration.';}}
  let existingSubmitBusy=false;
  async function submitExisting(e,a){
    e.preventDefault();
    if(existingSubmitBusy || (typeof teacherPreviewMode !== 'undefined' && teacherPreviewMode))return;
    const form=e.currentTarget;
    if(!form.reportValidity())return;
    const msg=document.getElementById('registrationMessage');
    const submit=document.getElementById('regSubmitExisting');
    existingSubmitBusy=true;
    if(submit){submit.disabled=true;submit.textContent='Submitting...';submit.setAttribute('aria-busy','true');}
    if(msg)msg.textContent='Submitting registration for teacher review...';
    try{
      const d=await invoke({
        registration_type:'existing_parent',
        parent_name:a.parent_name,
        parent_email:a.email,
        parent_whatsapp:a.whatsapp||'',
        emergency_contact:document.getElementById('regEmergency').value.trim(),
        student_name:document.getElementById('regStudentName').value.trim(),
        school:document.getElementById('regSchool').value.trim(),
        age:document.getElementById('regAge').value||null,
        scrabble_experience:document.getElementById('regExperience').value,
        preferred_class_time:document.getElementById('regClass').value
      });
      document.getElementById('registrationTitle').textContent='Registration Submitted';
      document.getElementById('registrationSubtitle').textContent='Pending teacher review';
      document.getElementById('registrationBody').innerHTML=`<div class="registration-success ph13-registration-success"><div class="registration-success-icon" aria-hidden="true">✓</div><h3>Student registration received</h3><p>Your child’s application is pending teacher review.</p><p class="subtle">After approval, the new child will be linked to your current Parent Portal account.</p><p class="subtle">Registration ID: ${esc(d.registration_id)}</p><button type="button" class="primary" id="regDone">Done</button></div>`;
      document.getElementById('regDone').onclick=close;
    }catch(err){
      if(msg)msg.textContent=err?.message||'Unable to submit registration. Please try again.';
    }finally{
      existingSubmitBusy=false;
      if(submit){submit.disabled=false;submit.textContent='Submit Registration';submit.removeAttribute('aria-busy');}
    }
  }
  async function loadTeacher(){const nav=[...document.querySelectorAll('.side .nav')].find(x=>x.id==='teacherRegistrationEntry');document.querySelectorAll('.side .nav').forEach(x=>x.classList.remove('active'));nav?.classList.add('active');const c=db();const{data:u}=await c.auth.getUser();if(!u.user){appNotify('Please sign in first.');return}const{data:a}=await c.from('parent_accounts').select('user_id').eq('user_id',u.user.id).maybeSingle();if(a){appNotify('Parent accounts cannot review registrations.');return}let page=document.getElementById('registrationReviewPage');if(!page){page=document.createElement('section');page.id='registrationReviewPage';page.className='page registration-review-page';page.innerHTML=`<div class="page-intro"><div><div class="eyebrow">REGISTRATION REVIEW</div><h2>New Registrations</h2><p>Review new student applications before adding them to the active class records.</p></div><button class="secondary" id="regRefresh">Refresh</button></div><div class="registration-filter"><button class="secondary active" data-status="Pending Review">Pending Review</button><button class="secondary" data-status="Approved">Approved</button><button class="secondary" data-status="Rejected">Rejected</button></div><div id="registrationReviewList"></div>`;document.querySelector('.main')?.appendChild(page);page.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>renderTeacher(b.dataset.status));document.getElementById('regRefresh').onclick=()=>renderTeacher('Pending Review');}document.querySelectorAll('.page').forEach(x=>x.classList.remove('active'));page.classList.add('active');document.getElementById('title').textContent='New Registrations';await renderTeacher('Pending Review');}
  async function renderTeacher(status){document.querySelectorAll('#registrationReviewPage [data-status]').forEach(b=>b.classList.toggle('active',b.dataset.status===status));const box=document.getElementById('registrationReviewList');if(!box)return;box.innerHTML='<div class="panel"><div class="empty">Loading registrations...</div></div>';const{data,error}=await db().from('student_registrations').select('*').eq('status',status).order('submitted_at',{ascending:false});if(error){box.innerHTML=`<div class="panel"><div class="empty">${esc(error.message)}</div></div>`;return}if(!data?.length){box.innerHTML='<div class="panel"><div class="empty">No registrations in this section.</div></div>';return}box.innerHTML=data.map(r=>`<div class="registration-review-card"><div class="registration-card-top"><div><div class="eyebrow">${esc(r.registration_type==='new_parent'?'NEW PARENT':'EXISTING PARENT')}</div><h3>${esc(r.student_name)}</h3><p class="subtle">${esc(r.parent_name)} · ${esc(r.parent_email)}</p></div><span class="badge blue">REG ${esc(r.registration_id)}</span></div><div class="registration-grid"><div><small>School</small><strong>${esc(r.school||'Not provided')}</strong></div><div><small>Age</small><strong>${esc(r.age||'Not provided')}</strong></div><div><small>Experience</small><strong>${esc(r.scrabble_experience||'Not provided')}</strong></div><div><small>Preferred Class</small><strong>${esc(r.preferred_class_time)}</strong></div><div><small>WhatsApp</small><strong>${esc(r.parent_whatsapp||'Not provided')}</strong></div><div><small>Submitted</small><strong>${esc(new Date(r.submitted_at).toLocaleString())}</strong></div></div>${r.rejection_reason?`<div class="registration-reason"><b>Reason:</b> ${esc(r.rejection_reason)}</div>`:''}<div class="registration-card-bottom">${status==='Pending Review'?`<div class="registration-actions"><button class="primary" data-approve="${r.registration_id}">Approve</button><button class="secondary danger-button" data-reject="${r.registration_id}">Reject</button></div>`:`<span class="badge ${status==='Approved'?'paid':'absent'}">${esc(status)}</span>`}</div></div>`).join('');box.querySelectorAll('[data-approve]').forEach(b=>b.onclick=()=>review(Number(b.dataset.approve),'approve'));box.querySelectorAll('[data-reject]').forEach(b=>b.onclick=()=>review(Number(b.dataset.reject),'reject'));}
  async function review(id,action){let reason='';if(action==='reject'){reason=(await appPrompt('Enter the reason so it is recorded with this registration.','','Reject Registration','Reason for rejection'))?.trim()||'';if(!reason)return}else if(!(await appConfirm('A Student ID will be generated and the student will be added to the active records.','Approve Registration?')))return;try{const{data,error}=await db().functions.invoke('review-student-registration',{body:{registration_id:id,action,rejection_reason:reason}});if(error)throw error;if(!data?.success)throw new Error(data?.error||'Unable to process registration.');await renderTeacher(action==='approve'?'Pending Review':'Pending Review');appNotify(action==='approve'?`Registration approved. Student ID: ${data.student_id}`:'Registration rejected.');}catch(e){appNotify(e.message||'Unable to process registration.');}}
  function inject(){
    if(!document.getElementById('registerNewStudentEntry')){const b=document.createElement('button');b.type='button';b.id='registerNewStudentEntry';b.className='secondary register-new-student-button';b.textContent='Register New Student';b.onclick=open;const form=document.querySelector('#loginScreen .form');if(form)form.appendChild(b);}
    if(!document.getElementById('teacherRegistrationEntry')){const b=document.createElement('button');b.type='button';b.id='teacherRegistrationEntry';b.className='nav';b.innerHTML='<span class="nav-icon">07</span><span>New Registrations</span>';b.onclick=loadTeacher;const orders=[...document.querySelectorAll('.side .nav')].find(x=>x.textContent.includes('Orders'));orders?.after(b);}const reports=[...document.querySelectorAll('.side .nav')].find(x=>x.querySelector('.nav-icon + span')?.textContent.trim().toLowerCase()==='reports');if(reports){const icon=reports.querySelector('.nav-icon');if(icon&&icon.textContent.trim()!=='08')icon.textContent='08';}
    // Parent Hub V10 attaches its own Add Student button after each dynamic render.
    // Do not inject into a transient .parent-card during DOMContentLoaded.
  }
  window.openRegistrationChoice=open;window.openExistingParentRegistration=existingParent;window.closeRegistrationModal=close;window.openTeacherRegistrations=loadTeacher;
  document.addEventListener('DOMContentLoaded',()=>{inject();});
})();
