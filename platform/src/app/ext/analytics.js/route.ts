/**
 * The analytics script for outside apps:
 *   <script defer src="https://<suite>/ext/analytics.js" data-key="iotxp_…"></script>
 * Reports page views (also in single-page apps), JavaScript errors, page load
 * time, and custom events: window.iotx("event", "Signed up", { plan: "pro" }).
 * No cookies: a random visitor id in localStorage, a session id per tab.
 */
const SCRIPT = String.raw`(function(){
  var s=document.currentScript; if(!s) return;
  var key=s.getAttribute("data-key"); if(!key) return;
  var api=new URL("/api/ext/collect", s.src).toString();
  function id(store,k){try{var v=store.getItem(k);if(!v){v=Math.random().toString(36).slice(2)+Date.now().toString(36);store.setItem(k,v)}return v}catch(e){return "anon"}}
  var v=id(localStorage,"iotx_v"), ss=id(sessionStorage,"iotx_s");
  var q=[], timer=null;
  function flush(){ if(!q.length) return; var body=JSON.stringify({k:key,v:v,s:ss,h:q.splice(0,20)});
    try{ if(navigator.sendBeacon && navigator.sendBeacon(api,new Blob([body],{type:"text/plain"}))) return; }catch(e){}
    try{ fetch(api,{method:"POST",body:body,keepalive:true,mode:"cors",headers:{"content-type":"text/plain"}}); }catch(e){} }
  function push(h){ q.push(h); clearTimeout(timer); timer=setTimeout(flush, q.length>=10?0:1500); }
  var last=null;
  function view(){ var p=location.pathname+location.search; if(p===last) return; last=p; push({t:"pageview",p:p,r:document.referrer||null}); }
  view();
  ["pushState","replaceState"].forEach(function(m){ var o=history[m]; history[m]=function(){ var r=o.apply(this,arguments); setTimeout(view,0); return r; }; });
  addEventListener("popstate",view);
  addEventListener("error",function(e){ push({t:"error",p:location.pathname,n:String((e&&e.message)||"Error").slice(0,200)}); });
  addEventListener("unhandledrejection",function(e){ var r=e&&e.reason; push({t:"error",p:location.pathname,n:String((r&&r.message)||r||"Unhandled promise rejection").slice(0,200)}); });
  addEventListener("load",function(){ setTimeout(function(){ try{ var n=performance.getEntriesByType("navigation")[0]; if(n) push({t:"perf",p:location.pathname,ms:Math.round(n.loadEventEnd||n.duration)}); }catch(e){} },0); });
  addEventListener("visibilitychange",function(){ if(document.visibilityState==="hidden") flush(); });
  var pre=(window.iotx&&window.iotx.q)||[];
  window.iotx=function(kind,name,data){ if(kind==="event") push({t:"event",p:location.pathname,n:String(name).slice(0,200),d:data||null}); };
  pre.forEach(function(a){ window.iotx.apply(null,a); });
})();`;

export function GET() {
  return new Response(SCRIPT, {
    headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*" },
  });
}
