// Prueba temporal: anota desde adentro de la página qué se ejecuta y qué no.
import { headers } from "next/headers";
const logger = `
(function(){
  if(window.__diag)return;window.__diag=1;
  var K='diag-auto',t0=performance.now(),viol=[],errs=[],raf=0,ev=[];
  addEventListener('securitypolicyviolation',function(e){viol.push(e.violatedDirective+' '+String(e.blockedURI).slice(-40)+' L'+e.lineNumber)});
  addEventListener('error',function(e){errs.push(e.message||('recurso '+String((e.target||{}).src||(e.target||{}).href).slice(-40)))},true);
  addEventListener('unhandledrejection',function(e){errs.push('promesa '+e.reason)});
  document.addEventListener('DOMContentLoaded',function(){ev.push('DCL '+Math.round(performance.now()))});
  addEventListener('load',function(){ev.push('load '+Math.round(performance.now()))});
  (function f(){raf++;requestAnimationFrame(f)})();
  function foto(){
    var n=performance.getEntriesByType('navigation')[0]||{},h=document.documentElement.innerHTML,m=document.getElementById('zona');
    var s=[].slice.call(document.scripts);
    return location.pathname.split('/').pop()+' @'+Math.round(performance.now())+'ms ve="'+(m?m.innerText.trim():'?')+'" html='+h.length+' fin='+Math.round(n.responseEnd||0)+' '+n.type+' '+(n.deliveryType||'')+' vis='+document.visibilityState+' '+document.readyState
      +' | $RC='+typeof window.$RC+' $RT='+(typeof window.$RT)+' $RB='+(window.$RB?window.$RB.length:'-')+' S='+document.querySelectorAll('[id^="S:"]').length+' f='+(self.__next_f?self.__next_f.length:'-')
      +' | react='+Object.keys(document.body||{}).some(function(k){return k.indexOf('__react')===0})+' rAF='+raf+' scripts='+s.length+' sinNonce='+s.filter(function(x){return !x.nonce}).length
      +' | '+ev.join(' ')+' | csp='+viol.length+' '+viol.slice(0,2).join(';')+' | err='+errs.length+' '+errs.slice(0,2).join(';');
  }
  function mostrar(){var d=document.getElementById('diag-out')||document.createElement('pre');d.id='diag-out';d.style.cssText='position:fixed;left:0;right:0;bottom:0;top:90px;overflow:auto;background:#fff;color:#000;font:11px/1.45 monospace;white-space:pre-wrap;padding:12px;margin:0;z-index:99';d.textContent=(sessionStorage.getItem(K)||'');document.documentElement.appendChild(d)}
  function guardar(x){sessionStorage.setItem(K,(sessionStorage.getItem(K)||'')+x+'\\n\\n');mostrar()}
  if(location.pathname.indexOf('partes')>0){sessionStorage.removeItem(K);
    setTimeout(function(){guardar('A '+foto())},1500);
    setTimeout(function(){guardar('A '+foto());location.href='/diag-auto/entera'},6000);
  }else{
    setTimeout(function(){guardar('B '+foto());var a=document.getElementById('ir');if(a)a.click();else guardar('B sin link')},4000);
    setTimeout(function(){guardar('C '+foto());guardar('TERMINÓ. Mandá captura.')},8000);
  }
})();`;
export default async function L({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <div style={{ padding: 16 }}>
      <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: logger }} />
      <b>Prueba automática (15 segundos)</b>
      <div id="zona">{children}</div>
    </div>
  );
}
