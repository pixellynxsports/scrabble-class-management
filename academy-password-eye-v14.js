/* Login visibility is shared by Parent Login and Teacher Login. No auth changes. */
(function(){'use strict';
  const input=document.getElementById('loginPassword'),button=document.getElementById('scPasswordToggle');
  if(!input||!button)return;
  const iconShow='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.7-6.5 10-6.5S22 12 22 12s-3.7 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const iconHide='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 5.6C11 5.5 11.5 5.5 12 5.5c6.3 0 10 6.5 10 6.5-.7 1.3-1.7 2.4-2.9 3.4"/><path d="M6.5 6.5C3.7 8 2 12 2 12s3.7 6.5 10 6.5c1.5 0 2.9-.4 4.1-1.1"/><path d="M3 3l18 18"/><path d="M10.2 10.2a2.6 2.6 0 0 0 3.6 3.6"/></svg>';
  const sync=()=>{const shown=input.type==='text';button.innerHTML=shown?iconShow:iconHide;button.setAttribute('aria-label',shown?'Hide password':'Show password');button.setAttribute('title',shown?'Hide password':'Show password');button.setAttribute('aria-pressed',String(shown));};
  button.addEventListener('click',()=>{
    input.type=input.type==='password'?'text':'password';
    sync();
    // Animate only the SVG; the positioned button never moves or changes size.
    button.classList.remove('sc-eye-tap');
    void button.offsetWidth;
    button.classList.add('sc-eye-tap');
    input.focus({preventScroll:true});
  });
  button.addEventListener('animationend',event=>{if(event.target.closest('svg'))button.classList.remove('sc-eye-tap');});
  sync();
})();
