// Prueba temporal: mide en el celular cómo llegan las respuestas por partes.
import { headers } from "next/headers";
export const dynamic = "force-dynamic";
const script = `
(async function(){
  var out=document.getElementById('o');
  function log(t){out.textContent+=t+'\\n'}
  document.getElementById('js').textContent='JS: anda';
  requestAnimationFrame(function(){document.getElementById('raf').textContent='Pantalla (rAF): anda'});
  var n=performance.getEntriesByType('navigation')[0]||{};
  var c=navigator.connection||{};
  log('red: '+(c.type||'?')+' '+(c.effectiveType||'?')+' | proto: '+n.nextHopProtocol+' | ahorro datos: '+!!c.saveData);
  log((navigator.userAgentData?navigator.userAgentData.brands.map(function(b){return b.brand+' '+b.version}).join(', '):navigator.userAgent));
  async function prueba(nombre,url,h){
    var t0=performance.now(),ab=new AbortController(),partes=[],txt='',fin='ENTERA',id='';
    var to=setTimeout(function(){ab.abort()},7000);
    try{
      var r=await fetch(url,{cache:'no-store',headers:h||{},signal:ab.signal});
      id=(r.headers.get('x-vercel-id')||'').split('::').slice(0,2).join('>')+' '+(r.headers.get('content-encoding')||'sin comprimir');
      var rd=r.body.getReader(),d=new TextDecoder();
      for(;;){var x=await rd.read();if(x.done)break;txt+=d.decode(x.value,{stream:true});partes.push(Math.round(performance.now()-t0))}
    }catch(e){fin='CORTADA ('+e.name+')'}
    clearTimeout(to);
    var p=performance.getEntriesByName(new URL(url,location.href).href).pop()||{};
    log(nombre+': '+fin+' | llegó '+txt.length+' | ms '+partes.slice(0,2).concat(partes.slice(-1)).join(',')+' | '+(p.nextHopProtocol||'?')+' | '+id);
  }
  var b='/diag-red/flujo?v=';
  await Promise.all([
    prueba('1 por partes',b+'normal'),prueba('2 sin comprimir',b+'identity'),prueba('3 no-transform',b+'notransform'),
    prueba('4 rsc',b+'rsc'),prueba('5 sse',b+'sse'),prueba('6 todo junto',b+'junto'),
    prueba('7 pagina next','/diag-carga'),prueba('8 next rsc','/diag-carga?_rsc=x1',{RSC:'1'})
  ]);
  log('TERMINÓ. Mandá captura.');
})();`;
export async function GET() {
  const nonce = (await headers()).get("x-nonce") ?? "";
  return new Response(
    `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prueba de red</title><body style="font:14px/1.5 sans-serif;padding:16px"><h1 style="font-size:20px">Prueba de red (tarda 8 segundos)</h1><p id="js">JS: no anda</p><p id="raf">Pantalla (rAF): no anda</p><pre id="o" style="white-space:pre-wrap;font-size:12px"></pre><script nonce="${nonce}">${script}</script></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }
  );
}
