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

  const el=id=>document.getElementById(id);
  const norm=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const similar=(a,b)=>a&&b&&(a===b||Math.min(a.length,b.length)>=5&&(a.startsWith(b)||b.startsWith(a)));
  const phone=s=>String(s||'').replace(/\D/g,'').slice(-9);
  const email=s=>String(s||'').toLowerCase().trim();
  const staff=()=>currentUserRole==='teacher'&&!teacherPreviewMode;
  let busy=false,opener=null,reviewing=false,version=0;
  function close(){
    if(busy)return;
    el('registrationModal')?.classList.add('hidden');
    if(el('registrationBody'))el('registrationBody').replaceChildren();
    opener?.focus?.();
  }
  function display(title,subtitle,body){
    const m=ensureModal();
    if(m.classList.contains('hidden'))opener=document.activeElement;
    m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');m.setAttribute('aria-labelledby','registrationTitle');
    el('registrationTitle').textContent=title;el('registrationSubtitle').textContent=subtitle;
    el('registrationBody').innerHTML=body;m.classList.remove('hidden');
    m.querySelector('.registration-card').scrollTop=0;el('registrationBody').scrollTop=0;
    m.onkeydown=e=>{
      if(e.key==='Escape'){e.preventDefault();close();}
      if(e.key!=='Tab')return;
      const targets=[...m.querySelectorAll('input,select,button')].filter(b=>!b.disabled&&!b.hidden);
      const first=targets[0],last=targets.at(-1);
      if(e.shiftKey&&e.target===first){e.preventDefault();last?.focus();}
      if(!e.shiftKey&&e.target===last){e.preventDefault();first?.focus();}
    };
  }
  function open(){
    if(busy)return;
    if(currentUserRole==='parent')return existingParent();
    display('Register a student','Use one parent account for all your children.',`<div class="registration-choice-grid">
      <button type="button" class="registration-choice" id="regNew"><span class="registration-choice-icon">+</span><strong>New parent</strong><small>Create an account and register up to five children.</small></button>
      <button type="button" class="registration-choice" id="regExisting"><span class="registration-choice-icon">↗</span><strong>Existing parent</strong><small>Sign in and choose Add Student to register a sibling.</small></button></div>`);
    el('regNew').onclick=()=>showForm(null);el('regNew').focus();
    el('regExisting').onclick=()=>{
      close();setLoginMode('parent');el('loginEmail').focus();
      el('loginMessage').textContent='Sign in, then choose Add Student. If you already applied, sign in to check your status.';
    };
  }
  function showForm(a){
    const existing=!!a;
    display(existing?'Add students':'Family registration','RM50 per child for four classes. Pay after the teacher approves each registration.',`
      <form id="${existing?'existingParentForm':'newParentForm'}" class="registration-form ph13-registration-form">
      <div class="registration-form-section"><div class="eyebrow">Parent or guardian</div>
      ${existing?`<p class="ph13-help">These children will be linked to <strong>${esc(a.parent_name)}</strong> · ${esc(a.email)}. You can keep your current password.</p>`:`
      <div class="formgrid"><div><label for="regParentName">Full name *</label><input id="regParentName" autocomplete="name" maxlength="150" required></div>
      <div><label for="regParentEmail">Email for sign-in *</label><input id="regParentEmail" type="email" autocomplete="email" maxlength="200" required></div></div>
      <div class="formgrid"><div><label for="regPassword">Create password *</label><input id="regPassword" type="password" minlength="8" autocomplete="new-password" required></div>
      <div><label for="regPassword2">Confirm password *</label><input id="regPassword2" type="password" autocomplete="new-password" required></div></div>
      <small>Use at least 8 characters including uppercase, lowercase and a number.</small>
      <button type="button" class="secondary" id="regReveal" aria-pressed="false">Show passwords</button>`}
      <div class="formgrid">${existing?'':`<div><label for="regWhatsApp">WhatsApp</label><input id="regWhatsApp" type="tel" autocomplete="tel" maxlength="30"></div>`}
      <div><label for="regEmergency">Emergency contact (optional)</label><input id="regEmergency" type="tel" maxlength="80" autocomplete="off"></div></div></div>
      <div id="regChildren"></div>
      <div class="family-heading"><button type="button" class="secondary" id="regAdd">+ Add another child</button><strong id="regTotal" aria-live="polite"></strong></div>
      <small>One application per child. You can pay for approved children together or separately.</small>
      <label class="commitment-check"><input id="regDeclaration" type="checkbox" required><span>I confirm these details are correct and agree to teacher review.</span></label>
      <div id="registrationMessage" class="ph13-registration-message" role="status" aria-live="polite"></div>
      <div class="form-actions"><button type="button" class="secondary" id="regBack">Cancel</button><button type="submit" id="regSend" class="primary">Submit for review</button></div>
      </form>`);
    const list=el('regChildren'),msg=el('registrationMessage'),form=list.closest('form');
    let serial=0;
    const rows=()=>[...list.children];
    function check(){
      const names=[];
      const records=existing?[...(PARENT_CONTEXT.students||[]),...(PARENT_CONTEXT.applications||[]).filter(x=>x.status==='Pending Review')]:[];
      rows().forEach((r,i)=>{
        const field=r.querySelector('[name=student_name]'),key=norm(field.value);
        const text=names.some(n=>similar(key,n))?'Check the names. This child appears twice.':
          records.some(x=>norm(x.student_name)===key)?'This child is already registered or awaiting review. Please check your portal.':
          field.value&&!/\p{L}/u.test(field.value)?'Enter the child’s full name.':'';
        field.setCustomValidity(text);r.querySelector('[role=status]').textContent=text;
        names.push(key);r.querySelector('.eyebrow').textContent='Child '+(i+1);
        r.querySelector('button').hidden=list.children.length===1;
      });
      const n=list.children.length;el('regAdd').disabled=n>=5;
      el('regTotal').textContent=n+' × RM50 = RM'+50*n;
    }
    function add(){
      if(list.children.length>=5||busy)return;
      const id=serial++||'',r=document.createElement('section');r.className='registration-form-section';
      r.innerHTML=`<div class="family-heading"><div class="eyebrow"></div><button type="button" class="secondary">Remove</button></div>
        <div class="formgrid"><div><label for="regStudentName${id}">Student’s full name *</label><input id="regStudentName${id}" name="student_name" autocomplete="off" maxlength="150" required></div>
        <div><label for="regSchool${id}">School</label><input name="school" id="regSchool${id}" maxlength="180"></div></div>
        <div role="status"></div><div class="formgrid"><div><label for="regAge${id}">Age</label><input type="number" min="1" max="18" id="regAge${id}" name="age" inputmode="numeric"></div>
        <div><label for="regExperience${id}">Scrabble experience</label><select id="regExperience${id}" name="scrabble_experience"><option value="">Choose experience</option><option>Never played before</option><option>Beginner</option><option>Intermediate</option></select></div></div>
        <div><label for="regClass${id}">Preferred class *</label><select id="regClass${id}" name="preferred_class_time" required><option value="">Choose class</option><option>10:30 AM</option><option>2:00 PM</option></select></div>`;
      list.append(r);check();r.querySelector('button').onclick=()=>{if(!busy){r.remove();check();el('regAdd').focus();}};
      if(id||existing)r.querySelector('input').focus();
    }
    list.oninput=check;el('regAdd').onclick=add;el('regBack').onclick=close;add();
    if(!existing){
      el('regParentName').focus();
      el('regReveal').onclick=e=>{
        const show=el('regPassword').type==='password';
        el('regPassword').type=el('regPassword2').type=show?'text':'password';
        e.currentTarget.textContent=show?'Hide passwords':'Show passwords';e.currentTarget.setAttribute('aria-pressed',String(show));
      };
    }
    form.onsubmit=async e=>{
      e.preventDefault();if(busy||teacherPreviewMode)return;
      check();if(!form.reportValidity())return;
      const payload={registration_type:existing?'existing_parent':'new_parent',
        parent_name:existing?a.parent_name:el('regParentName').value.trim(),
        parent_email:existing?a.email:el('regParentEmail').value.trim(),
        parent_whatsapp:existing?a.whatsapp||'':el('regWhatsApp').value.trim(),
        emergency_contact:el('regEmergency').value.trim(),
        children:rows().map(r=>Object.fromEntries([...r.querySelectorAll('[name]')].map(x=>[x.name,x.value.trim()])))};
      if(!existing){
        const p=el('regPassword').value;
        if(!valid(p)){msg.textContent='Use at least 8 characters including uppercase, lowercase and a number.';el('regPassword').focus();return;}
        if(el('regPassword2').value!==p){msg.textContent='Passwords do not match.';el('regPassword2').focus();return;}
        payload.password=p;
      }
      busy=true;msg.textContent='Submitting for teacher review…';
      const controls=[...form.querySelectorAll('input,button,select')].filter(c=>!c.disabled);
      controls.forEach(c=>c.disabled=true);
      try{
        const saved=await invoke(payload);
        if(!form.isConnected||existing&&currentUserRole!=='parent')return;
        const ids=saved.registration_ids||[saved.registration_id];
        display('Registration received','Waiting for teacher approval',`<div class="registration-success"><h3>${payload.children.map(c=>esc(c.student_name)).join(', ')}</h3>
          <p>Application ${ids.map(id=>'#'+esc(id)).join(', ')}</p><p>${saved.notified===false?'Email delivery was not confirmed. ':''}Your application has been saved. Please do not register again.</p>
          <p>${existing?'Check Registrations on your overview for updates.':'Sign in with your email to check your application status.'} Pay after approval.</p>
          <button type="button" class="primary" id="regDone">Done</button></div>`);
        el('regDone').onclick=close;el('regDone').focus();
        if(existing)loadParentPortal().catch(()=>{});else el('loginEmail').value=payload.parent_email;
      }catch(e){msg.textContent=e.message||'Check your portal before trying again.';}
      finally{busy=false;controls.forEach(c=>c.disabled=false);}
    };
  }
  window.academyMatches=r=>{
    if(!staff())return [];
    const n=norm(r.student_name),p=phone(r.parent_whatsapp),e=email(r.parent_email);
    return (DATA.students||[]).filter(s=>{
      const name=norm(s['Student Name']);
      return n&&(n===name||similar(n,name)&&(p.length===9&&p===phone(s.WhatsApp)||e&&e===email(s.Email)));
    });
  };
  window.academyReviewSummary=async()=>{
    const entry=el('teacherRegistrationEntry');if(!entry||!staff())return;
    const {count,error}=await db().from('student_registrations').select('registration_id',{count:'exact',head:true}).eq('status','Pending Review');
    if(!error&&staff())entry.lastElementChild.textContent='New Registrations'+(count?' ('+count+')':'');
  };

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
      if(currentUserRole==="parent"&&!teacherPreviewMode)showForm(a);
    }catch(error){
      appNotify(error?.message||'Unable to open the registration. Please try again.');
    }finally{
      if(trigger){trigger.disabled=false;trigger.removeAttribute('aria-busy');}
    }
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
  async function loadTeacher(){const nav=[...document.querySelectorAll('.side .nav')].find(x=>x.id==='teacherRegistrationEntry');document.querySelectorAll('.side .nav').forEach(x=>x.classList.remove('active'));nav?.classList.add('active');const {data:allowed,error}=await db().rpc('is_teacher');
    if(error||allowed!==true||!staff()){appNotify('Teacher access required.');return;}
    let page=document.getElementById('registrationReviewPage');if(!page){page=document.createElement('section');page.id='registrationReviewPage';page.className='page registration-review-page';page.innerHTML=`<div class="page-intro"><div><div class="eyebrow">REGISTRATION REVIEW</div><h2>New Registrations</h2><p>Review new student applications before adding them to the active class records.</p></div><button class="secondary" id="regRefresh">Refresh</button></div><div class="registration-filter"><button class="secondary active" data-status="Pending Review">Pending Review</button><button class="secondary" data-status="Approved">Approved</button><button class="secondary" data-status="Rejected">Rejected</button></div><input type="search" id="regSearch" aria-label="Search registrations" placeholder="Search child, parent, phone or ID"><div id="registrationReviewList"></div>`;document.querySelector('.main')?.appendChild(page);page.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>renderTeacher(b.dataset.status));document.getElementById('regRefresh').onclick=()=>renderTeacher(currentStatus);}document.querySelectorAll('.page').forEach(x=>x.classList.remove('active'));page.classList.add('active');document.getElementById('title').textContent='New Registrations';await renderTeacher('Pending Review');}

  let currentStatus='Pending Review';
  async function renderTeacher(status){
    const box=el('registrationReviewList'),v=++version;
    if(!box||!staff())return;
    currentStatus=status;
    document.querySelectorAll('#registrationReviewPage [data-status]').forEach(b=>b.classList.toggle('active',b.dataset.status===status));
    box.innerHTML='<div class="panel">Loading registrations…</div>';
    const {data,error}=await db().from('student_registrations')
      .select('registration_id,registration_type,student_name,parent_name,parent_email,parent_whatsapp,school,age,scrabble_experience,preferred_class_time,submitted_at,rejection_reason,student_id')
      .eq('status',status).order('submitted_at',{ascending:false});
    if(v!==version||!staff())return;
    if(error){box.textContent=error.message;return;}
    const search=el('regSearch');
    function draw(){
      const key=norm(search.value);
      const list=data.filter(r=>[r.student_name,r.parent_email,r.parent_name,r.student_id,r.registration_id,r.parent_whatsapp].some(x=>norm(x).includes(key)));
      box.innerHTML=list.map(r=>{
        const matches=status==='Pending Review'?window.academyMatches(r):[];
        const fields=[['School',r.school],['Age',r.age],['Experience',r.scrabble_experience],['Class',r.preferred_class_time],['WhatsApp',r.parent_whatsapp],['Submitted',new Date(r.submitted_at).toLocaleString('en-MY')]];
        return `<article class="registration-review-card">
        <div class="registration-card-top"><div><div class="eyebrow">${r.registration_type==='new_parent'?'New parent':'Existing parent'}</div>
        <h3>${esc(r.student_name)}</h3><p class="subtle">${esc(r.parent_name)} · ${esc(r.parent_email)}</p></div><span class="badge blue">REG ${esc(r.registration_id)}</span></div>
        ${matches.length?`<div class="registration-reason"><strong>Possible duplicate. Check before approving.</strong>${matches.map(s=>`<p>${esc(s['Student ID'])} · ${esc(s['Student Name'])} · ${s.Active==='No'?'Archived':'Active'} · ${esc(s.School)}</p>`).join('')}</div>`:''}
        <div class="registration-grid">${fields.map(([k,val])=>`<div><small>${k}</small><strong>${esc(val||'—')}</strong></div>`).join('')}</div>
        ${r.rejection_reason?`<div class="registration-reason">${esc(r.rejection_reason)}</div>`:''}
        <div class="registration-card-bottom">${status==='Pending Review'?`<div class="registration-actions"><button class="primary" data-review="approve">${matches.length?'Check and approve':'Approve'}</button><button class="secondary danger-button" data-review="reject">Reject</button></div>`:`<strong>${esc(status)} ${esc(r.student_id||'')}</strong>`}</div></article>`;
      }).join('')||'<div class="panel"><div class="empty">No matching registrations.</div></div>';
      box.querySelectorAll('article').forEach((card,i)=>card.querySelectorAll('[data-review]').forEach(b=>b.onclick=()=>review(list[i],b.dataset.review)));
    }
    search.oninput=draw;draw();window.academyReviewSummary();
  }
  async function review(r,action){
    if(reviewing||!staff())return;
    reviewing=true;
    const name=r.student_name+' · '+r.parent_email;
    try{
      let reason='';
      if(action==='reject'){
        reason=(await appPrompt('Explain why this application was rejected. The parent will see this message.','',name,'Reason for rejection'))?.trim();
        if(!reason)return;
      }else{
        const matches=window.academyMatches(r);
        const note=matches.length?'Check '+matches.map(s=>s['Student ID']).join(', ')+'. Only continue for a different child. ':'';
        if(!await appConfirm(note+'Create a new student ID and link this child to '+name+'? The first RM50 will be due.','Approve registration?'))return;
      }
      if(!staff())return;
      const {data,error}=await db().functions.invoke('review-student-registration',{body:{registration_id:r.registration_id,action,rejection_reason:reason}});
      if(error){let detail;try{detail=await error.context.json();}catch{}throw Error(detail?.error||'Check the latest status before trying again.');}
      if(!data?.success)throw Error(data?.error||'Could not confirm review. Refresh before trying again.');
      if(!staff())return;
      appNotify((action==='approve'?'Approved · '+data.student_id:'Rejected')+(data.notified===false?'. Email delivery was not confirmed.':''));
      if(action==='approve')try{await refreshOnline(true);}catch{appNotify('Approved. Refresh to update your student list.');}
      await renderTeacher(currentStatus);
    }catch(err){appNotify(err.message);}
    finally{reviewing=false;}
  }

  function inject(){
    if(!document.getElementById('registerNewStudentEntry')){const b=document.createElement('button');b.type='button';b.id='registerNewStudentEntry';b.className='secondary register-new-student-button';b.textContent='Register New Student';b.onclick=open;document.querySelector('#loginScreen .login-footer')?.prepend(b);}
    if(!document.getElementById('teacherRegistrationEntry')){const b=document.createElement('button');b.type='button';b.id='teacherRegistrationEntry';b.className='nav';b.innerHTML='<span class="nav-icon">07</span><span>New Registrations</span>';b.onclick=loadTeacher;const orders=[...document.querySelectorAll('.side .nav')].find(x=>x.textContent.includes('Orders'));orders?.after(b);}const reports=[...document.querySelectorAll('.side .nav')].find(x=>x.querySelector('.nav-icon + span')?.textContent.trim().toLowerCase()==='reports');if(reports){const icon=reports.querySelector('.nav-icon');if(icon&&icon.textContent.trim()!=='08')icon.textContent='08';}
    // Parent Hub V10 attaches its own Add Student button after each dynamic render.
    // Do not inject into a transient .parent-card during DOMContentLoaded.
  }
  window.openRegistrationChoice=open;window.openExistingParentRegistration=existingParent;window.closeRegistrationModal=close;window.openTeacherRegistrations=loadTeacher;
  document.addEventListener('DOMContentLoaded',()=>{inject();});
})();
