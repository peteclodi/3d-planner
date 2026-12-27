var de;(function(t){t.Web="web",t.Wasm="wasm",t.Windows="windows",t.Android="android",t.Desktop="desktop",t.Unknown="unknown"})(de||(de={}));var Y;(function(t){t.Critical="critical",t.High="high",t.Medium="medium",t.Low="low"})(Y||(Y={}));var S;(function(t){t.P1="p1",t.P2="p2",t.P3="p3",t.P4="p4",t.P5="p5"})(S||(S={}));var U;(function(t){t.Bug="bug",t.Feature="feature"})(U||(U={}));var fe;(function(t){t.Widget="widget",t.AdminApp="admin_app",t.NativeSdk="native_sdk",t.Api="api"})(fe||(fe={}));var z;(function(t){t.Octagon="octagon",t.Triangle="triangle",t.Diamond="diamond",t.Circle="circle",t.Square="square"})(z||(z={}));var w;(function(t){t.DomInspection="dom_inspection",t.ComputedCss="computed_css",t.Canvas2d="canvas_2d",t.WebGl="webgl",t.WebGpu="webgpu",t.WasmRuntime="wasm_runtime",t.ConsoleLogs="console_logs",t.NetworkLogs="network_logs",t.NativeFramebuffer="native_framebuffer",t.CrashMinidump="crash_minidump",t.AndroidLogcat="android_logcat",t.TouchInput="touch_input"})(w||(w={}));var _;(function(t){t.WebDom="web_dom",t.WebCanvas3dWasm="web_canvas_3d_wasm",t.WebHybridDataApp="web_hybrid_data_app",t.NativeWindowsEgui="native_windows_egui",t.NativeAndroidEgui="native_android_egui",t.Generic="generic"})(_||(_={}));var L;(function(t){t.Canvas2d="2d",t.WebGl="webgl",t.WebGl2="webgl2",t.WebGpu="webgpu",t.Unknown="unknown"})(L||(L={}));var Re;(function(t){t.Open="open",t.InProgress="in_progress",t.Resolved="resolved",t.Closed="closed",t.WontFix="wont_fix"})(Re||(Re={}));var ue;(function(t){t.Screenshot="screenshot",t.AppLogs="app_logs",t.NetworkLogs="network_logs",t.WasmDiagnostics="wasm_diagnostics",t.MiniDump="minidump",t.DomSnapshot="dom_snapshot",t.SceneGraph="scene_graph",t.Custom="custom"})(ue||(ue={}));var K;(function(t){t.DomElement="dom_element",t.CanvasObject="canvas_object",t.MarqueeGroup="marquee_group",t.FullViewport="full_viewport",t.NativeWindow="native_window"})(K||(K={}));var P;(function(t){t.Trace="trace",t.Debug="debug",t.Info="info",t.Warn="warn",t.Error="error",t.Fatal="fatal"})(P||(P={}));var bt;(function(t){t.Read="read",t.Triage="triage",t.Admin="admin"})(bt||(bt={}));var ft;(function(t){t.AllProjects="all_projects",t.SelectedProjects="selected_projects"})(ft||(ft={}));var gt;(function(t){t.User="user",t.Agent="agent",t.System="system"})(gt||(gt={}));var E;(function(t){t.Png="image/png",t.Jpeg="image/jpeg",t.Webp="image/webp",t.Json="application/json",t.TextPlain="text/plain",t.Gzip="application/gzip",t.MiniDump="application/x-dmp"})(E||(E={}));var xe;(function(t){t.BottomRight="bottom_right",t.BottomLeft="bottom_left",t.TopRight="top_right",t.TopLeft="top_left"})(xe||(xe={}));var ve;(function(t){t.Dark="dark",t.Light="light",t.Auto="auto"})(ve||(ve={}));var we;(function(t){t.Admin="admin",t.Triager="triager",t.Viewer="viewer"})(we||(we={}));var mt;(function(t){t.Active="active",t.Pending="pending",t.Suspended="suspended",t.Rejected="rejected"})(mt||(mt={}));var O;(function(t){t.BugsRead="bugs:read",t.BugsCreate="bugs:create",t.BugsTriage="bugs:triage",t.BugsComment="bugs:comment",t.ProjectsRead="projects:read",t.ProjectsWrite="projects:write",t.McpKeysRead="mcp_keys:read",t.McpKeysWrite="mcp_keys:write",t.McpPlaygroundInvoke="mcp_playground:invoke",t.UsersRead="users:read",t.UsersManage="users:manage"})(O||(O={}));var Ge=10*1024*1024,yt=25*1024*1024;var is=[E.Png,E.Jpeg,E.Webp,E.Json,E.TextPlain,E.Gzip,E.MiniDump];var oe=[S.P1,S.P2,S.P3,S.P4,S.P5],Ue={[S.P1]:{priority:S.P1,code:"P1",label:"Critical",shortLabel:"Critical",description:"App crash, data loss, or complete blocker with no workaround.",shape:z.Octagon,mappedSeverity:Y.Critical},[S.P2]:{priority:S.P2,code:"P2",label:"High",shortLabel:"High",description:"Major feature broken or severe degradation affecting core workflows.",shape:z.Triangle,mappedSeverity:Y.High},[S.P3]:{priority:S.P3,code:"P3",label:"Medium",shortLabel:"Medium",description:"Functional issue with a reasonable workaround; standard triage priority.",shape:z.Diamond,mappedSeverity:Y.Medium},[S.P4]:{priority:S.P4,code:"P4",label:"Low",shortLabel:"Low",description:"Minor visual glitch or edge-case annoyance with minimal impact.",shape:z.Circle,mappedSeverity:Y.Low},[S.P5]:{priority:S.P5,code:"P5",label:"Trivial",shortLabel:"Trivial",description:"Cosmetic polish, typo, or nice-to-have enhancement.",shape:z.Square,mappedSeverity:Y.Low}},Qt={[S.P1]:{priority:S.P1,code:"P1",label:"Must-Have",shortLabel:"Must-Have",description:"Critical product requirement or blocking workflow gap needed immediately.",shape:z.Octagon,mappedSeverity:Y.Critical},[S.P2]:{priority:S.P2,code:"P2",label:"High Impact",shortLabel:"High",description:"High-value capability that significantly improves daily productivity or UX.",shape:z.Triangle,mappedSeverity:Y.High},[S.P3]:{priority:S.P3,code:"P3",label:"Standard",shortLabel:"Medium",description:"Valuable enhancement that improves polish or solves a recurring need.",shape:z.Diamond,mappedSeverity:Y.Medium},[S.P4]:{priority:S.P4,code:"P4",label:"Nice-to-Have",shortLabel:"Nice",description:"Incremental convenience improvement for future milestones.",shape:z.Circle,mappedSeverity:Y.Low},[S.P5]:{priority:S.P5,code:"P5",label:"Idea",shortLabel:"Idea",description:"Exploratory concept or low-urgency wishlist item for backlog.",shape:z.Square,mappedSeverity:Y.Low}};function er(t){return Ue[t]}function ze(t,e=U.Bug){return e===U.Feature?Qt[t]:Ue[t]}function De(t){return Ue[t].mappedSeverity}function xt(t){switch(t){case Y.Critical:return S.P1;case Y.High:return S.P2;case Y.Medium:return S.P3;case Y.Low:return S.P4}}function et(t,e){return t!==void 0?t:e!==void 0?xt(e):S.P3}var cs={[we.Admin]:[O.BugsRead,O.BugsCreate,O.BugsTriage,O.BugsComment,O.ProjectsRead,O.ProjectsWrite,O.McpKeysRead,O.McpKeysWrite,O.McpPlaygroundInvoke,O.UsersRead,O.UsersManage],[we.Triager]:[O.BugsRead,O.BugsCreate,O.BugsTriage,O.BugsComment,O.ProjectsRead,O.McpPlaygroundInvoke],[we.Viewer]:[O.BugsRead,O.BugsCreate,O.ProjectsRead]};var ae="[REDACTED]",tr=new Set(["authorization","cookie","set-cookie","x-api-key","x-bug-smasher-key"]),rr=new Set(["token","access_token","key","api_key","apikey","secret","password","code","auth","session"]),sr=new Set(["token","apitoken","api_token","key","apikey","api_key","secret","password","passwd","auth","authorization","session","cookie"]),ir=/\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,nr=/\beyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\b/g,or=/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,ar=/\b(?:\d[ -]*?){13,19}\b/g;function lr(t){let e=t.replace(/[ -]/g,"");if(e.length<13||e.length>19)return!1;let s=0,r=!1;for(let i=e.length-1;i>=0;i-=1){let n=Number.parseInt(e[i]??"0",10);r&&(n*=2,n>9&&(n-=9)),s+=n,r=!r}return s%10===0}function q(t){if(t.length===0)return t;let e=t.replace(ir,`Bearer ${ae}`);return e=e.replace(nr,ae),e=e.replace(or,ae),e=e.replace(ar,s=>lr(s)?ae:s),e}function Ee(t){let e={};for(let[s,r]of Object.entries(t))tr.has(s.toLowerCase())?e[s]=ae:e[s]=q(r);return e}function ke(t){if(t.length===0)return t;let e=t.startsWith("/");try{let s=new URL(t,e?"https://placeholder.invalid":void 0);(s.username||s.password)&&(s.username=ae,s.password=ae);for(let r of Array.from(s.searchParams.keys()))rr.has(r.toLowerCase())&&s.searchParams.set(r,ae);return e?`${s.pathname}${s.search}${s.hash}`:s.toString()}catch{return q(t.replace(/([?&](?:token|key|secret|password|code|auth|session)=)[^&#]*/gi,`$1${ae}`))}}function pe(t){let e={};for(let[s,r]of Object.entries(t))sr.has(s.toLowerCase())?e[s]=ae:typeof r=="string"?e[s]=q(r):e[s]=r;return e}function he(t,e){if(t.length<e.length)return!1;for(let s=0;s<e.length;s+=1)if(t[s]!==e[s])return!1;return!0}function cr(t){if(he(t,[77,90])||he(t,[127,69,76,70]))return!0;let e=[[254,237,250,206],[254,237,250,207],[206,250,237,254],[207,250,237,254],[202,254,186,190]];for(let s of e)if(he(t,s))return!0;return!1}function vt(t){if(t.length===0||cr(t))return null;for(let e of t)if(e===0)return null;try{return new TextDecoder("utf-8",{fatal:!0}).decode(t)}catch{return null}}function tt(t,e){switch(e){case E.Png:return he(t,[137,80,78,71,13,10,26,10]);case E.Jpeg:return he(t,[255,216,255]);case E.Webp:return t.length>=12&&he(t,[82,73,70,70])&&t[8]===87&&t[9]===69&&t[10]===66&&t[11]===80;case E.Gzip:return he(t,[31,139]);case E.MiniDump:return he(t,[77,68,77,80]);case E.Json:{let s=vt(t);if(s===null)return!1;try{return JSON.parse(s),!0}catch{return!1}}case E.TextPlain:return vt(t)!==null;default:return e}}var j;(function(t){t.Single="single",t.Group="group",t.Marquee="marquee"})(j||(j={}));var $e="full_page:document",dr=["display","position","box-sizing","width","height","margin","padding","color","background-color","font-family","font-size","font-weight","line-height","border-radius","opacity","visibility","overflow","z-index","flex-direction","justify-content","align-items","grid-template-columns","transform"];function Ct(t){if(!(typeof window>"u"||typeof window.getComputedStyle!="function"))try{let e=window.getComputedStyle(t),s={};for(let n of dr){let o=e.getPropertyValue(n).trim();o.length>0&&o!=="none"&&o!=="normal"&&o!=="auto"&&(s[n]=o.slice(0,256))}if(Object.keys(s).length===0)return;let r=pe(s),i={};for(let[n,o]of Object.entries(r))typeof o=="string"&&o.length>0&&(i[n.slice(0,64)]=o.slice(0,256));return Object.keys(i).length>0?i:void 0}catch{return}}var be="data-bug-smasher-ignore",ur="BUG-SMASHER-WIDGET",We=200,rt=new Set(["token","apitoken","api_token","key","apikey","api_key","secret","password","passwd","auth","authorization","session","cookie"]);function pr(t){if(!t.startsWith("data-"))return!1;let e=t.slice(5).toLowerCase();return rt.has(e)||rt.has(e.replace(/-/g,"_"))||rt.has(e.replace(/-/g,""))}function st(t,e){return t.width<=0||t.height<=0||e.width<=0||e.height<=0?!1:!(t.x+t.width<=e.x||e.x+e.width<=t.x||t.y+t.height<=e.y||e.y+e.height<=t.y)}function Fe(t){if(t.length===0)return;let e=Number.POSITIVE_INFINITY,s=Number.POSITIVE_INFINITY,r=Number.NEGATIVE_INFINITY,i=Number.NEGATIVE_INFINITY;for(let n of t){if(!Number.isFinite(n.x)||!Number.isFinite(n.y))continue;let o=Math.max(0,n.width),a=Math.max(0,n.height);e=Math.min(e,n.x),s=Math.min(s,n.y),r=Math.max(r,n.x+o),i=Math.max(i,n.y+a)}if(!(!Number.isFinite(e)||!Number.isFinite(s)))return{x:Math.round(e*100)/100,y:Math.round(s*100)/100,width:Math.max(0,Math.round((r-e)*100)/100),height:Math.max(0,Math.round((i-s)*100)/100)}}function wt(t){return typeof CSS<"u"&&typeof CSS.escape=="function"?CSS.escape(t):t.replace(/([^\w-])/g,"\\$1")}function Ce(t){let e=[],s=t,r=0;for(;s&&r<6;){let i=s.tagName.toLowerCase();if(s.id){e.unshift(`${i}#${wt(s.id)}`);break}let n=i,o=Array.from(s.classList).filter(c=>c.length>0&&c.length<=48).slice(0,2);o.length>0&&(n+=o.map(c=>`.${wt(c)}`).join(""));let a=s.parentElement;if(a){let c=Array.from(a.children).filter(l=>l.tagName===s?.tagName);if(c.length>1){let l=c.indexOf(s)+1;n+=`:nth-of-type(${l})`}}if(e.unshift(n),i==="body"||i==="html")break;s=a,r+=1}return e.join(" > ").slice(0,512)}function ge(t){let e=t;for(;e;){if(e.tagName===ur||e.getAttribute(be)==="true")return!0;e=e.parentElement}return!1}function it(t){return{x:Math.round(t.left*100)/100,y:Math.round(t.top*100)/100,width:Math.max(0,Math.round(t.width*100)/100),height:Math.max(0,Math.round(t.height*100)/100)}}function _e(t,e){let s=typeof e=="string"?{customId:e}:e??{},r={};for(let g of Array.from(t.attributes)){let f=g.name.toLowerCase();(f==="id"||f==="class"||f==="role"||f==="name"||f==="type"||f==="lang"||f==="dir"||f.startsWith("aria-")||f.startsWith("data-"))&&g.value.length>0&&(r[f]=pr(f)?"[REDACTED]":g.value.slice(0,1024))}let i=pe(r),n={};for(let[g,f]of Object.entries(i))typeof f=="string"?n[g]=f.slice(0,1024):f!==null&&(n[g]=String(f).slice(0,1024));let o=Ce(t),a=t.tagName.toLowerCase().slice(0,64),c=n["aria-label"],l=(t.textContent??"").trim().replace(/\s+/g," ").slice(0,64),d=(c||t.id||l||a).slice(0,256),b=t.getBoundingClientRect(),A=s.includeComputedStyles!==!1?Ct(t):void 0,u=typeof HTMLCanvasElement<"u"&&t instanceof HTMLCanvasElement&&s.canvasContextLookup?s.canvasContextLookup(t):void 0;return{id:(s.customId??`dom:${o}`).slice(0,128),kind:K.DomElement,label:d,selector:o,tagName:a,boundingBox:it(b),attributes:n,...A?{computedStyles:A}:{},...u?{canvasContext:u}:{}}}function nt(t=document,e={}){let s=t.documentElement??t.body;if(!s)return null;let r=_e(s,{customId:e.customId??$e,includeComputedStyles:e.includeComputedStyles??!0,canvasContextLookup:e.canvasContextLookup}),i=t.defaultView,n=r.boundingBox??{x:0,y:0,width:0,height:0},o=Math.max(0,Math.round((s.scrollWidth||i?.innerWidth||0)*100)/100),a=Math.max(0,Math.round((s.scrollHeight||i?.innerHeight||0)*100)/100),c={x:n.x,y:n.y,width:n.width>0?n.width:o,height:n.height>0?n.height:a},l=(e.label??"Full Page").trim()||"Full Page",d=(t.title??"").trim().replace(/\s+/g," "),b=d?q(d).slice(0,120):"",A=(b?`${l} \xB7 ${b}`:l).slice(0,256);return{...r,id:(e.customId??$e).slice(0,128),kind:K.FullViewport,label:A,boundingBox:c}}function Et(t){let e=pe(t.attributes),s={};for(let[r,i]of Object.entries(e))typeof i=="string"?s[r]=i.slice(0,1024):i!==null&&(s[r]=String(i).slice(0,1024));return{...t,id:t.id.slice(0,128),kind:t.kind??K.CanvasObject,label:t.label?.slice(0,256),selector:t.selector?.slice(0,512),tagName:t.tagName?.slice(0,64),attributes:s}}function kt(t,e,s,r){let i=Math.min(t,s),n=Math.min(e,r),o=Math.abs(s-t),a=Math.abs(r-e);return{x:i,y:n,width:o,height:a}}var Ne=class{providers=new Map;canvasContextLookup;activeCleanup=null;activeResolve=null;setCanvasContextLookup(e){this.canvasContextLookup=e}getProviders(){return Array.from(this.providers.values())}registerObjectProvider(e){let s=e.id.trim();if(s.length===0)throw new Error("CanvasObjectProvider id must not be empty");return this.providers.set(s,e),()=>{this.providers.get(s)===e&&this.providers.delete(s)}}unregisterObjectProvider(e){this.providers.delete(e)}getProviderCount(){return this.providers.size}queryPoint(e,s,r=document,i=!0){let n=[];for(let o of this.providers.values()){let a=o.canvas.getBoundingClientRect();if(e>=a.left&&e<=a.right&&s>=a.top&&s<=a.bottom){let c=o.hitTest(e-a.left,s-a.top,e,s);c&&n.push(Et(c))}}if(n.length>0)return n;if(typeof r.elementFromPoint=="function"){let o=r.elementFromPoint(e,s);o&&!ge(o)&&n.push(_e(o,{includeComputedStyles:i,canvasContextLookup:this.canvasContextLookup}))}return n}queryMarqueeRect(e,s=document,r=!0){let i=[],n=new Set,o=s.body??s.documentElement;if(o){let a=o.querySelectorAll("*");for(let c of Array.from(a)){if(i.length>=We)break;if(ge(c))continue;let l=c.tagName.toUpperCase();if(l==="SCRIPT"||l==="STYLE"||l==="LINK"||l==="META")continue;let d=it(c.getBoundingClientRect());if(!(d.width<=0||d.height<=0)&&st(e,d)){let b=_e(c,{includeComputedStyles:r,canvasContextLookup:this.canvasContextLookup});n.has(b.id)||(n.add(b.id),i.push(b))}}}for(let a of this.providers.values()){if(i.length>=We)break;let c=a.canvas.getBoundingClientRect(),l=it(c);if(!st(e,l))continue;let d=Math.max(0,e.x-l.x),b=Math.max(0,e.y-l.y),A=Math.min(l.width,e.x+e.width-l.x),x=Math.min(l.height,e.y+e.height-l.y),u={x:d,y:b,width:Math.max(0,A-d),height:Math.max(0,x-b)},g=a.queryRect(u,e);for(let f of g){if(i.length>=We)break;let W=Et(f);n.has(W.id)||(n.add(W.id),i.push(W))}}return i}pickSingle(e){return this.start(j.Single,e)}pickGroup(e){return this.start(j.Group,e)}pickMarquee(e){return this.start(j.Marquee,e)}captureFullPage(e=document,s=!0,r){return nt(e,{includeComputedStyles:s,canvasContextLookup:this.canvasContextLookup,label:r})}cancel(){let e=this.activeCleanup,s=this.activeResolve;this.activeCleanup=null,this.activeResolve=null,e&&e(),s&&s(null)}start(e,s={}){this.cancel();let r=s.documentRef??document,i=r.body??r.documentElement;return i?new Promise(n=>{this.activeResolve=n;let o=new Map,a=r.createElement("div");a.setAttribute(be,"true"),a.style.position="fixed",a.style.inset="0",a.style.zIndex="2147483646",a.style.pointerEvents=e===j.Marquee?"auto":"none",e===j.Marquee&&(a.style.touchAction="none");let c=r.createElement("div");c.setAttribute(be,"true"),c.style.position="fixed",c.style.border="2px solid #2563eb",c.style.background="rgba(37, 99, 235, 0.12)",c.style.borderRadius="4px",c.style.pointerEvents="none",c.style.display="none",a.appendChild(c);let l=r.createElement("div");l.setAttribute(be,"true"),l.style.position="fixed",l.style.border="2px dashed #0ea5e9",l.style.background="rgba(14, 165, 233, 0.14)",l.style.pointerEvents="none",l.style.display="none",a.appendChild(l);let d=typeof window<"u"&&typeof window.matchMedia=="function"&&window.matchMedia("(pointer: coarse)").matches,b=r.createElement("div");b.setAttribute(be,"true"),b.style.position="fixed",b.style.top="max(12px, env(safe-area-inset-top, 0px))",b.style.left="50%",b.style.transform="translateX(-50%)",b.style.maxWidth="calc(100dvw - 24px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px))",b.style.padding="8px 14px",b.style.borderRadius="16px",b.style.background="#0f172a",b.style.color="#f8fafc",b.style.fontFamily="system-ui, sans-serif",b.style.fontSize="13px",b.style.display="flex",b.style.flexWrap="wrap",b.style.justifyContent="center",b.style.alignItems="center",b.style.gap="10px",b.style.pointerEvents="auto",b.style.boxShadow="0 6px 20px rgba(0, 0, 0, 0.28)";let A=r.createElement("span");A.setAttribute(be,"true"),A.textContent=e===j.Marquee?"Drag to select region (Esc to cancel)":e===j.Group?d?"Tap elements to toggle selection, then Done":"Shift+Click to toggle multiple elements, Click or Enter to finish (Esc to cancel)":d?"Tap an element to capture":"Click an element to capture, or Shift+Click to add multiple (Esc to cancel)",b.appendChild(A);let x=d?"44px":"36px",u=r.createElement("button");u.type="button",u.setAttribute(be,"true"),u.textContent="Done (0)",u.style.border="none",u.style.borderRadius="999px",u.style.padding="6px 12px",u.style.minHeight=x,u.style.minWidth=x,u.style.background="#2563eb",u.style.color="#ffffff",u.style.cursor="pointer",u.style.fontSize="12px",u.style.display=e===j.Group?"inline-block":"none",b.appendChild(u);let g=r.createElement("button");g.type="button",g.setAttribute(be,"true"),g.textContent="Cancel",g.style.border="1px solid rgba(255, 255, 255, 0.35)",g.style.borderRadius="999px",g.style.padding="6px 12px",g.style.minHeight=x,g.style.minWidth=x,g.style.background="transparent",g.style.color="#f8fafc",g.style.cursor="pointer",g.style.fontSize="12px",b.appendChild(g),a.appendChild(b),i.appendChild(a);let f=()=>{u.textContent=`Done (${o.size})`,o.size>0&&(u.style.display="inline-block"),s.onSelectionChange?.(Array.from(o.values()))},W=h=>{let m=this.activeCleanup;this.activeCleanup=null,this.activeResolve=null,m&&m(),n(h)},N=(h,m,D)=>{let ne=h.map(Ie=>Ie.boundingBox).filter(Ie=>Ie!==void 0),Le=D??Fe(ne),ce;return m?ce=m:h.length>1?ce=K.MarqueeGroup:h.length===1?ce=h[0]?.kind??K.DomElement:ce=K.FullViewport,{kind:ce,boundingBox:Le,objects:h}},J=s.includeComputedStyles??!0,R=h=>{let m=this.queryPoint(h.clientX,h.clientY,r,J).filter(Le=>Le.kind===K.CanvasObject);if(m.length>0&&m[0])return m[0];let D=h.target;return D instanceof Element&&!ge(D)?_e(D,{includeComputedStyles:J,canvasContextLookup:this.canvasContextLookup}):this.queryPoint(h.clientX,h.clientY,r,J)[0]??null},C=null,I=h=>h instanceof Element&&(b===h||b.contains(h)),F=()=>{let h=m=>{m.preventDefault(),m.stopPropagation(),r.removeEventListener("click",h,!0)};r.addEventListener("click",h,!0),setTimeout(()=>{r.removeEventListener("click",h,!0)},0)},Z=(h,m)=>{if(!C)return;let D=kt(C.x,C.y,h,m);l.style.display="block",l.style.left=`${D.x}px`,l.style.top=`${D.y}px`,l.style.width=`${D.width}px`,l.style.height=`${D.height}px`},G=(h,m)=>{C={x:h,y:m},l.style.display="block",l.style.left=`${h}px`,l.style.top=`${m}px`,l.style.width="0px",l.style.height="0px"},Q=(h,m)=>{if(!C)return;let D=kt(C.x,C.y,h,m);C=null,F();let ne=this.queryMarqueeRect(D,r,J);W(N(ne,K.MarqueeGroup,D))},ee=h=>{if(e===j.Marquee){Z(h.clientX,h.clientY);return}let m=h.target;if(m instanceof Element&&!ge(m)){let D=m.getBoundingClientRect();c.style.display="block",c.style.left=`${D.left}px`,c.style.top=`${D.top}px`,c.style.width=`${D.width}px`,c.style.height=`${D.height}px`}else c.style.display="none"},te=h=>{if(e!==j.Marquee)return h.target instanceof Element&&ge(h.target),void 0;I(h.target)||h.target!==a&&h.target instanceof Element&&ge(h.target)||(h.preventDefault(),h.stopPropagation(),G(h.clientX,h.clientY))},re=h=>{e!==j.Marquee||!C||(h.preventDefault(),h.stopPropagation(),Q(h.clientX,h.clientY))},X=h=>{if(e!==j.Marquee||I(h.target))return;let m=h.touches[0];m&&(h.cancelable&&h.preventDefault(),h.stopPropagation(),G(m.clientX,m.clientY))},T=h=>{if(e!==j.Marquee||!C)return;let m=h.touches[0];m&&(h.cancelable&&h.preventDefault(),h.stopPropagation(),Z(m.clientX,m.clientY))},p=h=>{if(e!==j.Marquee||!C)return;let m=h.changedTouches[0];if(!m){C=null,l.style.display="none";return}h.cancelable&&h.preventDefault(),h.stopPropagation(),Q(m.clientX,m.clientY)},y=()=>{e===j.Marquee&&(C=null,l.style.display="none")},v=h=>{if(h.target instanceof Element&&ge(h.target)||e===j.Marquee)return;h.preventDefault(),h.stopPropagation();let m=R(h);if(m){if(h.shiftKey){o.has(m.id)?o.delete(m.id):o.size<We&&o.set(m.id,m),f();return}if(o.size>0){!o.has(m.id)&&o.size<We&&o.set(m.id,m),W(N(Array.from(o.values())));return}W(N([m],m.kind,m.boundingBox))}},M=h=>{h.key==="Escape"?(h.preventDefault(),W(null)):h.key==="Enter"&&!h.isComposing&&h.keyCode!==229&&o.size>0&&(h.preventDefault(),W(N(Array.from(o.values()))))},B=()=>{W(N(Array.from(o.values())))},$=()=>{W(null)};u.addEventListener("click",B),g.addEventListener("click",$),r.addEventListener("mousemove",ee,!0),r.addEventListener("mousedown",te,!0),r.addEventListener("mouseup",re,!0),r.addEventListener("touchstart",X,{capture:!0,passive:!1}),r.addEventListener("touchmove",T,{capture:!0,passive:!1}),r.addEventListener("touchend",p,{capture:!0,passive:!1}),r.addEventListener("touchcancel",y,!0),r.addEventListener("click",v,!0),r.addEventListener("keydown",M,!0),this.activeCleanup=()=>{u.removeEventListener("click",B),g.removeEventListener("click",$),r.removeEventListener("mousemove",ee,!0),r.removeEventListener("mousedown",te,!0),r.removeEventListener("mouseup",re,!0),r.removeEventListener("touchstart",X,{capture:!0}),r.removeEventListener("touchmove",T,{capture:!0}),r.removeEventListener("touchend",p,{capture:!0}),r.removeEventListener("touchcancel",y,!0),r.removeEventListener("click",v,!0),r.removeEventListener("keydown",M,!0),a.remove()}}):Promise.resolve(null)}};function hr(t){switch(t.toLowerCase()){case"2d":return L.Canvas2d;case"webgl":case"experimental-webgl":return L.WebGl;case"webgl2":return L.WebGl2;case"webgpu":return L.WebGpu;default:return L.Unknown}}function St(t){if(!t||typeof t!="object")return{};let e=t;if(typeof e.getParameter!="function")return{};let s,r;try{let i=e.getExtension?.("WEBGL_debug_renderer_info");if(i?.UNMASKED_RENDERER_WEBGL){let n=e.getParameter(i.UNMASKED_RENDERER_WEBGL);typeof n=="string"&&n.trim().length>0&&(s=n.trim().slice(0,256))}if(i?.UNMASKED_VENDOR_WEBGL){let n=e.getParameter(i.UNMASKED_VENDOR_WEBGL);typeof n=="string"&&n.trim().length>0&&(r=n.trim().slice(0,256))}if(!s&&typeof e.RENDERER=="number"){let n=e.getParameter(e.RENDERER);typeof n=="string"&&n.trim().length>0&&(s=n.trim().slice(0,256))}if(!r&&typeof e.VENDOR=="number"){let n=e.getParameter(e.VENDOR);typeof n=="string"&&n.trim().length>0&&(r=n.trim().slice(0,256))}}catch{}return{renderer:s,vendor:r}}var Oe=class{tracked=new WeakMap;originalGetContext=null;installed=!1;install(){if(this.installed||typeof HTMLCanvasElement>"u"||typeof HTMLCanvasElement.prototype.getContext!="function")return;this.installed=!0;let e=HTMLCanvasElement.prototype.getContext;this.originalGetContext=e;let s=this.tracked,r=function(i,n){let o=Reflect.apply(e,this,[i,n]);if(o){let a=hr(i),c=s.get(this);if(!c||c.contextType===L.Unknown){let d=a===L.WebGl||a===L.WebGl2?St(o):{};s.set(this,{contextType:a,...d.renderer?{renderer:d.renderer}:{},...d.vendor?{vendor:d.vendor}:{}})}}return o};HTMLCanvasElement.prototype.getContext=r}recordCanvasContext(e,s,r,i){this.tracked.set(e,{contextType:s,...r?{renderer:r.slice(0,256)}:{},...i?{vendor:i.slice(0,256)}:{}})}getCanvasMeta(e){return this.tracked.get(e)}describeCanvas(e,s){let r=this.tracked.get(e),i=typeof e.getBoundingClientRect=="function"?e.getBoundingClientRect():null,n=Math.max(0,Math.round(e.width||i?.width||0)),o=Math.max(0,Math.round(e.height||i?.height||0)),a=r?.contextType??L.Unknown;if(a===L.Unknown){let d=(e.getAttribute("data-engine")??e.getAttribute("data-context")??e.getAttribute("data-chartjs")??"").toLowerCase();d.includes("webgpu")?a=L.WebGpu:d.includes("webgl2")?a=L.WebGl2:d.includes("webgl")||s?a=L.WebGl:(d.includes("2d")||d.includes("chart"))&&(a=L.Canvas2d)}let c=Ce(e),l={contextType:a,width:n,height:o,hasObjectProvider:s};return c.length>0&&(l.selector=c),r?.renderer&&(l.renderer=r.renderer),r?.vendor&&(l.vendor=r.vendor),l}dispose(){!this.installed||typeof HTMLCanvasElement>"u"||(this.installed=!1,this.originalGetContext&&(HTMLCanvasElement.prototype.getContext=this.originalGetContext,this.originalGetContext=null))}};function At(t=void 0){let e=t??(typeof document<"u"?document:void 0);if(!e||typeof e.createElement!="function")return{};try{let s=e.createElement("canvas");s.width=1,s.height=1;let r=s.getContext("webgl2")??s.getContext("webgl");if(!r)return{};let i=St(r);return r.getExtension("WEBGL_lose_context")?.loseContext(),i}catch{return{}}}function br(){if(typeof window<"u"&&typeof window.matchMedia=="function")try{if(window.matchMedia("(pointer: coarse)").matches)return!0}catch{}return typeof navigator<"u"&&navigator.maxTouchPoints>0?/android|iphone|ipad|mobile/i.test(navigator.userAgent??""):!1}function fr(t,e,s){let r=[];e.has(w.DomInspection)&&r.push(e.has(w.ComputedCss)?"DOM + CSS":"DOM");let i=e.has(w.WebGpu),n=s.some(l=>l.contextType===L.WebGl2),o=e.has(w.WebGl),a=e.has(w.Canvas2d);i?r.push("WebGPU 3D"):n?r.push("WebGL2 3D"):o&&r.push("WebGL 3D"),a&&r.push("2D Canvas"),e.has(w.WasmRuntime)&&r.push("WASM"),e.has(w.TouchInput)&&r.push("Touch");let c=t===_.NativeWindowsEgui?"Windows Native":t===_.NativeAndroidEgui?"Android Native":"Web";return r.length===0?c:`${c} \xB7 ${r.join(" + ")}`}function ot(t){let e=t.documentRef??(typeof document<"u"?document:void 0),s=new Set(t.canvasProviders.map(x=>x.canvas)),r=[];if(e&&typeof e.querySelectorAll=="function"){let x=Array.from(e.querySelectorAll("canvas"));for(let u of x.slice(0,32)){if(u.closest?.('[data-bug-smasher-ignore="true"]'))continue;let g=s.has(u),f=t.canvasTracker?t.canvasTracker.describeCanvas(u,g):{contextType:g?L.WebGl:L.Canvas2d,width:Math.max(0,Math.round(u.width||0)),height:Math.max(0,Math.round(u.height||0)),selector:Ce(u)||void 0,hasObjectProvider:g};r.push(f)}}let i=new Set(r.map(x=>x.selector));for(let x of t.canvasProviders){let u=Ce(x.canvas)||void 0;if(u&&i.has(u))continue;let g=t.canvasTracker?t.canvasTracker.describeCanvas(x.canvas,!0):{contextType:L.WebGl,width:Math.max(0,Math.round(x.canvas.width||0)),height:Math.max(0,Math.round(x.canvas.height||0)),selector:u,hasObjectProvider:!0};r.push(g)}let n=r.some(x=>x.contextType===L.WebGl||x.contextType===L.WebGl2||x.hasObjectProvider),o=r.some(x=>x.contextType===L.WebGpu),a=r.some(x=>x.contextType===L.Canvas2d),c=r.some(x=>x.contextType===L.Unknown);if((n||o)&&e&&r.some(u=>(u.contextType===L.WebGl||u.contextType===L.WebGl2)&&!u.renderer)){let u=At(e);if(u.renderer||u.vendor)for(let g of r)(g.contextType===L.WebGl||g.contextType===L.WebGl2)&&!g.renderer&&(u.renderer&&(g.renderer=u.renderer),u.vendor&&(g.vendor=u.vendor))}let l=br(),d=new Set;if(t.capabilitiesOverride&&t.capabilitiesOverride.length>0)for(let x of t.capabilitiesOverride)d.add(x);else e&&(d.add(w.DomInspection),typeof window<"u"&&typeof window.getComputedStyle=="function"&&(t.captureComputedCss??!0)&&d.add(w.ComputedCss)),(a||c&&!n&&!o)&&d.add(w.Canvas2d),n&&d.add(w.WebGl),o&&d.add(w.WebGpu),t.captureWasm!==!1&&t.hasActiveWasm&&d.add(w.WasmRuntime),t.captureConsole!==!1&&d.add(w.ConsoleLogs),t.captureNetwork!==!1&&d.add(w.NetworkLogs),l&&d.add(w.TouchInput);let b=t.appParadigmOverride??(d.has(w.WebGl)||d.has(w.WebGpu)?_.WebCanvas3dWasm:d.has(w.Canvas2d)||d.has(w.WasmRuntime)?_.WebHybridDataApp:_.WebDom);return{platform:t.platformOverride??(d.has(w.WasmRuntime)&&b===_.WebCanvas3dWasm?de.Wasm:de.Web),paradigm:b,capabilities:Array.from(d),...r.length>0?{canvases:r}:{},touchFriendly:l,summary:fr(b,d,r)}}var me=class{items;maxCapacity;head=0;count=0;constructor(e){if(!Number.isInteger(e)||e<1)throw new RangeError(`RingBuffer capacity must be a positive integer, received: ${e}`);this.maxCapacity=e,this.items=new Array(e)}get capacity(){return this.maxCapacity}get size(){return this.count}push(e){let s=(this.head+this.count)%this.maxCapacity;this.items[s]=e,this.count<this.maxCapacity?this.count+=1:this.head=(this.head+1)%this.maxCapacity}toArray(){let e=[];for(let s=0;s<this.count;s+=1){let r=(this.head+s)%this.maxCapacity,i=this.items[r];i!==void 0&&e.push(i)}return e}latest(e){if(!Number.isInteger(e)||e<=0)return[];let s=this.toArray();return e>=s.length?s:s.slice(s.length-e)}clear(){this.items.fill(void 0),this.head=0,this.count=0}};var gr=500,mr=16e3,yr=32e3,xr={trace:P.Trace,debug:P.Debug,log:P.Info,info:P.Info,warn:P.Warn,error:P.Error};function Tt(t,e){return t.length<=e?t:`${t.slice(0,e-3)}...`}function Pt(t){if(typeof t=="string")return t;if(t instanceof Error)return t.message?`${t.name}: ${t.message}`:t.name;if(t===null)return"null";if(t===void 0)return"undefined";if(typeof t=="number"||typeof t=="boolean"||typeof t=="bigint")return String(t);if(typeof t=="symbol")return t.toString();if(typeof t=="function")return`[Function ${t.name||"anonymous"}]`;try{let e=new WeakSet;return JSON.stringify(t,(s,r)=>{if(typeof r=="object"&&r!==null){if(e.has(r))return"[Circular]";e.add(r)}return typeof r=="bigint"?r.toString():r})}catch{return Object.prototype.toString.call(t)}}function vr(t){for(let e of t)if(e instanceof Error&&typeof e.stack=="string"&&e.stack.length>0)return e.stack}var je=class{buffer;captureConsole;captureGlobalErrors;onEntry;originalConsole=new Map;errorListener=null;rejectionListener=null;installed=!1;constructor(e={}){this.buffer=new me(e.maxEntries??gr),this.captureConsole=e.captureConsole??!0,this.captureGlobalErrors=e.captureGlobalErrors??!0,this.onEntry=e.onEntry}install(){if(!this.installed){if(this.installed=!0,this.captureConsole&&typeof console<"u"){let e=["trace","debug","log","info","warn","error"];for(let s of e){let r=console[s];if(typeof r=="function"){let i=r.bind(console);this.originalConsole.set(s,r);let n=xr[s];console[s]=(...o)=>{let a=o.map(Pt).join(" "),c=vr(o);this.log(n,`console.${s}`,a,void 0,c),i(...o)}}}}this.captureGlobalErrors&&typeof window<"u"&&(this.errorListener=e=>{let s=e.error instanceof Error?e.error:void 0,r=e.message||(s?`${s.name}: ${s.message}`:"Uncaught window error"),i={};e.filename&&(i.filename=e.filename),typeof e.lineno=="number"&&(i.lineno=e.lineno),typeof e.colno=="number"&&(i.colno=e.colno),this.log(P.Error,"window.onerror",r,Object.keys(i).length>0?i:void 0,s?.stack)},window.addEventListener("error",this.errorListener),this.rejectionListener=e=>{let s=e.reason,r=s instanceof Error?`${s.name}: ${s.message}`:`Unhandled promise rejection: ${Pt(s)}`,i=s instanceof Error?s.stack:void 0;this.log(P.Error,"window.unhandledrejection",r,void 0,i)},window.addEventListener("unhandledrejection",this.rejectionListener))}}log(e,s,r,i,n){let o=s.trim().length>0?s.trim().slice(0,128):"app",a=Tt(q(r),mr),c={timestamp:new Date().toISOString(),level:e,source:o,message:a};if(n&&n.length>0&&(c.stack=Tt(q(n),yr)),i&&Object.keys(i).length>0&&(c.attributes=pe(i)),this.buffer.push(c),this.onEntry)try{this.onEntry(c)}catch{}}emitToOriginalConsole(e,s){if(typeof console>"u")return;let r=e===P.Error||e===P.Fatal?"error":e===P.Warn?"warn":e===P.Debug?"debug":e===P.Trace?"trace":"info",i=this.originalConsole.get(r);if(typeof i=="function"){i.call(console,s);return}let n=console[r];typeof n=="function"&&n.call(console,s)}getEntries(){return this.buffer.toArray()}clear(){this.buffer.clear()}dispose(){if(this.installed){if(this.installed=!1,typeof console<"u"){for(let[e,s]of this.originalConsole.entries())console[e]=s;this.originalConsole.clear()}typeof window<"u"&&(this.errorListener&&(window.removeEventListener("error",this.errorListener),this.errorListener=null),this.rejectionListener&&(window.removeEventListener("unhandledrejection",this.rejectionListener),this.rejectionListener=null))}}};var wr=200;function Se(){return typeof performance<"u"&&typeof performance.now=="function"?performance.now():Date.now()}function at(t){if(!t)return;let e={};if(typeof Headers<"u"&&t instanceof Headers)t.forEach((s,r)=>{e[r]=s});else if(Array.isArray(t))for(let s of t){let r=s[0],i=s[1];typeof r=="string"&&typeof i=="string"&&(e[r]=i)}else for(let[s,r]of Object.entries(t))typeof r=="string"&&(e[s]=r);return Object.keys(e).length>0?Ee(e):void 0}function Er(t){if(!t||t.trim().length===0)return;let e={};for(let s of t.split(/\r?\n/)){let r=s.indexOf(":");if(r>0){let i=s.slice(0,r).trim(),n=s.slice(r+1).trim();i.length>0&&(e[i]=n)}}return Object.keys(e).length>0?Ee(e):void 0}function kr(t){return typeof t=="string"?t:t instanceof URL?t.toString():t.url}function Cr(t,e){return e?.method?e.method.toUpperCase():typeof Request<"u"&&t instanceof Request&&t.method?t.method.toUpperCase():"GET"}var He=class{buffer;ignoreUrlPrefixes;capturePerformanceResources;originalFetch=null;originalXhrOpen=null;originalXhrSend=null;originalXhrSetRequestHeader=null;performanceObserver=null;xhrMetadata=new WeakMap;installed=!1;constructor(e={}){this.buffer=new me(e.maxEntries??wr),this.ignoreUrlPrefixes=[...e.ignoreUrlPrefixes??[]],this.capturePerformanceResources=e.capturePerformanceResources??!1}addIgnoredUrlPrefix(e){e.length>0&&!this.ignoreUrlPrefixes.includes(e)&&this.ignoreUrlPrefixes.push(e)}shouldIgnore(e){return this.ignoreUrlPrefixes.some(s=>s.length>0&&e.startsWith(s))}install(){this.installed||(this.installed=!0,this.installFetchHook(),this.installXhrHook(),this.capturePerformanceResources&&this.installPerformanceObserver())}installFetchHook(){if(typeof globalThis.fetch!="function")return;let e=globalThis.fetch.bind(globalThis);this.originalFetch=globalThis.fetch;let s=async(r,i)=>{let n=kr(r);if(this.shouldIgnore(n))return e(r,i);let o=Cr(r,i),a=at(i?.headers)??(typeof Request<"u"&&r instanceof Request?at(r.headers):void 0),c=Se();try{let l=await e(r,i),d=Math.max(0,Math.round((Se()-c)*100)/100),b=l.headers&&typeof l.headers.forEach=="function"?at(l.headers):void 0;return this.record({timestamp:new Date().toISOString(),method:o,url:n,status:typeof l.status=="number"?l.status:0,durationMs:d,requestHeaders:a,responseHeaders:b}),l}catch(l){let d=Math.max(0,Math.round((Se()-c)*100)/100),b=l instanceof Error?l.message:String(l);throw this.record({timestamp:new Date().toISOString(),method:o,url:n,status:0,durationMs:d,requestHeaders:a,errorMessage:b}),l}};globalThis.fetch=s}installXhrHook(){if(typeof XMLHttpRequest>"u")return;let e=XMLHttpRequest.prototype;this.originalXhrOpen=e.open,this.originalXhrSend=e.send,this.originalXhrSetRequestHeader=e.setRequestHeader;let s=this.xhrMetadata,r=c=>this.shouldIgnore(c),i=c=>this.record(c),n=this.originalXhrOpen,o=this.originalXhrSend,a=this.originalXhrSetRequestHeader;e.open=function(l,d,b,A,x){s.set(this,{method:l.toUpperCase(),url:typeof d=="string"?d:d.toString(),requestHeaders:{},startedAt:Se()}),b===void 0?n.call(this,l,d,!0):n.call(this,l,d,b,A??null,x??null)},e.setRequestHeader=function(l,d){let b=s.get(this);b&&(b.requestHeaders[l]=d),a.call(this,l,d)},e.send=function(l){let d=s.get(this);if(d&&!r(d.url)){d.startedAt=Se();let b=A=>{let x=Math.max(0,Math.round((Se()-d.startedAt)*100)/100),u;try{u=Er(this.getAllResponseHeaders())}catch{u=void 0}i({timestamp:new Date().toISOString(),method:d.method,url:d.url,status:typeof this.status=="number"?this.status:0,durationMs:x,requestHeaders:Object.keys(d.requestHeaders).length>0?Ee(d.requestHeaders):void 0,responseHeaders:u,errorMessage:A})};this.addEventListener("load",()=>b(),{once:!0}),this.addEventListener("error",()=>b("XMLHttpRequest network error"),{once:!0}),this.addEventListener("abort",()=>b("XMLHttpRequest aborted"),{once:!0}),this.addEventListener("timeout",()=>b("XMLHttpRequest timed out"),{once:!0})}o.call(this,l??null)}}installPerformanceObserver(){if(!(typeof PerformanceObserver>"u"))try{let e=new PerformanceObserver(s=>{for(let r of s.getEntries()){if(r.entryType!=="resource")continue;let i=r;if(i.initiatorType==="fetch"||i.initiatorType==="xmlhttprequest"||this.shouldIgnore(i.name))continue;let n="responseStatus"in i&&typeof i.responseStatus=="number"?i.responseStatus:200;this.record({timestamp:new Date().toISOString(),method:"GET",url:i.name,status:n,durationMs:Math.max(0,Math.round(i.duration*100)/100)})}});e.observe({type:"resource",buffered:!1}),this.performanceObserver=e}catch{this.performanceObserver=null}}record(e){let s=ke(e.url).slice(0,2048),r={timestamp:e.timestamp,method:e.method.toUpperCase().slice(0,16)||"GET",url:s||"/",status:Math.min(599,Math.max(0,Math.trunc(e.status))),durationMs:Math.max(0,e.durationMs)};e.requestHeaders&&Object.keys(e.requestHeaders).length>0&&(r.requestHeaders=Ee(e.requestHeaders)),e.responseHeaders&&Object.keys(e.responseHeaders).length>0&&(r.responseHeaders=Ee(e.responseHeaders)),e.errorMessage&&e.errorMessage.length>0&&(r.errorMessage=q(e.errorMessage).slice(0,2048)),this.buffer.push(r)}getEntries(){return this.buffer.toArray()}clear(){this.buffer.clear()}dispose(){if(this.installed){if(this.installed=!1,this.originalFetch!==null&&(globalThis.fetch=this.originalFetch,this.originalFetch=null),typeof XMLHttpRequest<"u"){let e=XMLHttpRequest.prototype;this.originalXhrOpen!==null&&(e.open=this.originalXhrOpen,this.originalXhrOpen=null),this.originalXhrSend!==null&&(e.send=this.originalXhrSend,this.originalXhrSend=null),this.originalXhrSetRequestHeader!==null&&(e.setRequestHeader=this.originalXhrSetRequestHeader,this.originalXhrSetRequestHeader=null)}this.performanceObserver!==null&&(this.performanceObserver.disconnect(),this.performanceObserver=null)}}};var Lt=65536,Sr=new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,0,0,11]);function It(){if(typeof WebAssembly>"u"||typeof WebAssembly.validate!="function")return!1;try{return WebAssembly.validate(Sr)}catch{return!1}}function Mt(t){if(!t)return{memoryBytes:0,memoryPages:0};try{let e=t.buffer.byteLength;return{memoryBytes:e,memoryPages:Math.floor(e/Lt)}}catch{return{memoryBytes:0,memoryPages:0}}}function Bt(t){if(t)try{return typeof t.length=="number"?t.length:void 0}catch{return}}function Ar(t){let e,s,r=t.exports;for(let i of Object.values(r))!e&&typeof WebAssembly.Memory<"u"&&i instanceof WebAssembly.Memory&&(e=i),!s&&typeof WebAssembly.Table<"u"&&i instanceof WebAssembly.Table&&(s=i);return{memory:e,table:s}}function Tr(t,e){try{let r=new URL(t,"https://placeholder.invalid").pathname.split("/").filter(n=>n.length>0),i=r[r.length-1];if(i)return i.slice(0,128)}catch{}return`wasm-module-${e}`}function lt(t){return typeof t=="string"||typeof t=="number"||typeof t=="boolean"||t===null}function Pr(t){if(typeof t!="string")return P.Info;switch(t.toLowerCase()){case P.Trace:return P.Trace;case P.Debug:return P.Debug;case P.Info:return P.Info;case P.Warn:case"warning":return P.Warn;case P.Error:return P.Error;case P.Fatal:return P.Fatal;default:return P.Info}}function Mr(t){try{let e=JSON.parse(t);if(typeof e!="object"||e===null)return{};let s=e,r={};if(Array.isArray(s.modules)&&s.modules.length>0){let i=s.modules[0];if(typeof i=="object"&&i!==null){let n=i;typeof n.memoryBytes=="number"&&(r.memoryBytes=n.memoryBytes),typeof n.memoryPages=="number"&&(r.memoryPages=n.memoryPages),typeof n.tableLength=="number"&&(r.tableLength=n.tableLength),typeof n.lastPanicMessage=="string"&&(r.lastPanicMessage=n.lastPanicMessage),typeof n.lastPanicLocation=="string"&&(r.lastPanicLocation=n.lastPanicLocation)}}if(typeof s.memoryBytes=="number"?r.memoryBytes=s.memoryBytes:typeof s.totalMemoryBytes=="number"&&r.memoryBytes===void 0&&(r.memoryBytes=s.totalMemoryBytes),typeof s.memoryPages=="number"&&(r.memoryPages=s.memoryPages),typeof s.tableLength=="number"&&(r.tableLength=s.tableLength),typeof s.panicCount=="number"&&(r.panicCount=s.panicCount),typeof s.lastPanicMessage=="string"&&(r.lastPanicMessage=s.lastPanicMessage),typeof s.lastPanicLocation=="string"&&(r.lastPanicLocation=s.lastPanicLocation),typeof s.customState=="object"&&s.customState!==null){let i={};for(let[n,o]of Object.entries(s.customState))lt(o)&&(i[n]=o);Object.keys(i).length>0&&(r.customState=i)}if(Array.isArray(s.logs)){let i=[];for(let n of s.logs){if(typeof n!="object"||n===null)continue;let o=n,a=typeof o.message=="string"?q(o.message):"";if(a.length===0)continue;let c=typeof o.source=="string"&&o.source.length>0?o.source:"wasm",l=typeof o.timestamp=="string"&&o.timestamp.length>0?o.timestamp:new Date().toISOString();i.push({timestamp:l,level:Pr(o.level),source:c.slice(0,128),message:a.slice(0,16e3)})}i.length>0&&(r.logs=i)}return r}catch{return{}}}var Ae=class{bridges=new Map;hookedModules=[];collectedLogs=[];originalInstantiate=null;originalInstantiateStreaming=null;installed=!1;moduleCounter=0;install(){if(!(this.installed||typeof WebAssembly>"u")){if(this.installed=!0,typeof WebAssembly.instantiate=="function"){let e=WebAssembly.instantiate.bind(WebAssembly);this.originalInstantiate=WebAssembly.instantiate;let s=((r,i)=>(r instanceof WebAssembly.Module,e(r,i)).then(o=>{let a="instance"in o?o.instance:o;return this.trackInstantiatedModule(a,void 0),o}));WebAssembly.instantiate=s}if(typeof WebAssembly.instantiateStreaming=="function"){let e=WebAssembly.instantiateStreaming.bind(WebAssembly);this.originalInstantiateStreaming=WebAssembly.instantiateStreaming;let s=async(r,i)=>{let n=await r,o=typeof n.url=="string"&&n.url.length>0?ke(n.url):void 0,a=await e(n,i);return this.trackInstantiatedModule(a.instance,o),a};WebAssembly.instantiateStreaming=s}}}trackInstantiatedModule(e,s){this.moduleCounter+=1;let{memory:r,table:i}=Ar(e),n=s?Tr(s,this.moduleCounter):`wasm-module-${this.moduleCounter}`;this.hookedModules.push({name:n,url:s,memory:r,table:i}),this.hookedModules.length>32&&this.hookedModules.shift()}registerWasmBridge(e){let s=e.name.trim();if(s.length===0)throw new Error("WASM bridge name must not be empty");return this.bridges.set(s,e),()=>{this.bridges.get(s)===e&&this.bridges.delete(s)}}unregisterWasmBridge(e){this.bridges.delete(e)}hasActiveWasm(){return this.bridges.size>0||this.hookedModules.length>0}consumeBridgeLogs(){return this.collectedLogs.length===0?[]:this.collectedLogs.splice(0,this.collectedLogs.length)}captureWasmDiagnostics(){let e=[],s={wasmSimdSupported:It()},r=0,i=0,n=new Set;for(let o of this.bridges.values()){let a=Mt(o.memory),c=a.memoryBytes,l=a.memoryPages,d=Bt(o.table),b,A;if(typeof o.getDiagnostics=="function")try{let u=o.getDiagnostics(),g=typeof u=="string"?Mr(u):u;if(typeof g.memoryBytes=="number"&&g.memoryBytes>=0&&(c=Math.trunc(g.memoryBytes)),typeof g.memoryPages=="number"&&g.memoryPages>=0?l=Math.trunc(g.memoryPages):l===0&&c>0&&(l=Math.floor(c/Lt)),typeof g.tableLength=="number"&&g.tableLength>=0&&(d=Math.trunc(g.tableLength)),typeof g.panicCount=="number"&&g.panicCount>0&&(i+=Math.trunc(g.panicCount)),typeof g.lastPanicMessage=="string"&&g.lastPanicMessage.length>0&&(b=q(g.lastPanicMessage).slice(0,4096)),typeof g.lastPanicLocation=="string"&&g.lastPanicLocation.length>0&&(A=g.lastPanicLocation.slice(0,512)),g.customState)for(let[f,W]of Object.entries(g.customState))lt(W)&&(s[`${o.name}.${f}`]=W);g.logs&&g.logs.length>0&&this.collectedLogs.push(...g.logs)}catch{}if(typeof o.getStateSnapshot=="function")try{let u=o.getStateSnapshot();for(let[g,f]of Object.entries(u))lt(f)&&(s[`${o.name}.${g}`]=f)}catch{}let x={name:o.name.slice(0,128),memoryBytes:c,memoryPages:l};o.version&&(x.version=o.version.slice(0,64)),d!==void 0&&(x.tableLength=d),b&&(x.lastPanicMessage=b),A&&(x.lastPanicLocation=A),e.push(x),n.add(o.name),r+=c}for(let o of this.hookedModules){if(n.has(o.name)||e.length>=32)continue;let a=Mt(o.memory),c=Bt(o.table),l={name:o.name.slice(0,128),memoryBytes:a.memoryBytes,memoryPages:a.memoryPages};c!==void 0&&(l.tableLength=c),e.push(l),r+=a.memoryBytes}return{modules:e,totalMemoryBytes:r,panicCount:i,capturedAt:new Date().toISOString(),customState:pe(s)}}dispose(){!this.installed||typeof WebAssembly>"u"||(this.installed=!1,this.originalInstantiate!==null&&(WebAssembly.instantiate=this.originalInstantiate,this.originalInstantiate=null),this.originalInstantiateStreaming!==null&&(WebAssembly.instantiateStreaming=this.originalInstantiateStreaming,this.originalInstantiateStreaming=null))}};function Br(t){let e=t??new Ae;return e.install(),{capture:e,dispose:()=>e.dispose()}}var Lr=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,1,0,0,0,1,8,6,0,0,0,31,21,196,137,0,0,0,10,73,68,65,84,120,156,99,0,1,0,0,5,0,1,13,10,45,180,0,0,0,0,73,69,78,68,174,66,96,130]),Ir=new Set(["SCRIPT","STYLE","NOSCRIPT","TEMPLATE","HEAD","META","LINK"]),Rt=2500;function _t(t){let e=new ArrayBuffer(t.byteLength);return new Uint8Array(e).set(t),e}function Nt(){return new Uint8Array(Lr)}function qe(){let t=Nt();return{blob:new Blob([_t(t)],{type:E.Png}),bytes:t,mimeType:E.Png,width:1,height:1,usedFallback:!0}}async function Ft(t){return typeof t.arrayBuffer=="function"?new Uint8Array(await t.arrayBuffer()):new Promise((e,s)=>{let r=new FileReader;r.onload=()=>{r.result instanceof ArrayBuffer?e(new Uint8Array(r.result)):s(new Error("Failed to convert Blob to Uint8Array"))},r.onerror=()=>{s(r.error??new Error("FileReader error"))},r.readAsArrayBuffer(t)})}async function Ot(t){try{if(typeof t.toBlob=="function"){let e=await new Promise(s=>{t.toBlob(r=>s(r),E.Png)});if(e&&e.size>0){let s=await Ft(e);if(s.length>=8&&s[0]===137&&s[1]===80)return{blob:e,bytes:s,mimeType:E.Png,width:t.width,height:t.height,usedFallback:!1}}}}catch{}return null}function le(t){if(!t)return!0;let e=t.trim().toLowerCase();if(e==="transparent"||e==="none")return!0;let s=e.match(/^rgba?\(([^)]+)\)$/);if(s&&s[1]){let r=s[1].split(/[,\s/]+/).filter(i=>i.length>0);if(r.length>=4){let i=Number.parseFloat(r[3]??"1");if(Number.isFinite(i)&&i<=.001)return!0}}return!1}function H(t){if(!t)return 0;let e=Number.parseFloat(t);return Number.isFinite(e)&&e>0?e:0}function Dt(t){let e=t.fontStyle&&t.fontStyle!=="normal"?`${t.fontStyle} `:"",s=t.fontWeight||"400",r=t.fontSize||"14px",i=t.fontFamily||"sans-serif";return`${e}${s} ${r} ${i}`}function ct(t,e,s,r,i,n){let o=Math.min(n,r/2,i/2);t.beginPath(),typeof t.roundRect=="function"&&o>0?t.roundRect(e,s,r,i,o):o>0?(t.moveTo(e+o,s),t.arcTo(e+r,s,e+r,s+i,o),t.arcTo(e+r,s+i,e,s+i,o),t.arcTo(e,s+i,e,s,o),t.arcTo(e,s,e+r,s,o),t.closePath()):t.rect(e,s,r,i)}function Rr(t,e){if(!t.complete||t.naturalWidth===0||t.naturalHeight===0)return!1;let s=t.currentSrc||t.getAttribute("src")||"";if(!s)return!1;if(s.startsWith("data:")||s.startsWith("blob:")||t.crossOrigin&&t.crossOrigin.toLowerCase()==="anonymous")return!0;let r=e.location?.href??(typeof window<"u"?window.location?.href:"");if(!r)return!1;try{let i=new URL(s,r),n=new URL(r);return i.origin===n.origin}catch{return!1}}function Ve(t,e,s,r,i,n,o){let a=e.replace(/\s+/g," ").trim();if(!a||i<=2)return;let c=q(a);if(!c)return;t.textBaseline="middle";let l=r+(n>0?n:o*1.2)/2;t.save(),t.beginPath(),t.rect(s-1,r-2,i+4,Math.max(n,o*1.4)+4),t.clip(),t.fillText(c,s,l,i),t.restore()}function Wt(t,e,s,r,i,n,o,a){if(!e||i<=2||n<=2)return;let c=o>0?o:a*1.35,l=e.split(/\r?\n/);t.textBaseline="top",t.save(),t.beginPath(),t.rect(s-1,r-1,i+2,n+2),t.clip();let d=r;for(let b of l){if(d>=r+n)break;let A=b.replace(/\s+$/g,"");if(A.length>0){let x=q(A);x&&t.fillText(x,s,d,i)}d+=c}t.restore()}function Dr(t){if(!t)return!1;let e=t.trim().toLowerCase();return e==="pre"||e==="pre-wrap"||e==="break-spaces"}function jt(t,e,s,r,i=0,n=0){let o=e.defaultView??(typeof window<"u"?window:null),a=o&&typeof o.getComputedStyle=="function"?u=>o.getComputedStyle(u):null,c=a&&e.documentElement?a(e.documentElement).backgroundColor:"",l=a&&e.body?a(e.body).backgroundColor:"",d=le(l)?le(c)?"#0f172a":c:l;t.fillStyle=d,t.fillRect(0,0,s,r);let b=e.body;if(!b||!a)return 0;let A=0,x=(u,g)=>{if(A>=Rt||Ir.has(u.tagName)||u.getAttribute("data-bug-smasher-ignore")==="true")return;let f=a(u);if(f.display==="none"||f.visibility==="hidden")return;let W=Number.parseFloat(f.opacity||"1"),N=g*(Number.isFinite(W)?W:1);if(N<=.01)return;let J=typeof u.getBoundingClientRect=="function"?u.getBoundingClientRect():null;if(!J)return;let R=J.left-i,C=J.top-n,I=J.width,F=J.height,Z=I>0&&F>0&&R+I>0&&C+F>0&&R<s&&C<r,G=f.overflow==="hidden"||f.overflow==="clip"||f.overflowX==="hidden"||f.overflowY==="hidden";if(Z){A+=1;let X=H(f.borderTopLeftRadius);!(u===b)&&!le(f.backgroundColor)&&(t.save(),t.globalAlpha=N,t.fillStyle=f.backgroundColor,ct(t,R,C,I,F,X),t.fill(),t.restore());let p=H(f.borderTopWidth),y=H(f.borderRightWidth),v=H(f.borderBottomWidth),M=H(f.borderLeftWidth);(p>0||y>0||v>0||M>0)&&(t.save(),t.globalAlpha=N,p>0&&p===y&&y===v&&v===M&&!le(f.borderTopColor)?(t.strokeStyle=f.borderTopColor,t.lineWidth=p,ct(t,R+p/2,C+p/2,Math.max(0,I-p),Math.max(0,F-p),X),t.stroke()):(p>0&&!le(f.borderTopColor)&&(t.fillStyle=f.borderTopColor,t.fillRect(R,C,I,p)),v>0&&!le(f.borderBottomColor)&&(t.fillStyle=f.borderBottomColor,t.fillRect(R,C+F-v,I,v)),M>0&&!le(f.borderLeftColor)&&(t.fillStyle=f.borderLeftColor,t.fillRect(R,C,M,F)),y>0&&!le(f.borderRightColor)&&(t.fillStyle=f.borderRightColor,t.fillRect(R+I-y,C,y,F))),t.restore());let B=u.tagName;if(B==="CANVAS"){try{t.save(),t.globalAlpha=N,t.drawImage(u,R,C,I,F),t.restore()}catch{}return}if(B==="IMG"){let $=u;if(Rr($,e))try{t.save(),t.globalAlpha=N,t.drawImage($,R,C,I,F),t.restore()}catch{}return}if(B==="INPUT"||B==="TEXTAREA"||B==="SELECT"){let $=B==="INPUT"?(u.type||"text").toLowerCase():"";if($==="checkbox"||$==="radio"){u.checked&&(t.save(),t.globalAlpha=N,t.fillStyle=le(f.accentColor)?"#0f766e":f.accentColor,ct(t,R+2,C+2,Math.max(0,I-4),Math.max(0,F-4),3),t.fill(),t.restore());return}let h;if(B==="SELECT"){let m=u;h=m.selectedOptions?.[0]?.text??m.value??""}else if($==="password"){let m=(u.value??"").length;h=m>0?"\u2022".repeat(Math.min(12,m)):""}else{let m=u;h=m.value||m.placeholder||""}if(h){let m=H(f.paddingLeft)||6,D=H(f.paddingRight)||6,ne=H(f.paddingTop)||6,Le=H(f.paddingBottom)||6,ce=H(f.fontSize)||13,Ie=H(f.lineHeight)||ce*1.35;t.save(),t.globalAlpha=N,t.font=Dt(f),t.fillStyle=B!=="SELECT"&&!u.value?"#64748b":f.color||"#0f172a",B==="TEXTAREA"?Wt(t,h,R+m,C+ne,Math.max(0,I-m-D),Math.max(0,F-ne-Le),Ie,ce):Ve(t,h,R+m,C,Math.max(0,I-m-D),F,ce),t.restore()}return}}G&&Z&&(t.save(),t.beginPath(),t.rect(R,C,I,F),t.clip());let Q=H(f.fontSize)||14,ee=H(f.lineHeight)||Q*1.3,te=Dt(f),re=f.color||"#0f172a";for(let X of Array.from(u.childNodes)){if(A>=Rt)break;if(X.nodeType===1)x(X,N);else if(X.nodeType===3){let T=X.textContent??"",p=T.trim();if(!p||!Z||le(re))continue;if(Dr(f.whiteSpace)&&T.includes(`
`)){let v=H(f.paddingLeft),M=H(f.paddingTop),B=H(f.paddingRight),$=H(f.paddingBottom),h=R+v,m=C+M,D=Math.max(0,I-v-B),ne=Math.max(0,F-M-$);t.save(),t.globalAlpha=N,t.font=te,t.fillStyle=re,Wt(t,T.replace(/^\r?\n/,""),h,m,D>2?D:s-h,ne>2?ne:r-m,ee,Q),t.restore();continue}let y=!1;if(typeof e.createRange=="function")try{let v=e.createRange();v.selectNodeContents(X);let M=typeof v.getClientRects=="function"?Array.from(v.getClientRects()):[];if(M.length>0){if(y=!0,t.save(),t.globalAlpha=N,t.font=te,t.fillStyle=re,M.length===1){let B=M[0];Ve(t,p,B.left-i,B.top-n,Math.max(B.width,s-(B.left-i)),B.height||ee,Q)}else{let B=M[0];Ve(t,p,B.left-i,B.top-n,Math.max(I-H(f.paddingLeft)-H(f.paddingRight),B.width),B.height||ee,Q)}t.restore()}}catch{}if(!y){let v=H(f.paddingLeft),M=H(f.paddingTop),B=H(f.paddingRight);t.save(),t.globalAlpha=N,t.font=te,t.fillStyle=re,Ve(t,p,R+v,C+M,Math.max(0,I-v-B),Math.min(F,ee),Q),t.restore()}}}G&&Z&&t.restore()};return x(b,1),A}async function Wr(t,e){if(typeof navigator>"u"||!navigator.mediaDevices||typeof navigator.mediaDevices.getDisplayMedia!="function")return null;let s=null;try{s=await navigator.mediaDevices.getDisplayMedia({video:!0,audio:!1});let r=t.createElement("video");r.srcObject=s,r.muted=!0,await r.play();let i=r.videoWidth||Math.max(1,window.innerWidth||1),n=r.videoHeight||Math.max(1,window.innerHeight||1),o=e&&e.width>0?Math.max(1,Math.round(e.width)):i,a=e&&e.height>0?Math.max(1,Math.round(e.height)):n,c=t.createElement("canvas");c.width=o,c.height=a;let l=c.getContext("2d");return l?(e&&e.width>0&&e.height>0?l.drawImage(r,e.x,e.y,e.width,e.height,0,0,o,a):l.drawImage(r,0,0,o,a),await Ot(c)):null}catch{return null}finally{if(s)for(let r of s.getTracks())r.stop()}}async function dt(t={}){if(typeof t.customCapture=="function")try{let s=await t.customCapture({crop:t.crop});if(s instanceof Uint8Array&&s.length>0){let r=new Uint8Array(s);return{blob:new Blob([_t(r)],{type:E.Png}),bytes:r,mimeType:E.Png,width:Math.max(1,Math.round(t.crop?.width??1)),height:Math.max(1,Math.round(t.crop?.height??1)),usedFallback:!1}}if(s instanceof Blob&&s.size>0){let r=await Ft(s);return{blob:s,bytes:r,mimeType:E.Png,width:Math.max(1,Math.round(t.crop?.width??1)),height:Math.max(1,Math.round(t.crop?.height??1)),usedFallback:!1}}}catch{}let e=t.documentRef??(typeof document<"u"?document:void 0);if(!e)return qe();if(t.useDisplayMedia){let s=await Wr(e,t.crop);if(s)return s}try{if(typeof navigator<"u"&&/jsdom/i.test(navigator.userAgent))return qe();let s=typeof window<"u"&&window.innerWidth>0?window.innerWidth:1280,r=typeof window<"u"&&window.innerHeight>0?window.innerHeight:720,i=t.crop,n=i?i.x:0,o=i?i.y:0,a=Math.max(1,Math.round(i&&i.width>0?i.width:s)),c=Math.max(1,Math.round(i&&i.height>0?i.height:r)),l=e.createElement("canvas");l.width=a,l.height=c;let d=l.getContext("2d");if(!d)return qe();jt(d,e,a,c,n,o);let b=await Ot(l);if(b)return b}catch{}return qe()}var ie;(function(t){t.Preparing="preparing",t.Hashing="hashing",t.Creating="creating",t.Uploading="uploading",t.Finalizing="finalizing",t.Completed="completed",t.Failed="failed"})(ie||(ie={}));var Me=5,_r=[E.Png,E.Jpeg,E.Webp];function Nr(t){for(let e of _r)if(tt(t,e))return e;return null}function Fr(t){switch(t){case E.Png:return".png";case E.Jpeg:return".jpg";case E.Webp:return".webp"}}function Or(t,e,s){let r=Fr(e),i=(t??"").split(/[/\\]/).pop()?.replace(/\.\./g,"").replace(/[^a-zA-Z0-9._-]/g,"-").replace(/-+/g,"-").replace(/^-+|-+$/g,"");return i?(e===E.Png&&/\.png$/i.test(i)||e===E.Jpeg&&/\.(jpe?g)$/i.test(i)||e===E.Webp&&/\.webp$/i.test(i)?i:`${i.replace(/\.[^.]+$/,"")}${r}`).slice(0,120)||`attachment-${s}${r}`:`attachment-${s}${r}`}function Xe(t,e,s,r=1){if(t.byteLength===0)return{ok:!1,error:"Image file is empty."};if(t.byteLength>Ge)return{ok:!1,error:`Image exceeds maximum size (${Math.round(Ge/(1024*1024))} MB).`};let i=(e??"").split(";")[0]?.trim().toLowerCase()??"",n;if(i){if(i!==E.Png&&i!==E.Jpeg&&i!==E.Webp)return{ok:!1,error:"Only PNG, JPEG, and WebP images are allowed."};if(!tt(t,i))return{ok:!1,error:`Image content does not match declared type (${i}).`};n=i}else{let o=Nr(t);if(!o)return{ok:!1,error:"Only valid PNG, JPEG, and WebP images are allowed."};n=o}return{ok:!0,image:{filename:Or(s,n,r),mimeType:n,bytes:new Uint8Array(t)}}}function Ht(t){if(!t)return null;try{let e=new URL(t);return e.protocol!=="http:"&&e.protocol!=="https:"?null:e.origin}catch{return null}}function Ye(t,e,s){let r=encodeURIComponent(s.trim());if(!r)return null;if(t)try{let n=new URL(t);if(n.protocol==="http:"||n.protocol==="https:")return/\/bugs\/[^/]+/.test(n.pathname)?{detailUrl:n.toString(),queueUrl:`${n.origin}/bugs`}:{detailUrl:`${n.toString().replace(/\/+$/,"")}/bugs/${r}`,queueUrl:`${n.origin}/bugs`}}catch{}let i=Ht(e)??(typeof window<"u"?Ht(window.location?.origin):null);return i?{detailUrl:`${i}/bugs/${r}`,queueUrl:`${i}/bugs`}:null}function jr(t){return t.trim().replace(/\/+$/,"")}function Hr(t){let e="";for(let s of t)e+=s.toString(16).padStart(2,"0");return e}function Gt(t){let e=new ArrayBuffer(t.byteLength);return new Uint8Array(e).set(t),e}async function Ut(t){if(typeof globalThis.crypto>"u"||!globalThis.crypto.subtle)throw new Error("Web Crypto API (crypto.subtle) is required for artifact SHA-256 hashing");let e=await globalThis.crypto.subtle.digest("SHA-256",Gt(t));return Hr(new Uint8Array(e))}var Gr=new Set(Object.values(Re));function zt(t){return typeof t=="object"&&t!==null&&!Array.isArray(t)}function Te(t,e,s,r){let i=t[e];if(typeof i!="string"||i.length===0||i.length>s)throw new Error(`Invalid ${r}: ${e} must be a non-empty string (<= ${s})`);return i}function $t(t,e,s,r){let i=Te(t,e,s,r),n;try{n=new URL(i)}catch{throw new Error(`Invalid ${r}: ${e} must be a valid URL`)}if(n.protocol!=="http:"&&n.protocol!=="https:")throw new Error(`Invalid ${r}: ${e} must use http or https`);return i}function Ur(t,e){let s=`ingest response uploadGrants[${e}]`;if(!zt(t))throw new Error(`Invalid ${s}: expected object`);return{artifactId:Te(t,"artifactId",128,s),uploadUrl:$t(t,"uploadUrl",4096,s),gcsPath:Te(t,"gcsPath",512,s),expiresAt:Te(t,"expiresAt",64,s)}}function zr(t){let e="ingest response";if(!zt(t))throw new Error(`Invalid ${e}: expected object`);let s=Te(t,"bugId",128,e),r=t.status;if(typeof r!="string"||!Gr.has(r))throw new Error(`Invalid ${e}: status is not a recognized BugStatus`);let i=t.uploadGrants;if(!Array.isArray(i))throw new Error(`Invalid ${e}: uploadGrants must be an array`);let n=i.map((c,l)=>Ur(c,l)),o=Te(t,"createdAt",64,e),a=t.dashboardUrl===void 0?void 0:$t(t,"dashboardUrl",2048,e);return{bugId:s,status:r,uploadGrants:n,createdAt:o,...a!==void 0?{dashboardUrl:a}:{}}}function ut(t){return new TextEncoder().encode(JSON.stringify(t))}function $r(t){if(typeof globalThis.crypto<"u"&&typeof globalThis.crypto.randomUUID=="function")return`${t}-${globalThis.crypto.randomUUID()}`.slice(0,128);let e=Math.random().toString(36).slice(2,12);return`${t}-${Date.now().toString(36)}-${e}`.slice(0,128)}var Pe=class{endpoint;dashboardUrl;ingestKey;projectId;appVersion;platformOverride;appParadigmOverride;capabilitiesOverride;captureConsoleEnabled;captureNetworkEnabled;captureWasmEnabled;captureComputedCssEnabled;environmentOverrides;screenshotProvider;transportFetch;logCapture;networkCapture;wasmCapture;canvasTracker;objectPicker;destroyed=!1;constructor(e){if(this.endpoint=jr(e.endpoint),this.endpoint.length===0)throw new Error("BugSmasherClient endpoint must not be empty");if(this.dashboardUrl=e.dashboardUrl?.trim().replace(/\/+$/,"")||void 0,this.ingestKey=e.ingestKey.trim(),this.ingestKey.length===0)throw new Error("BugSmasherClient ingestKey must not be empty");this.projectId=e.projectId,this.appVersion=e.appVersion,this.platformOverride=e.platform,this.appParadigmOverride=e.appParadigm,this.capabilitiesOverride=e.capabilities,this.captureConsoleEnabled=e.captureConsole??!0,this.captureNetworkEnabled=e.captureNetwork??!0,this.captureWasmEnabled=e.captureWasm??!0,this.captureComputedCssEnabled=e.captureComputedCss??!0,this.environmentOverrides=e.environmentOverrides,this.screenshotProvider=e.screenshotProvider,e.fetchImpl?this.transportFetch=e.fetchImpl:typeof globalThis.fetch=="function"?this.transportFetch=globalThis.fetch.bind(globalThis):this.transportFetch=()=>Promise.reject(new Error("Fetch API is not available in this environment")),this.logCapture=new je({maxEntries:e.maxLogEntries??500,captureConsole:this.captureConsoleEnabled,captureGlobalErrors:this.captureConsoleEnabled}),this.networkCapture=new He({maxEntries:e.maxNetworkEntries??200,ignoreUrlPrefixes:[`${this.endpoint}/api/v1/ingest`,"/api/v1/ingest",`${this.endpoint}/api/v1/self-widget-config`,"/api/v1/self-widget-config"]}),this.wasmCapture=new Ae,this.canvasTracker=new Oe,this.objectPicker=new Ne,this.objectPicker.setCanvasContextLookup(s=>{let r=this.objectPicker.getProviders().some(i=>i.canvas===s);return this.canvasTracker.describeCanvas(s,r)}),this.captureConsoleEnabled&&this.logCapture.install(),this.captureNetworkEnabled&&this.networkCapture.install(),this.captureWasmEnabled&&this.wasmCapture.install(),this.canvasTracker.install()}registerObjectProvider(e){return this.objectPicker.registerObjectProvider(e)}registerWasmBridge(e){return this.wasmCapture.registerWasmBridge(e)}getObjectPicker(){return this.objectPicker}log(e,s,r,i,n){this.logCapture.log(e,s,r,i,n)}getAppLogs(){return this.logCapture.getEntries()}getNetworkLogs(){return this.networkCapture.getEntries()}getWasmDiagnostics(){return this.wasmCapture.captureWasmDiagnostics()}getHostAppProfile(e){return ot({documentRef:e,platformOverride:this.platformOverride,appParadigmOverride:this.appParadigmOverride,capabilitiesOverride:this.capabilitiesOverride,captureConsole:this.captureConsoleEnabled,captureNetwork:this.captureNetworkEnabled,captureWasm:this.captureWasmEnabled,captureComputedCss:this.captureComputedCssEnabled,hasActiveWasm:this.wasmCapture.hasActiveWasm(),canvasProviders:this.objectPicker.getProviders(),canvasTracker:this.canvasTracker})}getCanvasContextTracker(){return this.canvasTracker}collectEnvironment(){let e=this.getHostAppProfile(),r={platform:this.platformOverride??e.platform,hostProfile:e};this.appVersion&&(r.appVersion=this.appVersion.slice(0,128)),typeof navigator<"u"&&(navigator.userAgent&&(r.userAgent=navigator.userAgent.slice(0,512)),navigator.language&&(r.locale=navigator.language.slice(0,64)),typeof navigator.hardwareConcurrency=="number"&&navigator.hardwareConcurrency>0&&(r.cpuCores=Math.min(1024,Math.trunc(navigator.hardwareConcurrency))));try{let i=Intl.DateTimeFormat().resolvedOptions().timeZone;i&&(r.timezone=i.slice(0,64))}catch{}return typeof window<"u"&&(window.location?.href&&(r.url=ke(window.location.href).slice(0,2048)),typeof window.innerWidth=="number"&&window.innerWidth>=0&&(r.viewportWidth=Math.trunc(window.innerWidth)),typeof window.innerHeight=="number"&&window.innerHeight>=0&&(r.viewportHeight=Math.trunc(window.innerHeight)),typeof window.devicePixelRatio=="number"&&window.devicePixelRatio>0&&window.devicePixelRatio<=16&&(r.devicePixelRatio=window.devicePixelRatio)),{...r,...this.environmentOverrides,platform:this.environmentOverrides?.platform??r.platform}}captureScreenshot(e={}){return dt({customCapture:this.screenshotProvider,...e})}async captureAndSubmit(e){if(this.destroyed)throw new Error("BugSmasherClient has been destroyed");let s=q(e.title.trim()).slice(0,256);if(s.length===0)throw new Error("Bug report title is required");let r=q(e.description.trim()).slice(0,32768),i=e.reportType??U.Bug,n=e.reportSource??fe.Widget,o=i===U.Feature,a=e.includeScreenshot??!0,c=o?!1:e.includeAppLogs??this.captureConsoleEnabled,l=o?!1:e.includeNetworkLogs??this.captureNetworkEnabled,d=o?!1:e.includeWasmDiagnostics??this.captureWasmEnabled,b=et(e.priority,e.severity),A=e.severity??De(b),x=(u,g)=>{e.onProgress?.(u,g)};try{x(ie.Preparing,"Collecting diagnostics and artifacts");let u=d?this.wasmCapture.captureWasmDiagnostics():void 0,g=d?this.wasmCapture.consumeBridgeLogs():[],f=c?[...this.logCapture.getEntries(),...g]:void 0,W=l?this.networkCapture.getEntries():void 0,N=this.collectEnvironment(),J=this.platformOverride??this.environmentOverrides?.platform??(u&&u.modules.length>0?de.Wasm:de.Web),R=[],C=0;x(ie.Hashing,"Computing SHA-256 artifact checksums");let I=async(T,p,y,v)=>{if(v.byteLength===0||v.byteLength>Ge||C+v.byteLength>yt)return;let M=await Ut(v);C+=v.byteLength,R.push({manifest:{artifactId:$r(T),kind:T,filename:p,mimeType:y,sizeBytes:v.byteLength,sha256:M},bytes:v})};if(a){let T=e.screenshot??await this.captureScreenshot({crop:e.captureTarget?.boundingBox});await I(ue.Screenshot,"screenshot.png",E.Png,T.bytes)}if(e.attachments&&e.attachments.length>0){let T=1;for(let p of e.attachments.slice(0,Me)){let y=Xe(p.bytes,p.mimeType,p.filename,T);!y.ok||!y.image||(await I(ue.Custom,y.image.filename,y.image.mimeType,y.image.bytes),T+=1)}}f&&f.length>0&&await I(ue.AppLogs,"app-logs.json",E.Json,ut(f)),W&&W.length>0&&await I(ue.NetworkLogs,"network-logs.json",E.Json,ut(W)),u&&(u.modules.length>0||u.panicCount>0||u.customState&&Object.keys(u.customState).length>0)&&await I(ue.WasmDiagnostics,"wasm-diagnostics.json",E.Json,ut(u));let F={projectId:this.projectId,reportType:i,reportSource:n,title:s,description:r,severity:A,priority:b,platform:J,environment:N,captureTarget:e.captureTarget,wasmDiagnostics:u,appLogs:f,networkLogs:W,artifacts:R.map(T=>T.manifest),tags:e.tags,reporterEmail:e.reporterEmail};x(ie.Creating,"Creating bug report record");let Z=await this.transportFetch(`${this.endpoint}/api/v1/ingest/bugs`,{method:"POST",headers:{"Content-Type":"application/json","X-Bug-Smasher-Key":this.ingestKey},body:JSON.stringify(F)});if(!Z.ok)throw new Error(`Bug Smasher ingest failed with HTTP ${Z.status}`);let G=zr(await Z.json()),Q=new Map;for(let T of R)Q.set(T.manifest.artifactId,T);let ee=[];G.uploadGrants.length>0&&x(ie.Uploading,`Uploading ${G.uploadGrants.length} artifact(s)`);for(let T of G.uploadGrants){let p=Q.get(T.artifactId);if(!p)continue;let y=await this.transportFetch(T.uploadUrl,{method:"PUT",headers:{"Content-Type":p.manifest.mimeType},body:Gt(p.bytes)});if(!y.ok)throw new Error(`Artifact upload failed for ${p.manifest.filename} (HTTP ${y.status})`);ee.push(T.artifactId)}x(ie.Finalizing,"Finalizing bug report");let te={bugId:G.bugId,uploadedArtifactIds:ee},re=await this.transportFetch(`${this.endpoint}/api/v1/ingest/bugs/${encodeURIComponent(G.bugId)}/finalize`,{method:"POST",headers:{"Content-Type":"application/json","X-Bug-Smasher-Key":this.ingestKey},body:JSON.stringify(te)});if(!re.ok)throw new Error(`Bug Smasher finalize failed with HTTP ${re.status}`);let X=Ye(this.dashboardUrl??G.dashboardUrl,this.endpoint,G.bugId);return x(ie.Completed,`Submitted bug ${G.bugId}`),{bugId:G.bugId,status:G.status,uploadedArtifactIds:ee,createdAt:G.createdAt,...X?{dashboardUrl:X.detailUrl}:{}}}catch(u){let g=u instanceof Error?u.message:"Bug submission failed";throw x(ie.Failed,g),u}}destroy(){this.destroyed||(this.destroyed=!0,this.objectPicker.cancel(),this.canvasTracker.dispose(),this.logCapture.dispose(),this.networkCapture.dispose(),this.wasmCapture.dispose())}};var pt=`
:host {
  all: initial;
  font-family: 'Inter', ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  font-size: 1rem;
  line-height: 1.45;
  color-scheme: light dark;
  --bs-bg: #ffffff;
  --bs-bg-elevated: #f8fafc;
  --bs-surface: #f1f5f9;
  --bs-surface-hover: #e2e8f0;
  --bs-border: #e2e8f0;
  --bs-border-strong: #cbd5e1;
  --bs-text: #0f172a;
  --bs-text-secondary: #334155;
  --bs-muted: #64748b;
  --bs-accent: #0f766e;
  --bs-accent-hover: #115e59;
  --bs-accent-soft: rgba(15, 118, 110, 0.1);
  --bs-accent-border: rgba(15, 118, 110, 0.35);
  --bs-accent-text: #ffffff;
  --bs-ring: rgba(15, 118, 110, 0.28);
  --bs-danger: #dc2626;
  --bs-danger-bg: rgba(220, 38, 38, 0.08);
  --bs-danger-border: rgba(220, 38, 38, 0.32);
  --bs-success: #047857;
  --bs-success-bg: rgba(4, 120, 87, 0.09);
  --bs-success-border: rgba(4, 120, 87, 0.36);
  --bs-shadow-panel: -16px 0 48px rgba(15, 23, 42, 0.16);
  --bs-shadow-trigger: -4px 8px 24px rgba(15, 23, 42, 0.14);
  --bs-shadow-toast: 0 14px 36px rgba(15, 23, 42, 0.22);
  --bs-backdrop: rgba(15, 23, 42, 0.38);
  --bs-trigger-bg: rgba(255, 255, 255, 0.94);
  --bs-header-bg: rgba(255, 255, 255, 0.96);
  --bs-footer-bg: rgba(248, 250, 252, 0.96);
}

:host([data-theme="dark"]) {
  --bs-bg: #0b0f19;
  --bs-bg-elevated: #111827;
  --bs-surface: #162033;
  --bs-surface-hover: #1e293b;
  --bs-border: rgba(148, 163, 184, 0.18);
  --bs-border-strong: rgba(148, 163, 184, 0.32);
  --bs-text: #f8fafc;
  --bs-text-secondary: #cbd5e1;
  --bs-muted: #94a3b8;
  --bs-accent: #14b8a6;
  --bs-accent-hover: #2dd4bf;
  --bs-accent-soft: rgba(20, 184, 166, 0.15);
  --bs-accent-border: rgba(45, 212, 191, 0.42);
  --bs-accent-text: #042f2e;
  --bs-ring: rgba(20, 184, 166, 0.35);
  --bs-danger: #f87171;
  --bs-danger-bg: rgba(248, 113, 113, 0.14);
  --bs-danger-border: rgba(248, 113, 113, 0.36);
  --bs-success: #34d399;
  --bs-success-bg: rgba(52, 211, 153, 0.14);
  --bs-success-border: rgba(52, 211, 153, 0.36);
  --bs-shadow-panel: -18px 0 56px rgba(2, 6, 23, 0.62);
  --bs-shadow-trigger: -6px 10px 28px rgba(2, 6, 23, 0.5);
  --bs-shadow-toast: 0 18px 44px rgba(2, 6, 23, 0.68);
  --bs-backdrop: rgba(2, 6, 23, 0.52);
  --bs-trigger-bg: rgba(15, 23, 42, 0.92);
  --bs-header-bg: rgba(11, 15, 25, 0.96);
  --bs-footer-bg: rgba(15, 23, 42, 0.96);
}

@media (prefers-color-scheme: dark) {
  :host([data-theme="auto"]) {
    --bs-bg: #0b0f19;
    --bs-bg-elevated: #111827;
    --bs-surface: #162033;
    --bs-surface-hover: #1e293b;
    --bs-border: rgba(148, 163, 184, 0.18);
    --bs-border-strong: rgba(148, 163, 184, 0.32);
    --bs-text: #f8fafc;
    --bs-text-secondary: #cbd5e1;
    --bs-muted: #94a3b8;
    --bs-accent: #14b8a6;
    --bs-accent-hover: #2dd4bf;
    --bs-accent-soft: rgba(20, 184, 166, 0.15);
    --bs-accent-border: rgba(45, 212, 191, 0.42);
    --bs-accent-text: #042f2e;
    --bs-ring: rgba(20, 184, 166, 0.35);
    --bs-danger: #f87171;
    --bs-danger-bg: rgba(248, 113, 113, 0.14);
    --bs-danger-border: rgba(248, 113, 113, 0.36);
    --bs-success: #34d399;
    --bs-success-bg: rgba(52, 211, 153, 0.14);
    --bs-success-border: rgba(52, 211, 153, 0.36);
    --bs-shadow-panel: -18px 0 56px rgba(2, 6, 23, 0.62);
    --bs-shadow-trigger: -6px 10px 28px rgba(2, 6, 23, 0.5);
    --bs-shadow-toast: 0 18px 44px rgba(2, 6, 23, 0.68);
    --bs-backdrop: rgba(2, 6, 23, 0.52);
    --bs-trigger-bg: rgba(15, 23, 42, 0.92);
    --bs-header-bg: rgba(11, 15, 25, 0.96);
    --bs-footer-bg: rgba(15, 23, 42, 0.96);
  }
}

*, *::before, *::after {
  box-sizing: border-box;
}

.bs-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}

/* Right-Docked Edge Trigger Handle */
.bs-trigger {
  position: fixed;
  z-index: 2147483645;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-block-size: 2.5rem;
  min-inline-size: 2.5rem;
  padding: 0.5rem max(0.875rem, env(safe-area-inset-right, 0px)) 0.5rem 0.625rem;
  border: 1px solid var(--bs-accent-border);
  border-inline-end: none;
  border-radius: 0.75rem 0 0 0.75rem;
  background: var(--bs-trigger-bg);
  backdrop-filter: blur(12px);
  color: var(--bs-text);
  font-family: inherit;
  font-size: 0.8125rem;
  font-weight: 600;
  letter-spacing: -0.01em;
  cursor: pointer;
  box-shadow: var(--bs-shadow-trigger);
  right: 0;
  bottom: max(1.25rem, env(safe-area-inset-bottom, 0px));
}

.bs-trigger-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 0.4375rem;
  background: linear-gradient(135deg, var(--bs-accent), #3b82f6);
  color: #ffffff;
  flex-shrink: 0;
}

.bs-trigger[data-corner="bottom_right"] { right: 0; bottom: max(1.25rem, env(safe-area-inset-bottom, 0px)); left: auto; top: auto; }
.bs-trigger[data-corner="top_right"] { right: 0; top: max(1.25rem, env(safe-area-inset-top, 0px)); left: auto; bottom: auto; }
.bs-trigger[data-corner="bottom_left"] {
  left: 0;
  bottom: max(1.25rem, env(safe-area-inset-bottom, 0px));
  right: auto;
  top: auto;
  border-inline-end: 1px solid var(--bs-accent-border);
  border-inline-start: none;
  border-radius: 0 0.75rem 0.75rem 0;
  padding: 0.5rem 0.625rem 0.5rem max(0.875rem, env(safe-area-inset-left, 0px));
}
.bs-trigger[data-corner="top_left"] {
  left: 0;
  top: max(1.25rem, env(safe-area-inset-top, 0px));
  right: auto;
  bottom: auto;
  border-inline-end: 1px solid var(--bs-accent-border);
  border-inline-start: none;
  border-radius: 0 0.75rem 0.75rem 0;
  padding: 0.5rem 0.625rem 0.5rem max(0.875rem, env(safe-area-inset-left, 0px));
}

@media (max-width: 30em) {
  .bs-trigger {
    padding: 0.45rem max(0.65rem, env(safe-area-inset-right, 0px)) 0.45rem 0.5rem;
    gap: 0.4rem;
    font-size: 0.75rem;
  }
  .bs-trigger[data-corner="bottom_left"],
  .bs-trigger[data-corner="top_left"] {
    padding: 0.45rem 0.5rem 0.45rem max(0.65rem, env(safe-area-inset-left, 0px));
  }
}

@media (max-width: 23em) {
  .bs-trigger {
    min-inline-size: 2.75rem;
    min-block-size: 2.75rem;
    padding-inline: 0.55rem;
    gap: 0;
  }
  .bs-trigger-label {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }
}

.bs-trigger:hover {
  border-color: var(--bs-accent);
  background: var(--bs-bg-elevated);
}

@media (prefers-reduced-motion: no-preference) {
  .bs-trigger {
    transition: transform 0.18s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.15s ease, background-color 0.15s ease;
  }
  .bs-trigger[data-corner="bottom_right"]:hover,
  .bs-trigger[data-corner="top_right"]:hover {
    transform: translateX(-3px);
  }
  .bs-trigger[data-corner="bottom_left"]:hover,
  .bs-trigger[data-corner="top_left"]:hover {
    transform: translateX(3px);
  }
}

.bs-trigger:focus-visible,
.bs-btn:focus-visible,
.bs-type-btn:focus-visible,
.bs-mode-btn:focus-visible,
.bs-close-btn:focus-visible,
.bs-dropzone-btn:focus-visible,
.bs-chip-remove:focus-visible,
.bs-input:focus-visible,
.bs-textarea:focus-visible,
.bs-toast-link:focus-visible,
.bs-toast-close:focus-visible {
  outline: 2px solid var(--bs-accent);
  outline-offset: 2px;
}

/* Responsive Panel (<dialog>): Right-Docked Sidepanel on Tablet/Desktop, Bottom Sheet on Mobile */
.bs-sheet-handle {
  display: none;
  width: 2.5rem;
  height: 0.25rem;
  border-radius: 999px;
  background: var(--bs-border-strong);
  margin: 0.5rem auto 0;
  flex-shrink: 0;
}

dialog.bs-dialog {
  container: bs-panel / inline-size;
  position: fixed;
  inset-block: 0;
  inset-inline-start: auto;
  inset-inline-end: 0;
  margin: 0;
  margin-inline-start: auto;
  inline-size: clamp(22rem, 34dvw, 31rem);
  max-inline-size: 100dvw;
  block-size: 100dvh;
  max-block-size: 100dvh;
  padding: 0;
  border: none;
  border-inline-start: 1px solid var(--bs-border);
  border-radius: 0;
  background: var(--bs-bg);
  color: var(--bs-text);
  box-shadow: var(--bs-shadow-panel);
  overflow: hidden;
  opacity: 0;
  transition-property: opacity, transform, display, overlay;
  transition-duration: 0.24s;
  transition-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  transition-behavior: allow-discrete;
}

@media (prefers-reduced-motion: no-preference) {
  dialog.bs-dialog {
    transform: translateX(100%);
  }
}

dialog.bs-dialog[open] {
  display: flex;
  flex-direction: column;
  opacity: 1;
}

@starting-style {
  dialog.bs-dialog[open] {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: no-preference) {
  dialog.bs-dialog[open] {
    transform: translateX(0);
  }
  @starting-style {
    dialog.bs-dialog[open] {
      transform: translateX(100%);
    }
  }
}

/* Mobile Portrait Bottom Sheet (< 640px) */
@media (max-width: 39.99em) {
  .bs-sheet-handle {
    display: block;
  }

  dialog.bs-dialog {
    inset-inline: 0;
    inset-block-start: auto;
    inset-block-end: 0;
    margin: 0;
    inline-size: 100dvw;
    max-inline-size: 100dvw;
    block-size: min(92dvh, 100dvh);
    max-block-size: 100dvh;
    border-inline-start: none;
    border-block-start: 1px solid var(--bs-border);
    border-radius: 1rem 1rem 0 0;
    box-shadow: 0 -16px 48px rgba(2, 6, 23, 0.42);
  }

  @media (prefers-reduced-motion: no-preference) {
    dialog.bs-dialog {
      transform: translateY(100%);
    }
    dialog.bs-dialog[open] {
      transform: translateY(0);
    }
    @starting-style {
      dialog.bs-dialog[open] {
        transform: translateY(100%);
      }
    }
  }
}

/* Ultra-compact phones & short screens: maximize usable height */
@media (max-width: 23em), (max-height: 35em) {
  .bs-sheet-handle {
    display: none;
  }

  dialog.bs-dialog {
    block-size: 100dvh;
    border-radius: 0;
    border-block-start: none;
  }
}

@media (max-height: 32.5em) and (min-width: 40em) {
  dialog.bs-dialog {
    inline-size: min(36rem, 100dvw);
  }
}

dialog.bs-dialog:modal {
  overscroll-behavior: contain;
}

dialog.bs-dialog::backdrop {
  background-color: transparent;
  backdrop-filter: blur(0px);
  overflow: hidden;
  overscroll-behavior: contain;
  transition-property: background-color, backdrop-filter, display, overlay;
  transition-duration: 0.24s;
  transition-timing-function: ease-out;
  transition-behavior: allow-discrete;
}

dialog.bs-dialog[open]::backdrop {
  background-color: var(--bs-backdrop);
  backdrop-filter: blur(3px);
}

@starting-style {
  dialog.bs-dialog[open]::backdrop {
    background-color: transparent;
    backdrop-filter: blur(0px);
  }
}

@media (prefers-reduced-motion: reduce) {
  dialog.bs-dialog,
  dialog.bs-dialog::backdrop {
    transition-duration: 0.1s;
  }
}

/* Header */
.bs-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: max(0.75rem, env(safe-area-inset-top, 0px)) max(1.25rem, env(safe-area-inset-right, 0px))
    0.75rem max(1.25rem, env(safe-area-inset-left, 0px));
  border-bottom: 1px solid var(--bs-border);
  background: var(--bs-header-bg);
  flex-shrink: 0;
}

.bs-brand {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
}

.bs-brand-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.125rem;
  height: 2.125rem;
  border-radius: 0.625rem;
  background: linear-gradient(135deg, var(--bs-accent), #3b82f6);
  color: #ffffff;
  flex-shrink: 0;
  box-shadow: 0 4px 12px rgba(20, 184, 166, 0.28);
}

.bs-title {
  margin: 0;
  font-size: clamp(0.95rem, 0.9rem + 0.35vw, 1.05rem);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.2;
  text-wrap: balance;
  overflow-wrap: break-word;
}

.bs-subtitle {
  margin: 0.125rem 0 0;
  font-size: 0.75rem;
  color: var(--bs-muted);
  line-height: 1.3;
  text-wrap: pretty;
  overflow-wrap: break-word;
}

.bs-close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2rem;
  min-height: 2rem;
  border: 1px solid var(--bs-border);
  border-radius: 0.5rem;
  background: var(--bs-bg-elevated);
  color: var(--bs-text-secondary);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.bs-close-btn:hover {
  background: var(--bs-surface-hover);
  border-color: var(--bs-border-strong);
  color: var(--bs-text);
}

/* Form & Scrollable Body */
.bs-form {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  margin: 0;
}

.bs-body {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding-block: 1rem;
  scrollbar-width: thin;
  padding: 0.875rem max(1.25rem, env(safe-area-inset-right, 0px)) 1rem
    max(1.25rem, env(safe-area-inset-left, 0px));
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.bs-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.bs-section-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--bs-muted);
}

/* Detected Host App Profile Strip */
.bs-profile-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--bs-border);
  border-radius: 10px;
  background: var(--bs-bg-elevated);
}

.bs-profile-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--bs-text);
  margin-inline-end: auto;
}

