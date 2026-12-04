(function(){
var root=document.documentElement,T=localStorage.getItem('pd_theme'),P=localStorage.getItem('pd_palette');
if(T)root.dataset.theme=T;if(P)root.dataset.palette=P;
window.toggleTheme=function(){var d=(root.dataset.theme||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'))=='dark'?'light':'dark';root.dataset.theme=d;localStorage.setItem('pd_theme',d)};
window.setPalette=function(p){root.dataset.palette=p;localStorage.setItem('pd_palette',p)};
var g=function(i){return document.getElementById(i)};
var pal=g('pal');if(pal)pal.innerHTML=[['aurora','#4f46e5,#7c3aed'],['ocean','#0891b2,#2563eb'],['emerald','#059669,#0d9488'],['sunset','#f97316,#db2777']].map(function(x){return '<b title="'+x[0]+'" onclick="setPalette(\''+x[0]+'\')" style="background:linear-gradient(135deg,'+x[1]+')"></b>'}).join('');
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{threshold:.15});
document.querySelectorAll('.reveal').forEach(function(el){io.observe(el)});
var co=new IntersectionObserver(function(es){es.forEach(function(e){if(!e.isIntersecting)return;co.unobserve(e.target);var n=+e.target.dataset.count,sx=e.target.dataset.sfx||'',t=0,iv=setInterval(function(){t+=n/50;if(t>=n){t=n;clearInterval(iv)}e.target.textContent=Math.round(t).toLocaleString('en-IN')+sx},30)})},{threshold:.5});
document.querySelectorAll('[data-count]').forEach(function(el){co.observe(el)});
var OFFLINE='Cannot reach the server. Start it with "npm start" and open http://localhost:3000';
function post(url,body){return fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})}

var rf=g('regForm');
if(rf){var rr=g('rerr');rf.onsubmit=function(e){e.preventDefault();rr.className='err';
var p=g('rpw').value;if(p!==g('rpw2').value){rr.textContent='Passwords do not match.';rr.className='err on';return}
post('/api/auth/register',{name:g('rname').value,email:g('remail').value,password:p,role:g('rrole').value,dept:g('rdept').value}).then(function(r){
if(!r.ok){rr.textContent=r.j.error;rr.className='err on';return}
rf.style.display='none';g('rok').style.display='block'}).catch(function(){rr.textContent=OFFLINE;rr.className='err on'})}}

var f=g('loginForm');
if(f){
var HINT={admin:['admin@peopledesk.com','Admin@123'],hr:['hr@peopledesk.com','Hr@12345'],employee:['priya.nair@example.com','Emp@12345']};
var role='admin',em=g('email'),pw=g('pw'),er=g('err');
function setRole(r){role=r;document.querySelectorAll('.tabs button').forEach(function(b){b.classList.toggle('on',b.dataset.r==r)});g('hint').innerHTML='Demo '+r+' login: <b data-f="1">'+HINT[r][0]+'</b> / <b data-f="1">'+HINT[r][1]+'</b> (click to fill)';er.classList.remove('on')}
document.querySelectorAll('.tabs button').forEach(function(b){b.onclick=function(){setRole(b.dataset.r)}});
g('hint').onclick=function(e){if(e.target.dataset.f){em.value=HINT[role][0];pw.value=HINT[role][1]}};
g('eye').onclick=function(){pw.type=pw.type=='password'?'text':'password'};
g('forgot').onclick=function(e){e.preventDefault();alert('Demo mode: password reset by email is not configured. Ask an Admin, or use the demo credentials shown below the form.')};
f.onsubmit=function(e){e.preventDefault();var go=g('go');function bad(m){er.textContent=m;er.classList.add('on');go.textContent='Sign in'}
er.classList.remove('on');
if(!/^\S+@\S+\.\S+$/.test(em.value.trim())||pw.value.length<6)return bad('Enter a valid email and a password of 6+ characters.');
go.textContent='Signing in…';
post('/api/auth/login',{email:em.value,password:pw.value,role:role}).then(function(r){
if(!r.ok)return bad(r.j.error);
localStorage.setItem('pd_token',r.j.token);localStorage.setItem('pd_session',JSON.stringify(r.j.user));
location.href='app.html'}).catch(function(){bad(OFFLINE)})};
setRole('admin')}
})();
