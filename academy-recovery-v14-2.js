/* Banting Scrabble Academy V14.2 — Login-page password recovery request only.
 * Uses existing Supabase Auth client. Does not alter sign-in or parent/teacher roles. */
(function(){'use strict';
  const opener=document.getElementById('scForgotPasswordLink');
  const overlay=document.getElementById('scForgotOverlay');
  const dialog=overlay?.querySelector('.sc-forgot-dialog');
  const email=document.getElementById('scForgotEmail');
  const form=document.getElementById('scForgotForm');
  const message=document.getElementById('scForgotMessage');
  const submit=document.getElementById('scForgotSubmit');
  if(!opener||!overlay||!dialog||!form||!email||!message||!submit)return;
  let previousFocus=null,submitting=false,lastRequest=0;
  function feedback(text,state){message.textContent=text;message.dataset.state=state||'';}
  function open(){
    previousFocus=document.activeElement;
    email.value=document.getElementById('loginEmail')?.value?.trim()||'';
    feedback('','');overlay.hidden=false;overlay.setAttribute('aria-hidden','false');
    document.body.classList.add('sc-recovery-open');
    requestAnimationFrame(()=>email.focus({preventScroll:true}));
  }
  function close(){
    if(submitting)return;
    overlay.hidden=true;overlay.setAttribute('aria-hidden','true');
    document.body.classList.remove('sc-recovery-open');
    (previousFocus?.isConnected?previousFocus:opener).focus({preventScroll:true});
  }
  opener.addEventListener('click',open);
  overlay.querySelectorAll('[data-sc-forgot-close]').forEach(button=>button.addEventListener('click',close));
  document.getElementById('scForgotClose')?.addEventListener('click',close);
  document.addEventListener('keydown',event=>{
    if(overlay.hidden)return;
    if(event.key==='Escape'){event.preventDefault();close();return;}
    if(event.key!=='Tab')return;
    const focusables=[...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),a[href]')]
      .filter(el=>el.offsetParent!==null);
    if(!focusables.length)return;
    const first=focusables[0],last=focusables[focusables.length-1];
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(submitting)return;
    const address=email.value.trim();
    if(!address||!email.checkValidity()){feedback('Enter a valid email address.','error');email.focus();return;}
    const now=Date.now();
    if(now-lastRequest<60000){feedback('Please wait a minute before requesting another link.','error');return;}
    submitting=true;submit.disabled=true;submit.textContent='Sending link…';feedback('','');
    try{
      if(typeof supabaseClient==='undefined')throw new Error('Authentication service unavailable.');
      const redirectTo=new URL('reset-password.html',document.baseURI).href;
      const {error}=await supabaseClient.auth.resetPasswordForEmail(address,{redirectTo});
      if(error)throw error;
      lastRequest=Date.now();
      feedback('If an account is registered with this email, you will receive a reset link. Please check your inbox and spam folder.','success');
      // The recovery link must be followed from the email; no password is changed here.
    }catch(error){
      const lower=String(error?.message||'').toLowerCase();
      feedback(lower.includes('rate limit')||lower.includes('too many')?
        'Too many requests. Please wait and try again.':
        'Unable to send the reset email right now. Please try again later.','error');
    }finally{submitting=false;submit.disabled=false;submit.textContent='Send reset link';}
  });
})();