.bs-profile-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.bs-cap-chip {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--bs-accent-border);
  background: var(--bs-accent-soft);
  color: var(--bs-accent);
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
}

/* Report Type Segmented Toggle (Bug | Feature) */
.bs-type-toggle {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--bs-border-strong);
  border-radius: 9px;
  background: var(--bs-bg-elevated);
}

.bs-type-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 30px;
  padding: 4px 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--bs-text-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.bs-type-btn:hover {
  color: var(--bs-text);
  background: var(--bs-surface);
}

.bs-type-btn[aria-checked="true"][data-type="bug"] {
  background: var(--bs-danger-bg);
  border-color: var(--bs-danger-border);
  color: var(--bs-danger);
}

.bs-type-btn[aria-checked="true"][data-type="feature"] {
  background: var(--bs-accent-soft);
  border-color: var(--bs-accent-border);
  color: var(--bs-accent);
}

/* Compact Project-Type-Aware Capture Pickers (kept slim so P*, Title & Description dominate) */
.bs-picker-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.bs-modes {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 3px;
  border: 1px solid var(--bs-border);
  border-radius: 8px;
  background: var(--bs-bg-elevated);
}

.bs-mode-btn {
  flex: 1 1 auto;
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 28px;
  padding: 4px 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--bs-text-secondary);
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.bs-mode-btn[hidden] {
  display: none;
}

