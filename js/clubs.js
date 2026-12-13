/* Hokm Pro v8 — مدیریت رابط و API باشگاه‌ها */
(function (global) {
  'use strict';
  const LOCAL_HOST = ['localhost','127.0.0.1'].includes(location.hostname);
  const API_CONFIGURED = !!(global.HOKM_CLUBS_API || localStorage.getItem('hokm_clubs_api') || LOCAL_HOST);
  const API = (global.HOKM_CLUBS_API || localStorage.getItem('hokm_clubs_api') || 'http://localhost:8082').replace(/\/$/,'');
  const LOGOS = ['lion','eagle','wolf','dragon','phoenix','tiger','bear','shark','panther','cobra','hawk','bull'];
  const ROLE = {leader:'رهبر',officer:'افسر',elder:'عضو ارشد',member:'عضو'};
  const state = {clan:null, role:null, tab:'chat', socket:null, loading:false, searchTimer:null};
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const token = () => localStorage.getItem('hokm_auth_token') || '';
  const profile = () => global.HokmStorage?.getProfile?.() || {};
  function toast(t,m,type='info'){ global.HokmUI?.showToast?.(t,m,type); }
  async function api(path, options={}) {
    if (!API_CONFIGURED) throw new Error('آدرس سرویس باشگاه تنظیم نشده است؛ window.HOKM_CLUBS_API را در index.html مشخص کنید.');
    const headers={'Content-Type':'application/json',...(options.headers||{})};
    if(token()) headers.Authorization='Bearer '+token();
    const res=await fetch(API+path,{...options,headers});
    let data={}; try{data=await res.json();}catch(_){}
    if(!res.ok || data.ok===false) throw new Error(data.error || `خطای سرور (${res.status})`);
    return data;
  }
  function logo(name,size=54){ return `<img class="clan-logo-img" src="assets/svg/clan-logos/${esc(name)}.svg" alt="" width="${size}" height="${size}" loading="lazy">`; }
  function showLoading(el,msg='در حال دریافت اطلاعات...'){if(el)el.innerHTML=`<div class="clan-loading"><span class="clan-spinner"></span>${msg}</div>`;}
  function empty(msg,sub=''){return `<div class="clan-empty"><div class="clan-empty-icon">🏰</div><b>${esc(msg)}</b><span>${esc(sub)}</span></div>`;}
  function navigate(){global.HokmUI?.navigate?.('clubs');}
  async function open(){
    navigate();
    if(!token()){toast('ورود لازم است','برای عضویت و ساخت باشگاه ابتدا وارد حساب شوید.','warning'); return;}
    await refresh();
  }
  async function refresh(){
    const mine=$('myClanPanel'); showLoading(mine);
    try{
      const data=await api('/api/me/clan');
      if(data.clan){state.clan=data.clan;state.role=data.myRole;renderClan();}
      else {state.clan=null;state.role=null;await renderDiscovery();}
    }catch(e){if(mine)mine.innerHTML=empty('اتصال به سرور برقرار نشد',e.message);toast('خطا',e.message,'error');}
  }
  async function renderDiscovery(){
    $('myClanPanel').innerHTML=empty('هنوز عضو باشگاهی نیستید','به یک باشگاه بپیوندید یا باشگاه اختصاصی خودتان را بسازید.');
    await search();
  }
  async function search(){
    const list=$('clanSearchResults'); if(!list)return; showLoading(list,'در حال جستجوی باشگاه‌ها...');
    try{
      const q=encodeURIComponent($('clanSearchInput')?.value||'');
      const sort=encodeURIComponent($('clanSort')?.value||'trophies');
      const d=await api(`/api/clans?q=${q}&sort=${sort}`);
      list.innerHTML=d.clans.length?d.clans.map(c=>clanCard(c)).join(''):empty('باشگاهی پیدا نشد','عبارت دیگری جستجو کنید یا اولین باشگاه را بسازید.');
    }catch(e){list.innerHTML=empty('خطا در دریافت باشگاه‌ها',e.message);}
  }
  function clanCard(c){
    return `<article class="clan-card">${logo(c.logo,62)}<div class="clan-card-main"><h3>${esc(c.name)}</h3><p>${esc(c.description||'بدون توضیحات')}</p><div class="clan-meta"><span>👥 ${c.members}/${c.capacity}</span><span>🏆 ${Number(c.trophies).toLocaleString('fa-IR')}</span><span>⚔️ ${Number(c.warWins).toLocaleString('fa-IR')} برد جنگ</span></div></div><button class="clan-btn clan-btn-secondary" data-view="${c.id}">مشاهده</button></article>`;
  }
  async function viewClan(id){
    try{
      const d=await api(`/api/clans/${id}`); const c=d.clan;
      const isMine=state.clan?.id===c.id;
      const body=`<div class="clan-detail">${logo(c.logo,76)}<h2>${esc(c.name)}</h2><p>${esc(c.description)}</p><div class="clan-stats"><span>👥 ${c.members}/${c.capacity}</span><span>🏆 ${c.trophies}</span><span>🏅 ${c.warWins} برد جنگ</span></div>${isMine?'<button class="clan-btn clan-btn-primary" data-clan-tab="members">مدیریت باشگاه</button>':`<button class="clan-btn clan-btn-primary" data-join="${c.id}">${c.isPublic?'عضویت در باشگاه':'درخواست عضویت'}</button>`}</div>`;
      global.HokmUI?.openModal?.(body);
    }catch(e){toast('خطا',e.message,'error');}
  }
  function renderClan(){
    const c=state.clan, el=$('myClanPanel'); if(!c||!el)return;
    el.innerHTML=`<div class="my-clan-hero">${logo(c.logo,82)}<div><span class="clan-kicker">باشگاه من · ${esc(ROLE[state.role]||'عضو')}</span><h2>${esc(c.name)}</h2><p>${esc(c.description||'به خانواده باشگاه خوش آمدید')}</p></div><button class="clan-btn clan-btn-ghost" id="btnClanRefresh">↻</button></div><div class="clan-stats"><div><b>${c.members}/${c.capacity}</b><span>اعضا</span></div><div><b>${Number(c.trophies).toLocaleString('fa-IR')}</b><span>جام</span></div><div><b>${c.wins}</b><span>برد</span></div><div><b>${c.warWins}</b><span>برد جنگ</span></div></div><div class="clan-tabs"><button data-clan-tab="chat" class="${state.tab==='chat'?'active':''}">💬 چت</button><button data-clan-tab="members" class="${state.tab==='members'?'active':''}">👥 اعضا</button>${['leader','officer'].includes(state.role)?'<button data-clan-tab="requests">📨 درخواست‌ها</button>':''}<button data-clan-tab="wars">⚔️ جنگ‌ها</button></div><div id="clanTabContent"></div><div class="clan-footer"><button class="clan-btn clan-btn-danger" id="btnLeaveClan">ترک باشگاه</button>${state.role==='leader'?'<button class="clan-btn clan-btn-danger" id="btnDeleteClan">حذف باشگاه</button>':''}</div>`;
    renderTab(); connectSocket();
  }
  async function renderTab(){
    const el=$('clanTabContent'); if(!el)return; showLoading(el);
    try{
      if(state.tab==='chat'){
        const d=await api(`/api/clans/${state.clan.id}/chat`);
        el.innerHTML=`<div class="clan-chat" id="clanChatMessages">${d.messages.map(messageHTML).join('')||empty('هنوز پیامی نیست','اولین پیام را شما بفرستید.')}</div><form id="clanChatForm" class="clan-chat-form"><input id="clanChatInput" maxlength="500" placeholder="پیام خود را بنویسید..." autocomplete="off"><button class="clan-btn clan-btn-primary" type="submit">ارسال</button></form><small class="clan-muted" id="clanTyping"></small>`;
        const box=$('clanChatMessages'); if(box)box.scrollTop=box.scrollHeight;
      }else if(state.tab==='members'){
        const d=await api(`/api/clans/${state.clan.id}/members`);
        el.innerHTML=`<div class="clan-member-list">${d.members.map(m=>`<div class="clan-member"><span class="member-avatar">${esc(m.avatar)}</span><div><b>${esc(m.name)}</b><small class="role-${m.role}">${ROLE[m.role]}</small></div><span class="member-trophy">🏆 ${m.trophies}</span>${canManage(m)?`<button class="clan-mini-btn" data-manage="${esc(m.userId)}" data-name="${esc(m.name)}">مدیریت</button>`:''}</div>`).join('')}</div>`;
      }else if(state.tab==='requests'){
        const d=await api(`/api/clans/${state.clan.id}/requests`);
        el.innerHTML=d.requests.length?d.requests.map(r=>`<div class="clan-request"><b>${esc(r.name)}</b><p>${esc(r.message)}</p><button class="clan-btn clan-btn-primary" data-request="${r.id}" data-decision="approve">تأیید</button><button class="clan-btn clan-btn-danger" data-request="${r.id}" data-decision="reject">رد</button></div>`).join(''):empty('درخواستی وجود ندارد');
      }else{
        const d=await api(`/api/clans/${state.clan.id}/wars`);
        el.innerHTML=d.wars.length?`<div class="clan-war-list">${d.wars.map(w=>`<div class="clan-war"><b>${esc(w.clanA)} <span>VS</span> ${esc(w.clanB)}</b><strong>${w.scoreA} - ${w.scoreB}</strong><small>${w.bye?'استراحت و صعود خودکار':`مرحله ${Number(w.round||1)} · ${w.status==='finished'?'پایان‌یافته':'برنامه‌ریزی‌شده'}`}</small></div>`).join('')}</div>`:empty('هنوز جنگی ثبت نشده','نبردهای باشگاهی در این بخش نمایش داده می‌شوند.');
      }
    }catch(e){el.innerHTML=empty('بارگذاری انجام نشد',e.message);}
  }
  function messageHTML(m){return `<div class="clan-message ${m.userId===profile().userId?'mine':''}"><span>${esc(m.avatar)}</span><div><b>${esc(m.name)}</b><p>${esc(m.message)}</p><small>${new Date(m.createdAt).toLocaleTimeString('fa-IR',{hour:'2-digit',minute:'2-digit'})}</small></div></div>`;}
  function canManage(m){return state.role==='leader'||(state.role==='officer'&&['member','elder'].includes(m.role));}
  function connectSocket(){
    if(!API_CONFIGURED||!global.io||!token())return;
    if(state.socket){state.socket.disconnect();state.socket=null;}
    state.socket=global.io(API,{auth:{token:token()},transports:['websocket','polling'],reconnection:true});
    state.socket.on('connect',()=>state.socket.emit('clan:join_room',{clanId:state.clan.id}));
    state.socket.on('clan:chat',m=>{if(state.tab==='chat'&&m.userId!==profile().userId){const box=$('clanChatMessages');if(box){box.insertAdjacentHTML('beforeend',messageHTML(m));box.scrollTop=box.scrollHeight;}}});
    state.socket.on('clan:typing',d=>{const el=$('clanTyping');if(el)el.textContent=`${d.name} در حال نوشتن است...`;});
    state.socket.on('clan:member_joined',()=>{if(state.tab==='members')renderTab();});
    state.socket.on('clan:member_left',()=>{if(state.tab==='members')renderTab();});
    state.socket.on('clan:member_kicked',d=>{if(d.userId===profile().userId){state.clan=null;refresh();toast('عضویت پایان یافت','از باشگاه خارج شدید.','warning');}else if(state.tab==='members')renderTab();});
    state.socket.on('clan:role_changed',d=>{if(d.userId===profile().userId){state.role=d.role;renderClan();}else if(state.tab==='members')renderTab();});
    state.socket.on('clan:request',()=>toast('درخواست جدید','یک درخواست عضویت دریافت شد.','info'));
    state.socket.on('clan:war_finished',()=>{if(state.tab==='wars')renderTab();toast('نتیجه جنگ ثبت شد','نتیجه مسابقه باشگاهی به‌روزرسانی شد.','success');});
  }
  async function create(){
    const name=$('clanCreateName')?.value||'',description=$('clanCreateDesc')?.value||'',logoName=$('clanLogoChoice')?.value||'lion',isPublic=$('clanPublic')?.checked??true;
    try{const d=await api('/api/clans',{method:'POST',body:JSON.stringify({name,description,logo:logoName,isPublic})});if(Number.isFinite(d.walletCoins)){const p=profile();p.coins=d.walletCoins;global.HokmStorage?.setProfile?.(p);global.HokmProfile?.updateUI?.();}global.HokmUI?.closeModal?.();toast('باشگاه ساخته شد',d.clan.name,'success');await refresh();}
    catch(e){toast('ساخت باشگاه ناموفق بود',e.message,'error');}
  }
  function createModal(){
    const options=LOGOS.map(x=>`<option value="${x}">${x}</option>`).join('');
    global.HokmUI?.openModal?.(`<div class="clan-create-form"><h2>🏰 ساخت باشگاه</h2><p>هزینه ساخت: <b>۵۰۰ سکه</b></p><label>نام باشگاه</label><input id="clanCreateName" maxlength="24" placeholder="نام اختصاصی (۳ تا ۲۴ حرف)"><label>توضیحات</label><textarea id="clanCreateDesc" maxlength="180" placeholder="درباره باشگاه..."></textarea><label>نشان باشگاه</label><select id="clanLogoChoice">${options}</select><label class="clan-check"><input id="clanPublic" type="checkbox" checked> باشگاه عمومی (عضویت مستقیم)</label><button id="btnCreateClan" class="clan-btn clan-btn-primary">ساخت باشگاه</button></div>`);
  }
  async function join(id){
    try{const d=await api(`/api/clans/${id}/join`,{method:'POST',body:JSON.stringify({})});global.HokmUI?.closeModal?.();toast(d.joined?'عضویت موفق':'درخواست ارسال شد',d.joined?'به باشگاه پیوستید.':'پس از تأیید مدیر اطلاع داده می‌شود.','success');await refresh();}
    catch(e){toast('عضویت ناموفق',e.message,'error');}
  }
  async function postMessage(e){
    e.preventDefault();const input=$('clanChatInput'),message=input?.value.trim();if(!message)return;
    input.disabled=true;
    try{const d=await api(`/api/clans/${state.clan.id}/chat`,{method:'POST',body:JSON.stringify({message})});const box=$('clanChatMessages');if(box){box.insertAdjacentHTML('beforeend',messageHTML(d.message));box.scrollTop=box.scrollHeight;}input.value='';}
    catch(err){toast('ارسال پیام ناموفق',err.message,'error');}finally{input.disabled=false;input.focus();}
  }
  async function leave(){if(!confirm('از ترک باشگاه مطمئن هستید؟'))return;try{await api(`/api/clans/${state.clan.id}/leave`,{method:'POST'});state.clan=null;state.socket?.disconnect();toast('از باشگاه خارج شدید','','success');await refresh();}catch(e){toast('خطا',e.message,'error');}}
  async function deleteClan(){if(!confirm('حذف باشگاه غیرقابل بازگشت است. ادامه می‌دهید؟'))return;try{await api(`/api/clans/${state.clan.id}`,{method:'DELETE'});state.clan=null;toast('باشگاه حذف شد','','success');await refresh();}catch(e){toast('خطا',e.message,'error');}}
  async function manageMember(userId,name){
    const role=prompt(`مدیریت ${name}\nنقش جدید: member / elder / officer\nبرای اخراج: kick`,'elder');if(!role)return;
    try{if(role==='kick')await api(`/api/clans/${state.clan.id}/kick`,{method:'POST',body:JSON.stringify({userId})});
      else await api(`/api/clans/${state.clan.id}/promote`,{method:'POST',body:JSON.stringify({userId,role})});
      toast('تغییر انجام شد','','success');renderTab();}catch(e){toast('عملیات ناموفق',e.message,'error');}
  }
  async function decide(rid,action){try{await api(`/api/clans/${state.clan.id}/requests/${rid}`,{method:'POST',body:JSON.stringify({action})});renderTab();}catch(e){toast('خطا',e.message,'error');}}
  function bind(){
    document.addEventListener('click',e=>{
      const target=e.target.closest('[data-action="clubs"],[data-view],[data-join],[data-clan-tab],[data-manage],[data-request],#btnCreateClan,#btnLeaveClan,#btnDeleteClan,#btnClanRefresh,#btnClubsCreate');
      if(!target)return;
      if(target.matches('[data-action="clubs"]'))open();
      else if(target.dataset.view)viewClan(Number(target.dataset.view));
      else if(target.dataset.join)join(Number(target.dataset.join));
      else if(target.dataset.clanTab){state.tab=target.dataset.clanTab;renderClan();}
      else if(target.dataset.manage)manageMember(target.dataset.manage,target.dataset.name);
      else if(target.dataset.request)decide(Number(target.dataset.request),target.dataset.decision);
      else if(target.id==='btnCreateClan')create();
      else if(target.id==='btnLeaveClan')leave();
      else if(target.id==='btnDeleteClan')deleteClan();
      else if(target.id==='btnClanRefresh')refresh();
      else if(target.id==='btnClubsCreate')createModal();
    });
    document.addEventListener('submit',e=>{if(e.target.id==='clanChatForm')postMessage(e);});
    $('clanSearchInput')?.addEventListener('input',()=>{clearTimeout(state.searchTimer);state.searchTimer=setTimeout(search,300);});
    $('clanSort')?.addEventListener('change',search);
  }
  function init(){bind();if(location.hash==='#clubs')open();}
  global.HokmClubs={init,open,refresh,search,viewClan,createModal,api};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})(window);
