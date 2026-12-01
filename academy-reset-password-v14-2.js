/* Banting Scrabble Academy V14.2 — isolated Supabase recovery page. */
(function(){'use strict';
  const status=document.getElementById('scResetStatus');
  const form=document.getElementById('scResetForm');
  const button=document.getElementById('scResetSubmit');
  const first=document.getElementById('scNewPassword');
  const confirm=document.getElementById('scConfirmPassword');
  const back=document.querySelector('.sc-reset-back');
  const statusText=(text,state)=>{status.textContent=text;status.dataset.state=state||'';};
  const hiddenIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.7A11 11 0 0 1 12 5.6c6 0 10 6.4 10 6.4a18 18 0 0 1-3.1 3.6"/><path d="M6.2 6.9C3.6 8.7 2 12 2 12s4 6.4 10 6.4a10.2 10.2 0 0 0 4-1"/><path d="M10 10a2.9 2.9 0 0 0 4 4"/></svg>';
  const visibleIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.7-6.5 10-6.5S22 12 22 12s-3.7 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  document.querySelectorAll('[data-sc-reset-eye]').forEach(eye=>{
    const input=document.getElementById(eye.dataset.scResetEye);if(!input)return;
    const sync=()=>{const shown=input.type==='text';eye.innerHTML=shown?visibleIcon:hiddenIcon;
      eye.setAttribute('aria-label',shown?'Hide password':'Show password');eye.setAttribute('aria-pressed',String(shown));};
    eye.addEventListener('click',()=>{input.type=input.type==='password'?'text':'password';sync();input.focus({preventScroll:true});});sync();
  });
  if(!window.supabase?.createClient||!window.SUPABASE_URL||!window.SUPABASE_PUBLISHABLE_KEY){
    statusText('Could not load the authentication service. Check your connection and reload.','error');return;
  }
  const sb=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_PUBLISHABLE_KEY);
  const initialLink=/([#?&](?:type=recovery|access_token=|code=|token_hash=))/i.test(location.href);
  let permitted=false,complete=false,updating=false;
  function ready(){if(complete)return;permitted=true;form.hidden=false;statusText('Recovery link verified. Enter your new password below.','success');}
  function fail(){if(complete||permitted)return;form.hidden=true;statusText('This recovery link is invalid or has expired. Return to Login and request a new link.','error');}
  // Supabase fires PASSWORD_RECOVERY when a valid recovery link is redeemed.
  sb.auth.onAuthStateChange((event,session)=>{
    if(event==='PASSWORD_RECOVERY'&&session)ready();
  });
  const wait=setTimeout(()=>{if(!permitted&&!complete)fail();},12000);
  // An OAuth/PKCE code-style recovery redirect may emit SIGNED_IN instead of
  // PASSWORD_RECOVERY. Only allow this fallback when the page was opened with
  // an Auth URL token/code (not merely an existing browser login session).
  sb.auth.getSession().then(({data,error})=>{
    if(permitted||complete)return;
    if(!error&&data?.session&&initialLink)ready();
    else if(error)fail();
  }).catch(()=>fail());
  [first,confirm].forEach(input=>input.addEventListener('input',()=>{
    if(permitted&&!complete&&status.dataset.state==='error')statusText('Recovery link verified. Enter your new password below.','success');
  }));
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(updating||complete)return;
    if(!permitted){statusText('Verify your recovery link before setting a password.','error');return;}
    const password=first.value,other=confirm.value;
    if(password.length<8||!/[A-Z]/.test(password)||!/[a-z]/.test(password)||!/[0-9]/.test(password)){
      statusText('Use at least 8 characters, including uppercase, lowercase and a number.','error');return;
    }
    if(password!==other){statusText('The passwords do not match.','error');return;}
    updating=true;button.disabled=true;button.textContent='Updating password…';
    try{
      const {error}=await sb.auth.updateUser({password});if(error)throw error;
      complete=true;clearTimeout(wait);form.hidden=true;first.value='';confirm.value='';
      statusText('Password updated successfully. You can now return to Login using your new password.','success');
      back.textContent='Return to Login';
      // Prevent the recovered session from automatically opening a portal.
      try{await sb.auth.signOut({scope:'local'});}catch(_){/* Password update already succeeded. */}
    }catch(error){
      statusText('Unable to update your password. The link may have expired; request a new one if needed.','error');
    }finally{updating=false;button.disabled=false;button.textContent='Update Password';}
  });
})();