.bs-mode-btn:hover {
  color: var(--bs-text);
  background: var(--bs-surface);
}

.bs-mode-btn[aria-pressed="true"] {
  background: var(--bs-accent-soft);
  color: var(--bs-accent);
  border-color: var(--bs-accent-border);
}

.bs-mode-hint {
  margin: 0;
  font-size: 0.7rem;
  color: var(--bs-muted);
  line-height: 1.35;
  text-wrap: pretty;
  overflow-wrap: break-word;
}

/* Auto-Captured Telemetry Summary Badges */
.bs-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.bs-badge {
  flex: 0 1 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 3px 7px;
  border-radius: 999px;
  border: 1px solid var(--bs-border);
  background: var(--bs-bg-elevated);
  color: var(--bs-text-secondary);
  font-size: 10.5px;
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.bs-badge[hidden] {
  display: none;
}

.bs-badge[data-active="true"] {
  background: var(--bs-accent-soft);
  border-color: var(--bs-accent-border);
  color: var(--bs-accent);
}

.bs-badge[data-badge="feature_scope"] {
  background: var(--bs-accent-soft);
  border-color: var(--bs-accent-border);
  color: var(--bs-accent);
}

/* Form Inputs */
.bs-fields {
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.bs-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.bs-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--bs-text-secondary);
}

.bs-input,
.bs-textarea {
  width: 100%;
  padding: 9px 12px;
  border: 1px solid var(--bs-border-strong);
  border-radius: 9px;
  background: var(--bs-bg-elevated);
  color: var(--bs-text);
  font: inherit;
  font-size: 13.5px;
  line-height: 1.4;
  transition: border-color 0.14s ease, box-shadow 0.14s ease, background-color 0.14s ease;
}

.bs-input::placeholder,
.bs-textarea::placeholder {
  color: var(--bs-muted);
}

.bs-input:focus,
.bs-textarea:focus {
  border-color: var(--bs-accent);
}

.bs-textarea {
  min-height: 112px;
  resize: vertical;
}

#bs-title-input {
  font-size: 14px;
  font-weight: 500;
  padding: 10px 12px;
}

/* Bold, WCAG-AA/AAA-Verified P1\u2013P5 Priority Radiogroup (above Title) */
.bs-priority-group {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 6px;
}

.bs-priority-btn {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 8px 4px;
  border: 2px solid var(--bs-border-strong);
  border-radius: 10px;
  font-family: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  line-height: 1.15;
  transition: transform 0.12s ease, box-shadow 0.14s ease, background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.bs-priority-code {
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: -0.01em;
}

.bs-priority-name {
  font-size: 10px;
  font-weight: 700;
}

.bs-priority-btn:focus-visible {
  outline: 2px solid var(--bs-text);
  outline-offset: 2px;
}

/* Light Mode: vivid tinted unselected + bold saturated solid selected */
.bs-priority-btn[data-priority="p1"] { background: #fee2e2; border-color: #dc2626; color: #991b1b; }
.bs-priority-btn[data-priority="p2"] { background: #ffedd5; border-color: #ea580c; color: #9a3412; }
.bs-priority-btn[data-priority="p3"] { background: #fef3c7; border-color: #d97706; color: #78350f; }
.bs-priority-btn[data-priority="p4"] { background: #dbeafe; border-color: #2563eb; color: #1e40af; }
.bs-priority-btn[data-priority="p5"] { background: #e2e8f0; border-color: #475569; color: #1e293b; }

.bs-priority-btn[data-priority="p1"][aria-checked="true"] {
  background: #b91c1c;
  border-color: #7f1d1d;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(185, 28, 28, 0.36);
}
.bs-priority-btn[data-priority="p2"][aria-checked="true"] {
  background: #c2410c;
  border-color: #7c2d12;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(194, 65, 12, 0.36);
}
.bs-priority-btn[data-priority="p3"][aria-checked="true"] {
  background: #f59e0b;
  border-color: #b45309;
  color: #0f172a;
  box-shadow: 0 3px 10px rgba(217, 119, 6, 0.34);
}
.bs-priority-btn[data-priority="p4"][aria-checked="true"] {
  background: #1d4ed8;
  border-color: #1e3a8a;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(29, 78, 216, 0.34);
}
.bs-priority-btn[data-priority="p5"][aria-checked="true"] {
  background: #475569;
  border-color: #1e293b;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(71, 85, 105, 0.3);
}

.bs-priority-desc[data-priority="p1"] { background: #fee2e2; border-color: #dc2626; border-inline-start-width: 4px; color: #7f1d1d; }
.bs-priority-desc[data-priority="p2"] { background: #ffedd5; border-color: #ea580c; border-inline-start-width: 4px; color: #7c2d12; }
.bs-priority-desc[data-priority="p3"] { background: #fef3c7; border-color: #d97706; border-inline-start-width: 4px; color: #78350f; }
.bs-priority-desc[data-priority="p4"] { background: #dbeafe; border-color: #2563eb; border-inline-start-width: 4px; color: #1e3a8a; }
.bs-priority-desc[data-priority="p5"] { background: #e2e8f0; border-color: #475569; border-inline-start-width: 4px; color: #1e293b; }

/* Dark Mode: vivid tinted unselected + bold saturated solid selected */
:host([data-theme="dark"]) .bs-priority-btn[data-priority="p1"] { background: #3b1219; border-color: #ef4444; color: #fca5a5; }
:host([data-theme="dark"]) .bs-priority-btn[data-priority="p2"] { background: #3d1d0c; border-color: #f97316; color: #fdba74; }
:host([data-theme="dark"]) .bs-priority-btn[data-priority="p3"] { background: #3b2c08; border-color: #eab308; color: #fde047; }
:host([data-theme="dark"]) .bs-priority-btn[data-priority="p4"] { background: #10244d; border-color: #3b82f6; color: #93c5fd; }
:host([data-theme="dark"]) .bs-priority-btn[data-priority="p5"] { background: #1e293b; border-color: #64748b; color: #cbd5e1; }

:host([data-theme="dark"]) .bs-priority-btn[data-priority="p1"][aria-checked="true"] {
  background: #dc2626;
  border-color: #fca5a5;
  color: #ffffff;
  box-shadow: 0 3px 12px rgba(220, 38, 38, 0.45);
}
:host([data-theme="dark"]) .bs-priority-btn[data-priority="p2"][aria-checked="true"] {
  background: #f97316;
  border-color: #fed7aa;
  color: #090b10;
  box-shadow: 0 3px 12px rgba(249, 115, 22, 0.42);
}
:host([data-theme="dark"]) .bs-priority-btn[data-priority="p3"][aria-checked="true"] {
  background: #eab308;
  border-color: #fef08a;
  color: #090b10;
  box-shadow: 0 3px 12px rgba(234, 179, 8, 0.4);
}
:host([data-theme="dark"]) .bs-priority-btn[data-priority="p4"][aria-checked="true"] {
  background: #2563eb;
  border-color: #93c5fd;
  color: #ffffff;
  box-shadow: 0 3px 12px rgba(37, 99, 235, 0.42);
}
:host([data-theme="dark"]) .bs-priority-btn[data-priority="p5"][aria-checked="true"] {
  background: #64748b;
  border-color: #cbd5e1;
  color: #ffffff;
  box-shadow: 0 3px 10px rgba(100, 116, 139, 0.35);
}

:host([data-theme="dark"]) .bs-priority-desc[data-priority="p1"] { background: #3b1219; border-color: #ef4444; color: #fecaca; }
:host([data-theme="dark"]) .bs-priority-desc[data-priority="p2"] { background: #3d1d0c; border-color: #f97316; color: #fed7aa; }
:host([data-theme="dark"]) .bs-priority-desc[data-priority="p3"] { background: #3b2c08; border-color: #eab308; color: #fef08a; }
:host([data-theme="dark"]) .bs-priority-desc[data-priority="p4"] { background: #10244d; border-color: #3b82f6; color: #bfdbfe; }
:host([data-theme="dark"]) .bs-priority-desc[data-priority="p5"] { background: #1e293b; border-color: #64748b; color: #e2e8f0; }

@media (prefers-color-scheme: dark) {
  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p1"] { background: #3b1219; border-color: #ef4444; color: #fca5a5; }
  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p2"] { background: #3d1d0c; border-color: #f97316; color: #fdba74; }
  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p3"] { background: #3b2c08; border-color: #eab308; color: #fde047; }
  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p4"] { background: #10244d; border-color: #3b82f6; color: #93c5fd; }
  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p5"] { background: #1e293b; border-color: #64748b; color: #cbd5e1; }

  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p1"][aria-checked="true"] {
    background: #dc2626;
    border-color: #fca5a5;
    color: #ffffff;
    box-shadow: 0 3px 12px rgba(220, 38, 38, 0.45);
  }
  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p2"][aria-checked="true"] {
    background: #f97316;
    border-color: #fed7aa;
    color: #090b10;
    box-shadow: 0 3px 12px rgba(249, 115, 22, 0.42);
  }
  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p3"][aria-checked="true"] {
    background: #eab308;
    border-color: #fef08a;
    color: #090b10;
    box-shadow: 0 3px 12px rgba(234, 179, 8, 0.4);
  }
  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p4"][aria-checked="true"] {
    background: #2563eb;
    border-color: #93c5fd;
    color: #ffffff;
    box-shadow: 0 3px 12px rgba(37, 99, 235, 0.42);
  }
  :host([data-theme="auto"]) .bs-priority-btn[data-priority="p5"][aria-checked="true"] {
    background: #64748b;
    border-color: #cbd5e1;
    color: #ffffff;
    box-shadow: 0 3px 10px rgba(100, 116, 139, 0.35);
  }

  :host([data-theme="auto"]) .bs-priority-desc[data-priority="p1"] { background: #3b1219; border-color: #ef4444; color: #fecaca; }
  :host([data-theme="auto"]) .bs-priority-desc[data-priority="p2"] { background: #3d1d0c; border-color: #f97316; color: #fed7aa; }
  :host([data-theme="auto"]) .bs-priority-desc[data-priority="p3"] { background: #3b2c08; border-color: #eab308; color: #fef08a; }
  :host([data-theme="auto"]) .bs-priority-desc[data-priority="p4"] { background: #10244d; border-color: #3b82f6; color: #bfdbfe; }
  :host([data-theme="auto"]) .bs-priority-desc[data-priority="p5"] { background: #1e293b; border-color: #64748b; color: #e2e8f0; }
}

.bs-priority-desc {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  padding: 0.5rem 0.625rem;
  border: 1.5px solid var(--bs-border-strong);
  border-radius: 0.5625rem;
  font-size: 0.75rem;
  font-weight: 500;
  line-height: 1.35;
  text-wrap: pretty;
  overflow-wrap: break-word;
}

.bs-priority-desc-icon {
  flex-shrink: 0;
  margin-top: 1px;
}

.bs-priority-desc strong {
  font-weight: 800;
}

@media (prefers-reduced-motion: no-preference) {
  .bs-priority-btn:hover {
    transform: translateY(-1px);
  }
}

@media (forced-colors: active) {
  .bs-priority-btn[aria-checked="true"] {
    outline: 3px solid Highlight;
    outline-offset: -3px;
  }
  .bs-priority-desc {
    border: 2px solid CanvasText;
  }
}

/* Compact Paste / Drag-and-Drop Bar + Unified Selected Objects & Attached Images List */
.bs-dropzone {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.bs-dropzone-btn {
  width: 100%;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 30px;
  padding: 5px 10px;
  border: 1px dashed var(--bs-border-strong);
  border-radius: 8px;
  background: var(--bs-bg-elevated);
  color: var(--bs-text-secondary);
  font-family: inherit;
  font-size: 11.5px;
  font-weight: 600;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.bs-dropzone-btn:hover,
.bs-dropzone-btn[data-drag-active="true"] {
  border-color: var(--bs-accent);
  background: var(--bs-accent-soft);
  color: var(--bs-text);
}

.bs-dropzone-sub {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--bs-muted);
}

.bs-file-input {
  display: none;
}

.bs-captured-items {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.bs-captured-items[hidden] {
  display: none;
}

.bs-item-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 6px 5px 9px;
  border: 1px solid var(--bs-border-strong);
  border-radius: 8px;
  background: var(--bs-bg-elevated);
  color: var(--bs-text);
  font-size: 11.5px;
}

.bs-item-chip[data-kind="object"] {
  border-color: var(--bs-accent-border);
  background: var(--bs-accent-soft);
}

.bs-item-chip[data-selection-kind="full_page"] {
  border-color: var(--bs-accent);
  background: var(--bs-accent-soft);
}

.bs-item-chip[data-selection-kind="region"] {
  border-style: dashed;
  border-color: var(--bs-accent-border);
  background: var(--bs-accent-soft);
}

.bs-item-chip[data-highlighted="true"] {
  box-shadow: 0 0 0 2px var(--bs-ring);
  border-color: var(--bs-accent);
}

.bs-item-chip:focus-visible {
  outline: 2px solid var(--bs-accent);
  outline-offset: 2px;
}

.bs-item-chip[data-kind="image"] {
  border-color: var(--bs-border-strong);
  background: var(--bs-surface);
}

.bs-item-kind-pill {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bs-bg);
  border: 1px solid var(--bs-border);
  color: var(--bs-text-secondary);
  flex-shrink: 0;
}

.bs-attachment-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

.bs-attachment-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bs-attachment-size {
  font-size: 10.5px;
  color: var(--bs-muted);
  white-space: nowrap;
  flex-shrink: 0;
}

.bs-chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--bs-text-secondary);
  cursor: pointer;
  flex-shrink: 0;
}

.bs-chip-remove:hover {
  background: var(--bs-danger-bg);
  color: var(--bs-danger);
  border-color: var(--bs-danger-border);
}

.bs-attachment-error {
  margin: 0;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--bs-danger);
}

.bs-attachment-error:empty {
  display: none;
}

/* Status Banner */
.bs-status {
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid var(--bs-border);
  background: var(--bs-bg-elevated);
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.4;
  word-break: break-word;
}

.bs-status:empty {
  display: none;
}

.bs-status[data-kind="error"] {
  color: var(--bs-danger);
  background: var(--bs-danger-bg);
  border-color: var(--bs-danger-border);
}

.bs-status[data-kind="success"] {
  color: var(--bs-success);
  background: var(--bs-success-bg);
  border-color: var(--bs-success-border);
}

.bs-status[data-kind="progress"] {
  color: var(--bs-muted);
}

/* Sticky Action Footer */
.bs-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.625rem;
  padding: 0.75rem max(1.25rem, env(safe-area-inset-right, 0px))
    max(0.75rem, env(safe-area-inset-bottom, 0px)) max(1.25rem, env(safe-area-inset-left, 0px));
  border-top: 1px solid var(--bs-border);
  background: var(--bs-footer-bg);
  flex-shrink: 0;
}

.bs-footer-hint {
  font-size: 0.71875rem;
  color: var(--bs-muted);
}

.bs-footer-actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.bs-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 9px 14px;
  border-radius: 9px;
  border: 1px solid var(--bs-border-strong);
  background: var(--bs-bg-elevated);
  color: var(--bs-text);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.bs-btn:hover:not(:disabled) {
  background: var(--bs-surface-hover);
}

.bs-btn-primary {
  background: var(--bs-accent);
  border-color: var(--bs-accent);
  color: var(--bs-accent-text);
}

.bs-btn-primary:hover:not(:disabled) {
  background: var(--bs-accent-hover);
  border-color: var(--bs-accent-hover);
}

.bs-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* Bottom-Center Host Toast Notification (popover="manual" + fallback) */
.bs-toast-region {
  position: fixed;
  inset-inline: 0;
  bottom: max(1rem, env(safe-area-inset-bottom, 0px));
  z-index: 2147483646;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-inline: max(0.75rem, env(safe-area-inset-left, 0px))
    max(0.75rem, env(safe-area-inset-right, 0px));
  pointer-events: none;
}

.bs-toast {
  inset: auto;
  margin: 0;
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.625rem;
  inline-size: max-content;
  max-inline-size: min(
    35rem,
    calc(100dvw - 1.5rem - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px))
  );
  padding: 0.6875rem 0.875rem;
  border-radius: 0.75rem;
  border: 1.5px solid var(--bs-success-border);
  background: var(--bs-trigger-bg);
  backdrop-filter: blur(14px);
  color: var(--bs-text);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: break-word;
  box-shadow: var(--bs-shadow-toast);
  pointer-events: auto;
  opacity: 0;
  transition-property: opacity, transform, display, overlay;
  transition-duration: 0.22s;
  transition-timing-function: cubic-bezier(0.16, 1, 0.3, 1);
  transition-behavior: allow-discrete;
}

.bs-toast[popover] {
  position: fixed;
  left: 50%;
  bottom: max(1rem, env(safe-area-inset-bottom, 0px));
  transform: translate(-50%, 10px);
}

.bs-toast:is(:popover-open, .bs-toast-visible) {
  display: flex;
  opacity: 1;
}

.bs-toast[popover]:is(:popover-open, .bs-toast-visible) {
  transform: translate(-50%, 0);
}

@starting-style {
  .bs-toast:is(:popover-open, .bs-toast-visible) {
    opacity: 0;
  }
  .bs-toast[popover]:is(:popover-open, .bs-toast-visible) {
    transform: translate(-50%, 10px);
  }
}

.bs-toast[hidden] {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .bs-toast {
    transition-duration: 0.08s;
  }
  .bs-toast[popover],
  .bs-toast[popover]:is(:popover-open, .bs-toast-visible) {
    transform: translateX(-50%);
  }
}

.bs-toast-icon {
  color: var(--bs-success);
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

.bs-toast-text {
  font-variant-numeric: tabular-nums;
}

.bs-toast-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-inline-start: 2px;
}

.bs-toast-link {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid var(--bs-accent-border);
  background: var(--bs-accent-soft);
  color: var(--bs-accent);
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}

.bs-toast-link:hover {
  background: var(--bs-accent);
  border-color: var(--bs-accent);
  color: var(--bs-accent-text);
}

.bs-toast-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--bs-border);
  border-radius: 7px;
  background: var(--bs-bg-elevated);
  color: var(--bs-text-secondary);
  cursor: pointer;
  flex-shrink: 0;
}

.bs-toast-close:hover {
  background: var(--bs-surface-hover);
  color: var(--bs-text);
}

@media (forced-colors: active) {
  .bs-toast {
    border: 2px solid CanvasText;
  }
}

@media (pointer: coarse) {
  .bs-trigger,
  .bs-close-btn,
  .bs-btn,
  .bs-type-btn,
  .bs-mode-btn,
  .bs-priority-btn,
  .bs-dropzone-btn,
  .bs-input,
  .bs-toast-link,
  .bs-toast-close {
    min-height: 44px;
  }
  .bs-close-btn,
  .bs-toast-close,
  .bs-chip-remove {
    min-width: 44px;
    min-height: 44px;
  }
}

/* Prevent iOS Safari auto-zoom on focus */
@media (pointer: coarse), (max-width: 40em) {
  .bs-input,
  .bs-textarea {
    font-size: max(1rem, 16px);
  }
}

/* Container-Driven Internal Adaptation (works at any viewport width & 200% zoom) */
@container bs-panel (inline-size < 24rem) {
  .bs-header,
  .bs-body,
  .bs-footer {
    padding-inline: max(0.875rem, env(safe-area-inset-left, 0px))
      max(0.875rem, env(safe-area-inset-right, 0px));
  }
  .bs-modes {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 5.5rem), 1fr));
  }
  .bs-mode-btn {
    text-align: center;
    padding-inline: 0.25rem;
  }
  .bs-priority-name {
    display: none;
  }
  .bs-footer {
    justify-content: stretch;
  }
  .bs-footer-hint {
    display: none;
  }
  .bs-footer-actions {
    flex: 1 1 100%;
  }
  .bs-footer-actions .bs-btn {
    flex: 1 1 0;
  }
}

@container bs-panel (inline-size < 19.5rem) {
  .bs-priority-group {
    grid-template-columns: repeat(auto-fit, minmax(3.25rem, 1fr));
  }
}

@container bs-panel (inline-size >= 31rem) {
  .bs-dropzone-btn {
    flex-direction: row;
    text-align: start;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
  }
}

/* Short Landscape Viewports (e.g. Pixel 8a landscape 915x412, iPhone landscape 667x375) */
@media (max-height: 32.5em) {
  .bs-header {
    padding-block: max(0.45rem, env(safe-area-inset-top, 0px)) 0.45rem;
  }
  .bs-subtitle {
    display: none;
  }
  .bs-brand-mark {
    width: 1.75rem;
    height: 1.75rem;
  }
  .bs-body {
    padding-block: 0.625rem;
    gap: 0.625rem;
  }
  .bs-fields {
    gap: 0.625rem;
  }
  .bs-textarea {
    min-height: 3.5rem;
  }
  .bs-dropzone-btn {
    padding: 0.5rem 0.75rem;
    flex-direction: row;
    gap: 0.5rem;
  }
  .bs-footer {
    padding-block: 0.45rem max(0.45rem, env(safe-area-inset-bottom, 0px));
  }
}

/* Mobile Toast Wrapping (<= 512px) */
@media (max-width: 32em) {
  .bs-toast {
    inline-size: calc(
      100dvw - 1.5rem - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)
    );
    justify-content: space-between;
  }
  .bs-toast-text {
    flex: 1 1 auto;
    min-inline-size: 0;
  }
  .bs-toast-actions {
    flex: 1 1 auto;
    flex-wrap: wrap;
    margin-inline-start: 0;
  }
}
`;var Ze="bug-smasher-widget",Ke=8e3,k;(function(t){t.FullViewport="full_viewport",t.PickObject="pick_object",t.GroupMarquee="group_marquee"})(k||(k={}));var qt=200,se="http://www.w3.org/2000/svg";function ye(t,e,s=2){let r=t.createElementNS(se,"svg");return r.setAttribute("viewBox","0 0 24 24"),r.setAttribute("width",String(e)),r.setAttribute("height",String(e)),r.setAttribute("aria-hidden","true"),r.setAttribute("fill","none"),r.setAttribute("stroke","currentColor"),r.setAttribute("stroke-width",String(s)),r.setAttribute("stroke-linecap","round"),r.setAttribute("stroke-linejoin","round"),r}function V(t,e,s){let r=t.createElementNS(se,"path");r.setAttribute("d",s),e.appendChild(r)}function Vt(t,e,s=15){let r=ye(t,s,2.25);switch(e){case z.Octagon:{let i=t.createElementNS(se,"polygon");i.setAttribute("points","7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86"),r.appendChild(i),V(t,r,"M12 8v4"),V(t,r,"M12 16h.01");break}case z.Triangle:{let i=t.createElementNS(se,"polygon");i.setAttribute("points","12 3 22 20 2 20"),r.appendChild(i),V(t,r,"M12 9v4"),V(t,r,"M12 17h.01");break}case z.Diamond:{let i=t.createElementNS(se,"polygon");i.setAttribute("points","12 2 22 12 12 22 2 12"),r.appendChild(i),V(t,r,"M8 12h8");break}case z.Circle:{let i=t.createElementNS(se,"circle");i.setAttribute("cx","12"),i.setAttribute("cy","12"),i.setAttribute("r","9"),r.appendChild(i),V(t,r,"m8.5 11.5 3.5 3.5 3.5-3.5");break}case z.Square:{let i=t.createElementNS(se,"rect");i.setAttribute("x","4"),i.setAttribute("y","4"),i.setAttribute("width","16"),i.setAttribute("height","16"),i.setAttribute("rx","2"),r.appendChild(i),V(t,r,"M12 9v6"),V(t,r,"M9 12h6");break}}return r}function Xt(t,e=16){let s=ye(t,e),r=t.createElementNS(se,"rect");r.setAttribute("x","7"),r.setAttribute("y","7"),r.setAttribute("width","10"),r.setAttribute("height","12"),r.setAttribute("rx","5"),s.appendChild(r);let i=[["9","4","10","7"],["15","4","14","7"],["4","11","7","11"],["17","11","20","11"],["4","15","7","15"],["17","15","20","15"]];for(let[n,o,a,c]of i){let l=t.createElementNS(se,"line");l.setAttribute("x1",n),l.setAttribute("y1",o),l.setAttribute("x2",a),l.setAttribute("y2",c),s.appendChild(l)}return s}function Be(t,e=16){let s=ye(t,e);return V(t,s,"M18 6 6 18"),V(t,s,"m6 6 12 12"),s}function qr(t){let e=ye(t,15);return V(t,e,"M22 2 11 13"),V(t,e,"M22 2 15 22 11 13 2 9Z"),e}function Vr(t){let e=ye(t,17),s=t.createElementNS(se,"circle");return s.setAttribute("cx","12"),s.setAttribute("cy","12"),s.setAttribute("r","10"),e.appendChild(s),V(t,e,"m9 12 2 2 4-4"),e}function Xr(t){let e=ye(t,18),s=t.createElementNS(se,"rect");s.setAttribute("x","3"),s.setAttribute("y","4"),s.setAttribute("width","18"),s.setAttribute("height","16"),s.setAttribute("rx","2"),e.appendChild(s);let r=t.createElementNS(se,"circle");return r.setAttribute("cx","8.5"),r.setAttribute("cy","9"),r.setAttribute("r","1.5"),e.appendChild(r),V(t,e,"m21 15-5-5L5 20"),e}function Yr(t,e){let s=ye(t,14);if(e===k.FullViewport){let r=t.createElementNS(se,"rect");r.setAttribute("x","3"),r.setAttribute("y","4"),r.setAttribute("width","18"),r.setAttribute("height","16"),r.setAttribute("rx","2"),s.appendChild(r),V(t,s,"M3 9h18")}else if(e===k.PickObject)V(t,s,"m4 4 7 16 2.5-6.5L20 11Z"),V(t,s,"m13.5 13.5 5 5");else{let r=t.createElementNS(se,"rect");r.setAttribute("x","4"),r.setAttribute("y","4"),r.setAttribute("width","16"),r.setAttribute("height","16"),r.setAttribute("rx","2"),r.setAttribute("stroke-dasharray","3 3"),s.appendChild(r),V(t,s,"M9 12h6"),V(t,s,"M12 9v6")}return s}function Je(t){let e=t?.touchFriendly===!0;if(!t)return[{mode:k.FullViewport,label:"Full Page",ariaLabel:"Capture the full visible page",visible:!0},{mode:k.PickObject,label:"Pick Element",ariaLabel:"Pick a single DOM element",visible:!0},{mode:k.GroupMarquee,label:"Select Region",ariaLabel:"Select a region of multiple elements",visible:!0}];switch(t.paradigm){case _.WebCanvas3dWasm:return[{mode:k.FullViewport,label:"Full Frame",ariaLabel:"Capture the full 3D canvas and HUD frame",visible:!0},{mode:k.PickObject,label:e?"Tap 3D / HUD":"Pick 3D / HUD",ariaLabel:"Pick a 3D scene object or HUD element",visible:!0},{mode:k.GroupMarquee,label:e?"Drag Box":"Box Select",ariaLabel:"Drag a box across multiple 3D objects or HUD controls",visible:!0}];case _.WebHybridDataApp:return[{mode:k.FullViewport,label:"Full View",ariaLabel:"Capture the full view including UI and canvases",visible:!0},{mode:k.PickObject,label:e?"Tap UI / Chart":"Pick UI / Chart",ariaLabel:"Pick a DOM element or 2D chart canvas",visible:!0},{mode:k.GroupMarquee,label:e?"Drag Region":"Group Region",ariaLabel:"Group multiple UI elements and charts in a region",visible:!0}];case _.NativeWindowsEgui:return[{mode:k.FullViewport,label:"Full Window",ariaLabel:"Capture the full native window",visible:!0},{mode:k.PickObject,label:"Pick Element",ariaLabel:"Pick an element (unavailable on native window)",visible:!1},{mode:k.GroupMarquee,label:"Select Region",ariaLabel:"Select region (unavailable on native window)",visible:!1}];case _.NativeAndroidEgui:return[{mode:k.FullViewport,label:"Full Screen",ariaLabel:"Capture the full Android screen",visible:!0},{mode:k.PickObject,label:"Tap Element",ariaLabel:"Tap an element (unavailable on Android native)",visible:!1},{mode:k.GroupMarquee,label:"Drag Region",ariaLabel:"Drag region (unavailable on Android native)",visible:!1}];case _.WebDom:case _.Generic:default:{let s=t.capabilities.includes(w.DomInspection)||t.capabilities.includes(w.WebGl)||t.capabilities.includes(w.WebGpu)||t.capabilities.includes(w.Canvas2d);return[{mode:k.FullViewport,label:"Full Page",ariaLabel:"Capture the full visible page",visible:!0},{mode:k.PickObject,label:e?"Tap Element":"Pick Element",ariaLabel:"Pick a single DOM element with computed CSS",visible:s},{mode:k.GroupMarquee,label:e?"Drag Area":"Select Region",ariaLabel:"Drag across multiple DOM elements to group them",visible:s}]}}}function ht(t,e){let s=e?.capabilities.includes(w.WebGl)||e?.capabilities.includes(w.WebGpu),r=e?.capabilities.includes(w.Canvas2d),i=e?.paradigm===_.NativeWindowsEgui||e?.paradigm===_.NativeAndroidEgui;return t===null?i?"Optional: capture the full window context, or submit directly with screenshot & logs.":s?"Optional: select Full Frame, pick multiple 3D/HUD items, or drag multiple regions.":"Optional: select Full Page, pick multiple elements, or drag multiple regions.":t===k.FullViewport?i?"Attaches full-frame capture context alongside screenshot and diagnostics.":"Captures <html> DOM selector, attributes & computed CSS (at most one Full Page entry).":t===k.PickObject?s?"Pick one or more HUD DOM elements (with computed CSS) or 3D WebGL/WebGPU scene objects.":r?"Pick one or more DOM elements (with computed CSS) or 2D chart canvases.":"Pick one or more UI elements to capture their DOM selector, attributes, and computed CSS.":s?"Drag one or more selection boxes across DOM controls or 3D scene objects.":"Drag one or more selection boxes across UI elements to capture them together with CSS."}async function Kr(t){return typeof t.arrayBuffer=="function"?new Uint8Array(await t.arrayBuffer()):new Promise((e,s)=>{let r=new FileReader;r.onload=()=>{r.result instanceof ArrayBuffer?e(new Uint8Array(r.result)):s(new Error("Failed to read file bytes"))},r.onerror=()=>{s(r.error??new Error("FileReader error"))},r.readAsArrayBuffer(t)})}function Yt(t){if(!t)return"Auto-captures screenshot, logs & diagnostics";switch(t.paradigm){case _.WebCanvas3dWasm:return"Auto-captures 3D frame, WebGL/WebGPU, CSS & WASM";case _.WebHybridDataApp:return t.capabilities.includes(w.WasmRuntime)?"Auto-captures view, DOM + CSS, Canvas & WASM":"Auto-captures view, DOM + CSS & 2D Canvas";case _.NativeWindowsEgui:return"Auto-captures window, logs & crash diagnostics";case _.NativeAndroidEgui:return"Auto-captures screen, logcat & diagnostics";case _.WebDom:default:return"Auto-captures page, DOM + CSS & network logs"}}function Jr(t){if(!t)return[];let e=[];return t.capabilities.includes(w.DomInspection)&&e.push(t.capabilities.includes(w.ComputedCss)?"DOM + CSS":"DOM"),t.capabilities.includes(w.WebGpu)?e.push("WebGPU"):t.capabilities.includes(w.WebGl)&&e.push("WebGL 3D"),t.capabilities.includes(w.Canvas2d)&&e.push("2D Canvas"),t.capabilities.includes(w.WasmRuntime)&&e.push("WASM"),t.touchFriendly&&e.push("Touch UI"),e}function Zr(t){return t<1024?`${t} B`:t<1024*1024?`${(t/1024).toFixed(1)} KB`:`${(t/(1024*1024)).toFixed(2)} MB`}function Kt(t){let e=t.split("+").map(r=>r.trim().toLowerCase()).filter(r=>r.length>0),s=e[e.length-1]??"b";return{ctrl:e.includes("ctrl")||e.includes("control"),shift:e.includes("shift"),alt:e.includes("alt"),meta:e.includes("meta")||e.includes("cmd")||e.includes("command"),key:s}}function Qr(t,e){return t.ctrlKey===e.ctrl&&t.shiftKey===e.shift&&t.altKey===e.alt&&t.metaKey===e.meta&&t.key.toLowerCase()===e.key}function Jt(t){let e=t.trim();return e?`${e} \u2014 open Bug Smasher report panel`:"Open Bug Smasher report panel"}var es=typeof HTMLElement<"u"?HTMLElement:class{},Qe=class extends es{shadow;client=null;ownsClient=!1;onSubmitted;endpointUrl="";dashboardUrlOverride;corner=xe.BottomRight;theme=ve.Auto;triggerLabel="Report Bug";parsedHotkey=Kt("Ctrl+Shift+B");toastDurationMs=Ke;reportType=U.Bug;captureMode=null;selectedFullPage=!1;fullPageDescriptor=null;selectedElements=[];selectedRegions=[];regionCounter=0;highlightTimer=null;selectedPriority=S.P3;hostProfile=null;captureTarget;capturedScreenshot;screenshotCapturePromise=null;attachedImages=[];submitting=!1;dragDepth=0;triggerBtn;triggerTextSpan;dialogEl;headingEl;subtitleEl;profileStripEl;profileSummaryEl;profileChipsEl;typeButtons=new Map;modeButtons=new Map;modeHint;objectsBadge;logsBadge;networkBadge;canvasBadge;wasmBadge;imagesBadge;featureScopeBadge;formEl;priorityButtons=new Map;priorityDescEl;titleInput;descriptionInput;dropzoneBtn;fileInput;capturedItemsEl;attachmentErrorEl;statusRegion;submitBtn;submitTextEl;toastRegionEl;toastEl;toastTextSpan;toastDetailLink;toastQueueLink;toastLiveRegionEl;toastTimer=null;toastRemainingMs=Ke;toastStartedAt=0;toastHovered=!1;toastFocused=!1;lastFocusedBeforeToast=null;handleGlobalKeydown=e=>{if(Qr(e,this.parsedHotkey)){e.preventDefault(),this.isDialogOpen()?this.close():this.open();return}e.key==="Escape"&&!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!this.isDialogOpen()&&this.toastEl&&!this.toastEl.hidden&&this.clearToast(!0)};constructor(){super(),this.shadow=this.attachShadow({mode:"open",delegatesFocus:!0}),this.buildDom()}connectedCallback(){this.setAttribute("data-bug-smasher-ignore","true"),this.setAttribute("data-theme",this.theme),typeof window<"u"&&window.addEventListener("keydown",this.handleGlobalKeydown)}disconnectedCallback(){typeof window<"u"&&window.removeEventListener("keydown",this.handleGlobalKeydown),this.clearHighlightTimer(),this.clearToast()}configure(e){this.ownsClient&&this.client&&this.client.destroy(),e.client?(this.client=e.client,this.ownsClient=!1):(this.client=new Pe(e),this.ownsClient=!0),this.endpointUrl=e.endpoint,this.dashboardUrlOverride=e.dashboardUrl?.trim().replace(/\/+$/,"")||void 0,this.corner=e.corner??xe.BottomRight,this.theme=e.theme??ve.Auto,this.triggerLabel=e.label??"Report Bug",this.parsedHotkey=Kt(e.hotkey??"Ctrl+Shift+B"),this.toastDurationMs=e.toastDurationMs??Ke,this.onSubmitted=e.onSubmitted,this.triggerBtn.setAttribute("data-corner",this.corner),this.triggerBtn.setAttribute("aria-label",Jt(this.triggerLabel)),this.triggerTextSpan.textContent=this.triggerLabel,this.setAttribute("data-theme",this.theme),this.refreshHostProfile(),this.refreshBadges()}getHostAppProfile(){return this.hostProfile}getPriority(){return this.selectedPriority}getReportType(){return this.reportType}setReportType(e){this.reportType=e;let s=e===U.Feature;for(let[r,i]of this.typeButtons.entries()){let n=r===e;i.setAttribute("aria-checked",n?"true":"false"),i.setAttribute("tabindex",n?"0":"-1")}this.headingEl.textContent=s?"Request a Feature":"Report a Bug",this.subtitleEl.textContent=s?"Visual context & reference items only (no logs or crash dumps)":Yt(this.hostProfile),this.titleInput.placeholder=s?"Summarize the feature or improvement":"Briefly summarize the issue",this.descriptionInput.placeholder=s?"Why is this valuable? Describe desired behavior or workflow":"Steps to reproduce, expected vs actual behavior",this.submitTextEl.textContent=s?"Submit Feature":"Submit Bug";for(let r of oe){let i=this.priorityButtons.get(r);if(!i)continue;let n=ze(r,e);i.setAttribute("aria-label",`${n.code} ${n.label}: ${n.description}`);let o=i.querySelector(".bs-priority-name");o&&(o.textContent=n.shortLabel)}this.setPriority(this.selectedPriority),this.refreshBadges()}removeCapturedObject(e){let s=!1;this.selectedFullPage&&this.fullPageDescriptor?.id===e&&(this.selectedFullPage=!1,this.fullPageDescriptor=null,s=!0);let r=this.selectedElements.filter(n=>n.id!==e);r.length!==this.selectedElements.length&&(this.selectedElements=r,s=!0);let i=this.selectedRegions.filter(n=>n.id!==e);if(i.length!==this.selectedRegions.length)this.selectedRegions=i,s=!0;else for(let n of this.selectedRegions){let o=n.objects.filter(a=>a.id!==e);o.length!==n.objects.length&&(n.objects=o,s=!0)}s&&((this.captureMode===k.FullViewport&&!this.selectedFullPage||this.captureMode===k.PickObject&&this.selectedElements.length===0||this.captureMode===k.GroupMarquee&&this.selectedRegions.length===0)&&(this.selectedElements.length>0?this.captureMode=k.PickObject:this.selectedRegions.length>0?this.captureMode=k.GroupMarquee:this.selectedFullPage?this.captureMode=k.FullViewport:this.captureMode=null),this.rebuildCaptureTarget(),this.syncModeButtons(),this.refreshBadges())}clearSelections(){this.selectedFullPage=!1,this.fullPageDescriptor=null,this.selectedElements=[],this.selectedRegions=[],this.regionCounter=0,this.captureMode=null,this.captureTarget=void 0,this.clearHighlightTimer(),this.syncModeButtons(),this.refreshBadges()}isFullPageSelected(){return this.selectedFullPage}getSelectedRegions(){return this.selectedRegions.map(e=>({...e,objects:[...e.objects]}))}selectFullPage(){let r=Je(this.hostProfile).find(l=>l.mode===k.FullViewport)?.label??"Full Page",i=this.hostProfile?.capabilities.includes(w.ComputedCss)??!0,a=(this.hostProfile?.paradigm===_.NativeWindowsEgui||this.hostProfile?.paradigm===_.NativeAndroidEgui?null:this.client?this.client.getObjectPicker().captureFullPage(this.ownerDocument,i,r):nt(this.ownerDocument,{includeComputedStyles:i,label:r}))??{id:$e,kind:K.FullViewport,label:r,attributes:{}},c=this.selectedFullPage;return this.selectedFullPage=!0,this.fullPageDescriptor=a,this.captureMode=k.FullViewport,this.rebuildCaptureTarget(),this.syncModeButtons(),this.refreshBadges(),c&&this.focusFullPageChip(),a}setPriority(e){this.selectedPriority=e;let s=ze(e,this.reportType);for(let[c,l]of this.priorityButtons.entries()){let d=c===e;l.setAttribute("aria-checked",d?"true":"false"),l.setAttribute("tabindex",d?"0":"-1")}this.priorityDescEl.setAttribute("data-priority",e);let r=this.ownerDocument;this.priorityDescEl.replaceChildren();let i=Vt(r,s.shape,15);i.classList.add("bs-priority-desc-icon");let n=r.createElement("span"),o=r.createElement("strong");o.textContent=`${s.code} \xB7 ${s.label}: `;let a=r.createTextNode(s.description);n.append(o,a),this.priorityDescEl.append(i,n)}getAttachedImages(){return[...this.attachedImages]}getClient(){return this.client}getCaptureMode(){return this.captureMode}setTheme(e){this.theme=e,this.setAttribute("data-theme",e)}getCaptureTarget(){return this.captureTarget}setCaptureTarget(e){if(this.selectedRegions=[],this.regionCounter=0,!e||e.objects.length===0)this.selectedFullPage=!1,this.fullPageDescriptor=null,this.selectedElements=[],this.captureTarget=e;else{let s=null,r=[];for(let i of e.objects)i.kind===K.FullViewport?s||(s=i):r.push(i);this.selectedFullPage=s!==null,this.fullPageDescriptor=s,this.selectedElements=r,this.captureTarget=e}this.syncModeButtons(),this.refreshBadges()}setCaptureMode(e){if(e===k.FullViewport){this.selectFullPage();return}this.captureMode=e,this.syncModeButtons()}isDialogOpen(){return this.dialogEl.open||this.dialogEl.hasAttribute("open")}async open(){this.clearToast(),this.setStatus("","progress"),this.setAttachmentError(""),this.refreshHostProfile(),await this.captureBackgroundScreenshot(),typeof this.dialogEl.showModal=="function"?this.dialogEl.open||this.dialogEl.showModal():this.dialogEl.setAttribute("open",""),this.refreshBadges()}close(){this.dragDepth=0,this.dropzoneBtn.setAttribute("data-drag-active","false"),typeof this.dialogEl.close=="function"&&this.dialogEl.open?this.dialogEl.close():this.dialogEl.removeAttribute("open")}destroy(){this.close(),this.clearHighlightTimer(),this.clearToast(),this.ownsClient&&this.client&&this.client.destroy(),this.client=null,this.ownsClient=!1,this.remove()}clearHighlightTimer(){this.highlightTimer!==null&&(clearTimeout(this.highlightTimer),this.highlightTimer=null)}focusFullPageChip(){let e=this.capturedItemsEl?.querySelector('[data-selection-kind="full_page"]');e&&(this.clearHighlightTimer(),e.setAttribute("data-highlighted","true"),typeof e.scrollIntoView=="function"&&e.scrollIntoView({block:"nearest"}),e.focus(),this.highlightTimer=setTimeout(()=>{e.removeAttribute("data-highlighted"),this.highlightTimer=null},900))}syncModeButtons(){for(let[e,s]of this.modeButtons.entries()){let r=!1;e===k.FullViewport?r=this.selectedFullPage:e===k.PickObject?r=this.selectedElements.length>0||this.captureMode===k.PickObject:e===k.GroupMarquee&&(r=this.selectedRegions.length>0||this.captureMode===k.GroupMarquee),s.setAttribute("aria-pressed",r?"true":"false")}this.modeHint&&(this.modeHint.textContent=ht(this.captureMode,this.hostProfile))}rebuildCaptureTarget(){if(!(this.selectedFullPage||this.selectedElements.length>0||this.selectedRegions.length>0)){this.captureTarget=void 0;return}let s=[],r=new Set,i=a=>{s.length>=qt||r.has(a.id)||(r.add(a.id),s.push(a))};this.selectedFullPage&&this.fullPageDescriptor&&i(this.fullPageDescriptor);for(let a of this.selectedElements)i(a);for(let a of this.selectedRegions)if(a.objects.length>0)for(let c of a.objects)i(c);else i({id:a.id,kind:K.MarqueeGroup,label:a.label,boundingBox:a.boundingBox,attributes:{regionWidth:String(Math.round(a.boundingBox.width)),regionHeight:String(Math.round(a.boundingBox.height))}});if(this.selectedFullPage&&this.selectedElements.length===0&&this.selectedRegions.length===0){this.captureTarget={kind:K.FullViewport,...this.fullPageDescriptor?.boundingBox?{boundingBox:this.fullPageDescriptor.boundingBox}:{},objects:s};return}if(!this.selectedFullPage&&this.selectedElements.length===1&&this.selectedRegions.length===0){let a=this.selectedElements[0];if(a){this.captureTarget={kind:a.kind,...a.boundingBox?{boundingBox:a.boundingBox}:{},objects:s};return}}let n=[];for(let a of this.selectedRegions)n.push(a.boundingBox);for(let a of this.selectedElements)a.boundingBox&&n.push(a.boundingBox);this.selectedFullPage&&this.fullPageDescriptor?.boundingBox&&n.push(this.fullPageDescriptor.boundingBox);let o=Fe(n);this.captureTarget={kind:K.MarqueeGroup,...o?{boundingBox:o}:{},objects:s}}setStatus(e,s){this.statusRegion.textContent=e,this.statusRegion.setAttribute("data-kind",s)}setAttachmentError(e){this.attachmentErrorEl.textContent=e}announceToast(e){let s=this.ownerDocument.defaultView,r=this.ownerDocument;if(typeof r.ariaNotify=="function"){r.ariaNotify(e);return}if(s&&typeof s.ariaNotify=="function"){s.ariaNotify(e);return}this.toastLiveRegionEl.textContent="",this.toastLiveRegionEl.textContent=e}showToast(e,s){this.clearToast(),this.lastFocusedBeforeToast=this.ownerDocument.activeElement instanceof HTMLElement?this.ownerDocument.activeElement:null;let r=`Submitted! Bug ID: ${e}`;this.toastTextSpan.textContent=r;let i=(n,o)=>{if(!o){n.hidden=!0,n.removeAttribute("href"),n.removeAttribute("target"),n.removeAttribute("rel");return}n.hidden=!1,n.setAttribute("href",o),(()=>{if(typeof window>"u"||!window.location?.origin)return!0;try{return new URL(o).origin!==window.location.origin}catch{return!0}})()?(n.setAttribute("target","_blank"),n.setAttribute("rel","noopener noreferrer")):(n.removeAttribute("target"),n.removeAttribute("rel"))};if(i(this.toastDetailLink,s?.detailUrl),i(this.toastQueueLink,s?.queueUrl),this.toastEl.hidden=!1,this.toastEl.classList.add("bs-toast-visible"),typeof this.toastEl.showPopover=="function")try{this.toastEl.matches(":popover-open")||this.toastEl.showPopover()}catch{}this.announceToast(s?`${r}. Actions available.`:r),this.toastHovered=!1,this.toastFocused=!1,this.toastRemainingMs=this.toastDurationMs,this.startToastTimer()}startToastTimer(){this.toastTimer!==null&&(clearTimeout(this.toastTimer),this.toastTimer=null),!(this.toastHovered||this.toastFocused||this.toastRemainingMs<=0)&&(this.toastStartedAt=Date.now(),this.toastTimer=setTimeout(()=>{this.clearToast()},this.toastRemainingMs))}pauseToastTimer(){if(this.toastTimer===null)return;clearTimeout(this.toastTimer),this.toastTimer=null;let e=Date.now()-this.toastStartedAt;this.toastRemainingMs=Math.max(0,this.toastRemainingMs-e)}clearToast(e=!1){if(this.toastTimer!==null&&(clearTimeout(this.toastTimer),this.toastTimer=null),!this.toastEl)return;let s=this.shadow.activeElement!==null&&this.toastEl.contains(this.shadow.activeElement);if(typeof this.toastEl.hidePopover=="function")try{this.toastEl.matches(":popover-open")&&this.toastEl.hidePopover()}catch{}this.toastEl.classList.remove("bs-toast-visible"),this.toastEl.hidden=!0,this.toastHovered=!1,this.toastFocused=!1,e&&s&&this.lastFocusedBeforeToast&&this.lastFocusedBeforeToast.focus(),this.lastFocusedBeforeToast=null}captureBackgroundScreenshot(){if(!this.client)return Promise.resolve();let e=this.client.captureScreenshot({documentRef:this.ownerDocument}).then(s=>{this.capturedScreenshot=s}).catch(()=>{this.capturedScreenshot=void 0}).finally(()=>{this.screenshotCapturePromise===e&&(this.screenshotCapturePromise=null)});return this.screenshotCapturePromise=e,e}refreshHostProfile(){if(!this.client){this.hostProfile=null;return}let e=this.client.getHostAppProfile(this.ownerDocument);this.hostProfile=e,this.subtitleEl.textContent=this.reportType===U.Feature?"Visual context & reference items only (no logs or crash dumps)":Yt(e),this.profileSummaryEl.textContent=e.summary;let s=this.ownerDocument;this.profileChipsEl.replaceChildren();for(let a of Jr(e)){let c=s.createElement("span");c.className="bs-cap-chip",c.textContent=a,this.profileChipsEl.appendChild(c)}let r=Je(e),i=!0;for(let a of r){let c=this.modeButtons.get(a.mode);if(!c)continue;c.hidden=!a.visible,c.setAttribute("aria-label",a.ariaLabel);let l=c.querySelector("span");l&&(l.textContent=a.label),a.mode===this.captureMode&&!a.visible&&(i=!1)}i||(this.captureMode=null,this.syncModeButtons());let n=e.capabilities.includes(w.WasmRuntime),o=e.canvases?.length??0;if(this.wasmBadge.hidden=!n,this.canvasBadge.hidden=o===0,o>0){let a=e.capabilities.includes(w.WebGl),l=e.capabilities.includes(w.WebGpu)?"WebGPU":a?"WebGL":"Canvas";this.canvasBadge.textContent=`${l}: ${o}`,this.canvasBadge.setAttribute("data-active","true")}this.modeHint.textContent=ht(this.captureMode,e)}refreshBadges(){let e=this.reportType===U.Feature,s=this.captureTarget?.objects.length??0,r=this.client?.getAppLogs().length??0,i=this.client?.getNetworkLogs().length??0,n=!e&&(this.hostProfile?.capabilities.includes(w.WasmRuntime)??!1),o=n?this.client?.getWasmDiagnostics().modules.length??0:0,a=this.attachedImages.length;this.featureScopeBadge.hidden=!e,this.objectsBadge.textContent=`Objects: ${s}`,this.objectsBadge.setAttribute("data-active",s>0?"true":"false"),this.logsBadge.hidden=e,this.logsBadge.textContent=`Logs: ${r}`,this.logsBadge.setAttribute("data-active",r>0?"true":"false"),this.networkBadge.hidden=e,this.networkBadge.textContent=`Network: ${i}`,this.networkBadge.setAttribute("data-active",i>0?"true":"false"),this.imagesBadge.hidden=a===0,this.imagesBadge.textContent=`Images: ${a}`,this.imagesBadge.setAttribute("data-active",a>0?"true":"false"),this.wasmBadge.hidden=!n,n&&(this.wasmBadge.textContent=`WASM: ${o}`,this.wasmBadge.setAttribute("data-active",o>0?"true":"false")),this.renderCapturedItems()}renderCapturedItems(){if(!this.capturedItemsEl)return;let e=this.ownerDocument;this.capturedItemsEl.replaceChildren();let s=this.selectedFullPage&&this.fullPageDescriptor!==null||this.selectedElements.length>0||this.selectedRegions.length>0;if(this.capturedItemsEl.hidden=!s&&this.attachedImages.length===0,this.selectedFullPage&&this.fullPageDescriptor){let r=this.fullPageDescriptor,i=e.createElement("div");i.className="bs-item-chip",i.setAttribute("role","listitem"),i.setAttribute("tabindex","-1"),i.setAttribute("data-kind","object"),i.setAttribute("data-selection-kind","full_page"),i.setAttribute("data-item-id",r.id),i.setAttribute("data-testid","bs-selected-object-chip");let n=e.createElement("span");n.className="bs-attachment-meta";let o=e.createElement("span");o.className="bs-item-kind-pill",o.textContent="Full Page";let a=e.createElement("span");a.className="bs-attachment-name";let c=r.label||"Full Page",l=c.replace(/^(?:Full Page|Full Frame|Full View|Full Window|Full Screen)\s*·\s*/i,"");if(a.textContent=l||c,n.append(o,a),r.tagName){let b=e.createElement("span");b.className="bs-attachment-size",b.textContent=`<${r.tagName}>`,n.appendChild(b)}let d=e.createElement("button");d.type="button",d.className="bs-chip-remove",d.setAttribute("data-testid","bs-remove-object-btn"),d.setAttribute("aria-label",`Remove selected item ${c}`),d.appendChild(Be(e,13)),d.addEventListener("click",()=>{this.removeCapturedObject(r.id)}),i.append(n,d),this.capturedItemsEl.appendChild(i)}for(let r of this.selectedElements){let i=e.createElement("div");i.className="bs-item-chip",i.setAttribute("role","listitem"),i.setAttribute("data-kind","object"),i.setAttribute("data-selection-kind","element"),i.setAttribute("data-item-id",r.id),i.setAttribute("data-testid","bs-selected-object-chip");let n=e.createElement("span");n.className="bs-attachment-meta";let o=e.createElement("span");o.className="bs-item-kind-pill",o.textContent=r.tagName||r.kind.replace(/_/g," ");let a=e.createElement("span");a.className="bs-attachment-name";let c=r.label||r.selector||r.id;a.textContent=c,n.append(o,a);let l=e.createElement("button");l.type="button",l.className="bs-chip-remove",l.setAttribute("data-testid","bs-remove-object-btn"),l.setAttribute("aria-label",`Remove selected item ${c}`),l.appendChild(Be(e,13)),l.addEventListener("click",()=>{this.removeCapturedObject(r.id)}),i.append(n,l),this.capturedItemsEl.appendChild(i)}for(let r of this.selectedRegions){let i=e.createElement("div");i.className="bs-item-chip",i.setAttribute("role","listitem"),i.setAttribute("data-kind","object"),i.setAttribute("data-selection-kind","region"),i.setAttribute("data-item-id",r.id),i.setAttribute("data-testid","bs-selected-object-chip");let n=e.createElement("span");n.className="bs-attachment-meta";let o=e.createElement("span");o.className="bs-item-kind-pill",o.textContent="Region";let a=e.createElement("span");a.className="bs-attachment-name",a.textContent=r.label,n.append(o,a);let c=e.createElement("button");c.type="button",c.className="bs-chip-remove",c.setAttribute("data-testid","bs-remove-object-btn"),c.setAttribute("aria-label",`Remove selected region ${r.label}`),c.appendChild(Be(e,13)),c.addEventListener("click",()=>{this.removeCapturedObject(r.id)}),i.append(n,c),this.capturedItemsEl.appendChild(i)}this.attachedImages.forEach((r,i)=>{let n=e.createElement("div");n.className="bs-item-chip",n.setAttribute("role","listitem"),n.setAttribute("data-kind","image"),n.setAttribute("data-testid","bs-attachment-chip");let o=e.createElement("span");o.className="bs-attachment-meta";let a=e.createElement("span");a.className="bs-item-kind-pill",a.textContent="IMG";let c=e.createElement("span");c.className="bs-attachment-name",c.textContent=r.filename;let l=e.createElement("span");l.className="bs-attachment-size",l.textContent=Zr(r.bytes.byteLength),o.append(a,c,l);let d=e.createElement("button");d.type="button",d.className="bs-chip-remove",d.setAttribute("aria-label",`Remove attached image ${r.filename}`),d.appendChild(Be(e,13)),d.addEventListener("click",()=>{this.attachedImages.splice(i,1),this.refreshBadges()}),n.append(o,d),this.capturedItemsEl.appendChild(n)})}async ingestImageFiles(e){if(e.length===0)return;this.setAttachmentError("");let s=[];for(let r of e){if(this.attachedImages.length>=Me){s.push(`Maximum of ${Me} extra images allowed.`);break}try{let i=await Kr(r),n=Xe(i,r.type||void 0,r.name||void 0,this.attachedImages.length+1);if(!n.ok||!n.image){s.push(n.error??"Unsupported image file.");continue}this.attachedImages.push(n.image)}catch{s.push(`Could not read ${r.name||"image file"}.`)}}s.length>0&&this.setAttachmentError(s[0]??"Some images could not be attached."),this.refreshBadges()}extractFilesFromClipboard(e){let s=e.clipboardData;if(!s)return[];let r=[];if(s.items&&s.items.length>0){for(let i of Array.from(s.items))if(i.kind==="file"&&i.type.startsWith("image/")){let n=i.getAsFile();n&&r.push(n)}}if(r.length===0&&s.files&&s.files.length>0)for(let i of Array.from(s.files))(i.type.startsWith("image/")||!i.type)&&r.push(i);return r}async triggerInteractivePick(e){if(e===k.FullViewport){this.selectFullPage();return}if(!this.client){this.setCaptureMode(e);return}let s=this.captureMode;this.close();let r=e===k.GroupMarquee?j.Marquee:j.Single,i=this.hostProfile?.capabilities.includes(w.ComputedCss)??!0,n=await this.client.getObjectPicker().start(r,{documentRef:this.ownerDocument,includeComputedStyles:i});if(n){if(e===k.GroupMarquee){let o=n.boundingBox??Fe(n.objects.map(d=>d.boundingBox).filter(d=>d!==void 0))??{x:0,y:0,width:0,height:0};this.regionCounter+=1;let a=Math.round(o.width),c=Math.round(o.height),l=n.objects.length>0?` (${n.objects.length} ${n.objects.length===1?"item":"items"})`:"";this.selectedRegions.push({id:`region:${this.regionCounter}`,label:`Region #${this.regionCounter} \xB7 ${a}\xD7${c}${l}`,boundingBox:o,objects:n.objects}),this.captureMode=k.GroupMarquee,this.rebuildCaptureTarget()}else if(n.objects.length>0){for(let o of n.objects){let a=this.selectedElements.findIndex(c=>c.id===o.id);a>=0?this.selectedElements[a]=o:this.selectedElements.length<qt&&this.selectedElements.push(o)}this.captureMode=k.PickObject,this.rebuildCaptureTarget()}}else this.captureMode=s;this.syncModeButtons(),await new Promise(o=>{setTimeout(o,0)}),await this.open()}async handleSubmit(e){if(e.preventDefault(),this.submitting)return;if(!this.client){this.setStatus("Bug Smasher client is not configured.","error");return}let s=this.titleInput.value.trim(),r=this.descriptionInput.value.trim();if(s.length===0){this.titleInput.setAttribute("aria-invalid","true"),this.setStatus("Please enter a short bug title before submitting.","error"),this.titleInput.focus();return}this.titleInput.removeAttribute("aria-invalid");let i=this.reportType,n=i===U.Feature,o=this.selectedPriority,a=De(o),c=!n&&(this.hostProfile?.capabilities.includes(w.WasmRuntime)??!1);this.submitting=!0,this.submitBtn.disabled=!0;try{this.screenshotCapturePromise&&await this.screenshotCapturePromise;let l=await this.client.captureAndSubmit({title:s,description:r,reportType:i,reportSource:fe.Widget,priority:o,severity:a,captureTarget:this.captureTarget,includeScreenshot:!0,includeAppLogs:!n,includeNetworkLogs:!n,includeWasmDiagnostics:c,screenshot:this.capturedScreenshot,attachments:this.attachedImages.length>0?this.attachedImages:void 0,onProgress:(b,A)=>{b===ie.Failed?this.setStatus(A??"Submission failed.","error"):b===ie.Completed?this.setStatus(`Submitted! ${n?"Feature":"Bug"} ID: ${A??""}`,"success"):this.setStatus(A??`Status: ${b}`,"progress")}}),d=Ye(this.dashboardUrlOverride??l.dashboardUrl,this.endpointUrl,l.bugId);this.setStatus(`Submitted! ${n?"Feature":"Bug"} ID: ${l.bugId}`,"success"),this.titleInput.value="",this.descriptionInput.value="",this.attachedImages=[],this.setAttachmentError(""),this.capturedScreenshot=void 0,this.setPriority(S.P3),this.setReportType(U.Bug),this.clearSelections(),this.onSubmitted?.(l),this.close(),this.showToast(l.bugId,d)}catch(l){let d=l instanceof Error?l.message:"Unable to submit bug report.";this.setStatus(d,"error")}finally{this.submitting=!1,this.submitBtn.disabled=!1,this.refreshBadges()}}buildDom(){let e=this.ownerDocument,s=null;if("adoptedStyleSheets"in this.shadow&&typeof CSSStyleSheet<"u"&&typeof CSSStyleSheet.prototype.replaceSync=="function"){let p=new CSSStyleSheet;p.replaceSync(pt),this.shadow.adoptedStyleSheets=[p]}else s=e.createElement("style"),s.textContent=pt;this.triggerBtn=e.createElement("button"),this.triggerBtn.type="button",this.triggerBtn.className="bs-trigger",this.triggerBtn.setAttribute("data-corner",this.corner),this.triggerBtn.setAttribute("aria-label",Jt(this.triggerLabel));let r=e.createElement("span");if(r.className="bs-trigger-icon",r.setAttribute("aria-hidden","true"),r.appendChild(Xt(e,14)),this.triggerTextSpan=e.createElement("span"),this.triggerTextSpan.className="bs-trigger-label",this.triggerTextSpan.textContent=this.triggerLabel,this.triggerBtn.append(r,this.triggerTextSpan),this.triggerBtn.addEventListener("click",()=>{this.open()}),this.dialogEl=e.createElement("dialog"),this.dialogEl.className="bs-dialog",this.dialogEl.setAttribute("closedby","any"),this.dialogEl.setAttribute("aria-labelledby","bs-dialog-title"),this.dialogEl.addEventListener("close",()=>{this.dialogEl.returnValue=""}),this.dialogEl.addEventListener("paste",p=>{let y=this.extractFilesFromClipboard(p);y.length>0&&(p.preventDefault(),this.ingestImageFiles(y))}),this.dialogEl.addEventListener("dragenter",p=>{p.dataTransfer?.types?.includes("Files")&&(p.preventDefault(),this.dragDepth+=1,this.dropzoneBtn.setAttribute("data-drag-active","true"))}),this.dialogEl.addEventListener("dragover",p=>{p.dataTransfer?.types?.includes("Files")&&(p.preventDefault(),p.dataTransfer.dropEffect="copy",this.dropzoneBtn.setAttribute("data-drag-active","true"))}),this.dialogEl.addEventListener("dragleave",()=>{this.dragDepth=Math.max(0,this.dragDepth-1),this.dragDepth===0&&this.dropzoneBtn.setAttribute("data-drag-active","false")}),this.dialogEl.addEventListener("drop",p=>{!p.dataTransfer?.files||p.dataTransfer.files.length===0||(p.preventDefault(),this.dragDepth=0,this.dropzoneBtn.setAttribute("data-drag-active","false"),this.ingestImageFiles(Array.from(p.dataTransfer.files)))}),typeof HTMLDialogElement<"u"&&!("closedBy"in HTMLDialogElement.prototype)){let p=!1,y=v=>{let M=this.dialogEl.getBoundingClientRect();return v.clientX<M.left||v.clientX>M.right||v.clientY<M.top||v.clientY>M.bottom};this.dialogEl.addEventListener("pointerdown",v=>{p=y(v)}),this.dialogEl.addEventListener("pointerup",v=>{p&&y(v)&&this.close()})}this.dialogEl.addEventListener("focusin",p=>{let y=p.target;(y instanceof HTMLInputElement||y instanceof HTMLTextAreaElement||y instanceof HTMLButtonElement)&&typeof y.scrollIntoView=="function"&&y.scrollIntoView({block:"nearest"})});let i=e.createElement("div");i.className="bs-sheet-handle",i.setAttribute("aria-hidden","true");let n=e.createElement("header");n.className="bs-header";let o=e.createElement("div");o.className="bs-brand";let a=e.createElement("span");a.className="bs-brand-mark",a.appendChild(Xt(e,18));let c=e.createElement("div");this.headingEl=e.createElement("h1"),this.headingEl.id="bs-dialog-title",this.headingEl.className="bs-title",this.headingEl.textContent="Report a Bug",this.subtitleEl=e.createElement("p"),this.subtitleEl.className="bs-subtitle",this.subtitleEl.textContent="Auto-captures screenshot, logs & diagnostics",c.append(this.headingEl,this.subtitleEl),o.append(a,c);let l=e.createElement("button");l.type="button",l.className="bs-close-btn",l.setAttribute("aria-label","Close bug report panel"),l.title="Close (Esc)",l.appendChild(Be(e)),l.addEventListener("click",()=>this.close()),n.append(o,l),this.formEl=e.createElement("form"),this.formEl.className="bs-form",this.formEl.noValidate=!0,this.formEl.addEventListener("submit",p=>{this.handleSubmit(p)}),this.formEl.addEventListener("keydown",p=>{!p.isComposing&&(p.ctrlKey||p.metaKey)&&!p.altKey&&p.key==="Enter"&&(p.preventDefault(),typeof this.formEl.requestSubmit=="function"?this.formEl.requestSubmit():this.formEl.dispatchEvent(new Event("submit",{bubbles:!0,cancelable:!0})))});let d=e.createElement("div");d.className="bs-body";let b=e.createElement("div");b.className="bs-type-toggle",b.setAttribute("role","radiogroup"),b.setAttribute("aria-label","Report type");let A=[{type:U.Bug,label:"Bug Report"},{type:U.Feature,label:"Feature Request"}];for(let p of A){let y=e.createElement("button");y.type="button",y.className="bs-type-btn",y.setAttribute("role","radio"),y.setAttribute("data-type",p.type),y.setAttribute("data-testid",`bs-type-${p.type}`),y.setAttribute("aria-checked",p.type===this.reportType?"true":"false"),y.setAttribute("tabindex",p.type===this.reportType?"0":"-1"),y.textContent=p.label,y.addEventListener("click",()=>{this.setReportType(p.type)}),y.addEventListener("keydown",v=>{if(v.key==="ArrowRight"||v.key==="ArrowLeft"||v.key==="ArrowUp"||v.key==="ArrowDown"){v.preventDefault();let M=p.type===U.Bug?U.Feature:U.Bug;this.setReportType(M),this.typeButtons.get(M)?.focus()}}),this.typeButtons.set(p.type,y),b.appendChild(y)}this.profileStripEl=e.createElement("div"),this.profileStripEl.className="bs-profile-strip",this.profileStripEl.setAttribute("data-testid","bs-profile-strip"),this.profileSummaryEl=e.createElement("span"),this.profileSummaryEl.className="bs-profile-label",this.profileSummaryEl.textContent="Web \xB7 Detecting capabilities...",this.profileChipsEl=e.createElement("div"),this.profileChipsEl.className="bs-profile-chips",this.profileStripEl.append(this.profileSummaryEl,this.profileChipsEl);let x=e.createElement("div");x.className="bs-picker-row";let u=e.createElement("div");u.className="bs-modes",u.setAttribute("role","group"),u.setAttribute("aria-label","Capture mode");for(let p of Je(null)){let y=e.createElement("button");y.type="button",y.className="bs-mode-btn",y.setAttribute("data-mode",p.mode),y.setAttribute("aria-label",p.ariaLabel),y.setAttribute("aria-pressed","false"),y.appendChild(Yr(e,p.mode));let v=e.createElement("span");v.textContent=p.label,y.appendChild(v),y.addEventListener("click",()=>{this.triggerInteractivePick(p.mode)}),this.modeButtons.set(p.mode,y),u.appendChild(y)}this.modeHint=e.createElement("p"),this.modeHint.className="bs-mode-hint",this.modeHint.textContent=ht(null,null);let g=e.createElement("div");g.className="bs-dropzone",this.dropzoneBtn=e.createElement("button"),this.dropzoneBtn.type="button",this.dropzoneBtn.className="bs-dropzone-btn",this.dropzoneBtn.setAttribute("data-testid","bs-image-dropzone"),this.dropzoneBtn.setAttribute("data-drag-active","false"),this.dropzoneBtn.appendChild(Xr(e));let f=e.createElement("span");f.textContent=`Add image (paste, drop, or browse \xB7 max ${Me})`,this.dropzoneBtn.appendChild(f),this.dropzoneBtn.addEventListener("click",()=>{this.fileInput.click()}),this.fileInput=e.createElement("input"),this.fileInput.type="file",this.fileInput.className="bs-file-input",this.fileInput.accept="image/png,image/jpeg,image/webp",this.fileInput.multiple=!0,this.fileInput.tabIndex=-1,this.fileInput.setAttribute("aria-hidden","true"),this.fileInput.setAttribute("data-testid","bs-image-file-input"),this.fileInput.addEventListener("change",()=>{let p=this.fileInput.files?Array.from(this.fileInput.files):[];this.fileInput.value="",this.ingestImageFiles(p)}),this.attachmentErrorEl=e.createElement("p"),this.attachmentErrorEl.className="bs-attachment-error",this.attachmentErrorEl.setAttribute("role","alert"),g.append(this.dropzoneBtn,this.fileInput,this.attachmentErrorEl),this.capturedItemsEl=e.createElement("div"),this.capturedItemsEl.className="bs-captured-items",this.capturedItemsEl.setAttribute("data-testid","bs-captured-items"),this.capturedItemsEl.setAttribute("role","list"),this.capturedItemsEl.setAttribute("aria-label","Selected items and attached images"),this.capturedItemsEl.hidden=!0;let W=e.createElement("div");W.className="bs-badges",this.featureScopeBadge=e.createElement("span"),this.featureScopeBadge.className="bs-badge",this.featureScopeBadge.setAttribute("data-badge","feature_scope"),this.featureScopeBadge.textContent="Visual context only",this.featureScopeBadge.hidden=!0,this.objectsBadge=e.createElement("span"),this.objectsBadge.className="bs-badge",this.objectsBadge.setAttribute("data-badge","objects"),this.objectsBadge.textContent="Objects: 0",this.logsBadge=e.createElement("span"),this.logsBadge.className="bs-badge",this.logsBadge.setAttribute("data-badge","logs"),this.logsBadge.textContent="Logs: 0",this.networkBadge=e.createElement("span"),this.networkBadge.className="bs-badge",this.networkBadge.setAttribute("data-badge","network"),this.networkBadge.textContent="Network: 0",this.canvasBadge=e.createElement("span"),this.canvasBadge.className="bs-badge",this.canvasBadge.setAttribute("data-badge","canvas"),this.canvasBadge.textContent="Canvas: 0",this.canvasBadge.hidden=!0,this.wasmBadge=e.createElement("span"),this.wasmBadge.className="bs-badge",this.wasmBadge.setAttribute("data-badge","wasm"),this.wasmBadge.textContent="WASM: 0",this.wasmBadge.hidden=!0,this.imagesBadge=e.createElement("span"),this.imagesBadge.className="bs-badge",this.imagesBadge.setAttribute("data-badge","images"),this.imagesBadge.textContent="Images: 0",this.imagesBadge.hidden=!0,W.append(this.featureScopeBadge,this.objectsBadge,this.logsBadge,this.networkBadge,this.canvasBadge,this.wasmBadge,this.imagesBadge),x.append(u,g,this.capturedItemsEl,this.modeHint);let N=e.createElement("div");N.className="bs-fields";let J=e.createElement("div");J.className="bs-field";let R=e.createElement("div");R.className="bs-priority-group",R.setAttribute("role","radiogroup"),R.setAttribute("aria-label","Priority level");for(let p of oe){let y=ze(p,this.reportType),v=e.createElement("button");v.type="button",v.className="bs-priority-btn",v.setAttribute("role","radio"),v.setAttribute("data-priority",p),v.setAttribute("aria-label",`${y.code} ${y.label}: ${y.description}`),v.setAttribute("aria-checked",p===this.selectedPriority?"true":"false"),v.setAttribute("tabindex",p===this.selectedPriority?"0":"-1"),v.appendChild(Vt(e,y.shape,15));let M=e.createElement("span");M.className="bs-priority-code",M.textContent=y.code;let B=e.createElement("span");B.className="bs-priority-name",B.textContent=y.shortLabel,v.append(M,B),v.addEventListener("click",()=>{this.setPriority(p)}),v.addEventListener("keydown",$=>{let h=oe.indexOf(p),m=-1;if($.key==="ArrowRight"||$.key==="ArrowDown"?m=(h+1)%oe.length:$.key==="ArrowLeft"||$.key==="ArrowUp"?m=(h-1+oe.length)%oe.length:$.key==="Home"?m=0:$.key==="End"&&(m=oe.length-1),m>=0){$.preventDefault();let D=oe[m];D&&(this.setPriority(D),this.priorityButtons.get(D)?.focus())}}),this.priorityButtons.set(p,v),R.appendChild(v)}this.priorityDescEl=e.createElement("div"),this.priorityDescEl.className="bs-priority-desc",this.priorityDescEl.setAttribute("role","note"),this.priorityDescEl.setAttribute("aria-live","polite"),this.setPriority(this.selectedPriority),J.append(R,this.priorityDescEl);let C=e.createElement("div");C.className="bs-field";let I=e.createElement("label");I.className="bs-label",I.htmlFor="bs-title-input",I.textContent="Title",this.titleInput=e.createElement("input"),this.titleInput.id="bs-title-input",this.titleInput.name="title",this.titleInput.type="text",this.titleInput.className="bs-input",this.titleInput.required=!0,this.titleInput.autofocus=!0,this.titleInput.autocomplete="off",this.titleInput.enterKeyHint="next",this.titleInput.placeholder="Briefly summarize the issue",this.titleInput.addEventListener("input",()=>{this.titleInput.value.trim().length>0&&this.titleInput.removeAttribute("aria-invalid")}),this.titleInput.addEventListener("keydown",p=>{!p.isComposing&&p.key==="Enter"&&!p.ctrlKey&&!p.metaKey&&p.preventDefault()}),C.append(I,this.titleInput);let F=e.createElement("div");F.className="bs-field";let Z=e.createElement("label");Z.className="bs-label",Z.htmlFor="bs-description-input",Z.textContent="Description",this.descriptionInput=e.createElement("textarea"),this.descriptionInput.id="bs-description-input",this.descriptionInput.name="description",this.descriptionInput.className="bs-textarea",this.descriptionInput.placeholder="Steps to reproduce, expected vs actual behavior",F.append(Z,this.descriptionInput),N.append(J,C,F),this.statusRegion=e.createElement("div"),this.statusRegion.className="bs-status",this.statusRegion.setAttribute("role","status"),this.statusRegion.setAttribute("aria-live","polite"),d.append(this.profileStripEl,b,x,N,W,this.statusRegion);let G=e.createElement("footer");G.className="bs-footer";let Q=e.createElement("span");Q.className="bs-footer-hint",Q.textContent="Ctrl+Enter to submit \xB7 Esc to close";let ee=e.createElement("div");ee.className="bs-footer-actions";let te=e.createElement("button");te.type="button",te.className="bs-btn",te.textContent="Cancel",te.addEventListener("click",()=>this.close()),this.submitBtn=e.createElement("button"),this.submitBtn.type="submit",this.submitBtn.className="bs-btn bs-btn-primary",this.submitBtn.appendChild(qr(e)),this.submitTextEl=e.createElement("span"),this.submitTextEl.textContent="Submit Bug",this.submitBtn.appendChild(this.submitTextEl),ee.append(te,this.submitBtn),G.append(Q,ee),this.formEl.append(d,G),this.dialogEl.append(i,n,this.formEl),this.toastRegionEl=e.createElement("div"),this.toastRegionEl.className="bs-toast-region",this.toastRegionEl.setAttribute("role","region"),this.toastRegionEl.setAttribute("aria-label","Bug Smasher notifications"),this.toastLiveRegionEl=e.createElement("div"),this.toastLiveRegionEl.className="bs-sr-only",this.toastLiveRegionEl.setAttribute("aria-live","polite"),this.toastLiveRegionEl.setAttribute("aria-atomic","true"),this.toastEl=e.createElement("div"),this.toastEl.id="bs-submit-toast",this.toastEl.className="bs-toast",this.toastEl.setAttribute("popover","manual"),this.toastEl.setAttribute("role","status"),this.toastEl.hidden=!0,this.toastEl.addEventListener("pointerenter",()=>{this.toastHovered=!0,this.pauseToastTimer()}),this.toastEl.addEventListener("pointerleave",()=>{this.toastHovered=!1,this.startToastTimer()}),this.toastEl.addEventListener("focusin",()=>{this.toastFocused=!0,this.pauseToastTimer()}),this.toastEl.addEventListener("focusout",p=>{let y=p.relatedTarget;(!y||!this.toastEl.contains(y))&&(this.toastFocused=!1,this.startToastTimer())});let re=e.createElement("span");re.className="bs-toast-icon",re.appendChild(Vr(e)),this.toastTextSpan=e.createElement("span"),this.toastTextSpan.className="bs-toast-text";let X=e.createElement("div");X.className="bs-toast-actions",this.toastDetailLink=e.createElement("a"),this.toastDetailLink.className="bs-toast-link",this.toastDetailLink.setAttribute("data-testid","bs-toast-detail-link"),this.toastDetailLink.textContent="View Bug",this.toastDetailLink.hidden=!0,this.toastQueueLink=e.createElement("a"),this.toastQueueLink.className="bs-toast-link",this.toastQueueLink.setAttribute("data-testid","bs-toast-queue-link"),this.toastQueueLink.textContent="Dashboard",this.toastQueueLink.hidden=!0,X.append(this.toastDetailLink,this.toastQueueLink);let T=e.createElement("button");T.type="button",T.className="bs-toast-close",T.setAttribute("data-testid","bs-toast-close"),T.setAttribute("popovertarget","bs-submit-toast"),T.setAttribute("popovertargetaction","hide"),T.setAttribute("aria-label","Dismiss notification"),T.appendChild(Be(e,14)),T.addEventListener("click",()=>{this.clearToast(!0)}),this.toastEl.append(re,this.toastTextSpan,X,T),this.toastRegionEl.append(this.toastLiveRegionEl,this.toastEl),s?this.shadow.replaceChildren(s,this.triggerBtn,this.dialogEl,this.toastRegionEl):this.shadow.replaceChildren(this.triggerBtn,this.dialogEl,this.toastRegionEl)}};function Zt(){typeof customElements<"u"&&!customElements.get(Ze)&&customElements.define(Ze,Qe)}function ts(t){Zt();let e=t.client??new Pe(t),s=!t.client,r=document.createElement(Ze);return r.configure({...t,client:e}),(t.mountTarget??document.body??document.documentElement).appendChild(r),{client:e,element:r,destroy:()=>{r.destroy(),s&&e.destroy()}}}var Qs="0.1.0",ei="2792fdfd01a6";export{w as AppCapability,_ as AppParadigm,ue as ArtifactKind,E as ArtifactMimeType,Ue as BUG_PRIORITY_META,oe as BUG_PRIORITY_ORDER,Ze as BUG_SMASHER_WIDGET_TAG,ei as BUILD_SHA,de as BugPlatform,S as BugPriority,Y as BugSeverity,Pe as BugSmasherClient,Qe as BugSmasherWidgetElement,Re as BugStatus,L as CanvasContextKind,Oe as CanvasContextTracker,K as CaptureTargetKind,Ke as DEFAULT_TOAST_DURATION_MS,je as LogCapture,P as LogLevel,Me as MAX_ATTACHED_IMAGES,He as NetworkCapture,Ne as ObjectPicker,j as PickerMode,z as PriorityShape,me as RingBuffer,ie as SubmissionStage,Qs as WIDGET_SDK_VERSION,Ae as WasmCapture,k as WidgetCaptureMode,xe as WidgetCorner,ve as WidgetTheme,Ce as buildSafeCssSelector,dt as captureScreenshot,Fe as computeUnionBoundingBox,Nt as createFallbackPngBytes,_e as describeDomElement,ot as detectHostAppProfile,It as detectWasmSimdSupport,Ct as extractComputedStyles,er as getBugPriorityMeta,Je as getCaptureModeSpecs,Br as installWasmTelemetry,ts as mountBugSmasherWidget,jt as paintDomIntoCanvas,De as priorityToSeverity,At as probeWebGlRenderer,st as rectsIntersect,Zt as registerBugSmasherWidgetElement,et as resolveBugPriority,Ye as resolveSafeDashboardUrl,xt as severityToPriority,Ut as sha256Hex,Xe as validateAttachedImage};
