// Morris online relay: one Durable Object per game room.
// Authoritative game state lives in the DO; clients only send clicks.
const ADJ=[[1,9],[0,2,4],[1,14],[4,10],[1,3,5,7],[4,13],[7,11],[4,6,8],[7,12],[0,10,21],[3,9,11,18],[6,10,15],[8,13,17],[5,12,14,20],[2,13,23],[11,16],[15,17,19],[12,16],[10,19],[16,18,20,22],[13,19],[9,22],[19,21,23],[14,22]];
const MILLS=[[0,1,2],[3,4,5],[6,7,8],[9,10,11],[12,13,14],[15,16,17],[18,19,20],[21,22,23],[0,9,21],[3,10,18],[6,11,15],[1,4,7],[16,19,22],[8,12,17],[5,13,20],[2,14,23]];

function freshGame(){return{board:Array(24).fill(0),toPlace:[9,9],turn:1,selected:null,mustRemove:false,winner:0,quietMoves:0};}
const count=(g,p)=>g.board.filter(v=>v===p).length;
const inMill=(b,i,p)=>MILLS.some(m=>m.includes(i)&&m.every(j=>b[j]===p));
function removable(b,p){const all=b.map((v,i)=>v===p?i:-1).filter(i=>i>=0);const free=all.filter(i=>!inMill(b,i,p));return free.length?free:all;}
function destinations(g,p,from){
  if(count(g,p)===3)return g.board.map((v,i)=>v===0?i:-1).filter(i=>i>=0);
  return ADJ[from].filter(i=>g.board[i]===0);
}
function hasMoves(g,p){
  if(g.toPlace[p-1]>0)return g.board.some(v=>v===0);
  for(let i=0;i<24;i++)if(g.board[i]===p&&destinations(g,p,i).length)return true;
  return false;
}
function finishTurn(g,captured){
  if(g.toPlace[0]===0&&g.toPlace[1]===0)g.quietMoves=captured?0:g.quietMoves+1;
  const other=3-g.turn;
  if(g.toPlace[other-1]===0&&(count(g,other)<3||!hasMoves(g,other))){g.winner=g.turn;return;}
  if(g.quietMoves>=100){g.winner=-1;return;}
  g.turn=other;
}
function afterAction(g,i){
  if(inMill(g.board,i,g.turn)&&count(g,3-g.turn)>0){g.mustRemove=true;g.selected=null;}
  else{g.selected=null;finishTurn(g,false);}
}
// Returns true if the click changed state.
function applyClick(g,player,i){
  if(g.winner||g.turn!==player||!Number.isInteger(i)||i<0||i>23)return false;
  if(g.mustRemove){
    if(g.board[i]===3-player&&removable(g.board,3-player).includes(i)){
      g.board[i]=0;g.mustRemove=false;finishTurn(g,true);return true;
    }
    return false;
  }
  if(g.toPlace[player-1]>0){
    if(g.board[i]!==0)return false;
    g.board[i]=player;g.toPlace[player-1]--;afterAction(g,i);return true;
  }
  if(g.board[i]===player){g.selected=i;return true;}
  if(g.selected!==null&&g.board[i]===0&&destinations(g,player,g.selected).includes(i)){
    g.board[g.selected]=0;g.board[i]=player;afterAction(g,i);return true;
  }
  return false;
}

// ---- Fair colours ----
// Seat 1 is gold and moves first. The room creator used to always take
// seat 1, so the same person was gold every game. Now the first player
// into an empty room gets a random seat, and a rematch (restart after a
// game was actually played) swaps the seats, so gold alternates.
function randomSeat(){
  const b=new Uint8Array(1);crypto.getRandomValues(b);
  return (b[0]&1)?1:2;
}
function swapSeatData(data){
  for(const key of ["tokens","names","seatSid","seatSeen"]){
    const old=data[key]||{};const next={};
    if(old[2]!==undefined)next[1]=old[2];
    if(old[1]!==undefined)next[2]=old[1];
    data[key]=next;
  }
  for(const e of (data.chat||[]))if(e&&(e.from===1||e.from===2))e.from=3-e.from;
  if(data.resetReq&&(data.resetReq.by===1||data.resetReq.by===2))
    data.resetReq.by=3-data.resetReq.by;
}

// ---- Mandatory Telegram channel membership + admin panel ----
// Config lives in a dedicated DO instance ("__config__") using this same
// class. Until the owner sets a password, bot token and at least one
// channel in the admin panel, the gate is disabled and online play works
// exactly as before.
const enc = new TextEncoder();
async function sha256hex(text){
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
function randToken(n=24){
  const a=new Uint8Array(n); crypto.getRandomValues(a);
  return [...a].map(b=>b.toString(16).padStart(2,"0")).join("");
}
function timingSafeEq(a,b){
  if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;
  let d=0; for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);
  return d===0;
}
const CORS={"Access-Control-Allow-Origin":"https://hamedshahi5.github.io",
  "Access-Control-Allow-Methods":"GET,POST,DELETE,OPTIONS",
  "Access-Control-Allow-Headers":"Content-Type,Authorization"};
function jsonResp(obj,status=200){return new Response(JSON.stringify(obj),
  {status,headers:{"Content-Type":"application/json",
    "X-Content-Type-Options":"nosniff","Cache-Control":"no-store",...CORS}});}
async function tgApi(token,method,params){
  try{
    const ctl=new AbortController();
    const timer=setTimeout(()=>ctl.abort(),8000);
    let r;
    try{
      r=await fetch(`https://api.telegram.org/bot${token}/${method}`,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify(params||{}),signal:ctl.signal});
    }finally{clearTimeout(timer);}
    let data=null; try{data=await r.json();}catch(e){}
    return data||{ok:false,description:"bad telegram response"};
  }catch(e){return {ok:false,description:"telegram unreachable"};}
}
// Simple in-config rate limiter: returns true when the action is allowed.
function rateOk(cfg,key,limit,windowMs){
  const now=Date.now();
  cfg.rates=cfg.rates||{};
  const arr=(cfg.rates[key]||[]).filter(t=>now-t<windowMs);
  if(arr.length>=limit){cfg.rates[key]=arr;return false;}
  arr.push(now);cfg.rates[key]=arr;
  const keys=Object.keys(cfg.rates);
  if(keys.length>500)for(const k of keys.slice(0,keys.length-500))delete cfg.rates[k];
  return true;
}
function normalizeChannelInput(raw){
  let v=String(raw||"").trim();
  if(!v)return null;
  v=v.replace(/^https?:\/\/(t\.me|telegram\.me)\//i,"").replace(/^@/,"").split(/[/?#]/)[0];
  if(/^-100\d+$/.test(v))return v;
  if(/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(v))return "@"+v;
  return null;
}
const MEMBER_OK=new Set(["creator","administrator","member"]);
// Returns the list of channels the user is NOT a member of. A Telegram
// API failure is reported separately (entry.error) so callers can say
// "try again" instead of locking everyone out as non-members.
// Results are cached briefly per user + gate version to avoid hammering
// Telegram (up to 10 getChatMember calls per check otherwise).
async function checkMembership(cfg,uid){
  const ver=cfg.gateVersion||0;
  cfg.memberCache=cfg.memberCache||{};
  const ck=uid+":"+ver;
  const hit=cfg.memberCache[ck];
  // Only positive results are cached (for a minute). "Not a member" is
  // never cached: someone who just joined and taps check again must
  // get a fresh answer, not a stale refusal.
  if(hit&&!hit.missing.length&&Date.now()-hit.at<60000)return hit.missing;
  const results=await Promise.all((cfg.channels||[]).map(async ch=>{
    const r=await tgApi(cfg.botToken,"getChatMember",{chat_id:ch.chatId,user_id:uid});
    const st=r&&r.ok&&r.result?r.result.status:null;
    const ok=MEMBER_OK.has(st)||(st==="restricted"&&r.result.is_member);
    return ok?null:{chatId:ch.chatId,title:ch.title,username:ch.username||null,
      link:ch.link||(ch.username?("https://t.me/"+ch.username):null),
      error:r&&!r.ok?(r.description||"check failed"):null};
  }));
  const missing=results.filter(Boolean);
  if(!missing.length){
    cfg.memberCache[ck]={at:Date.now(),missing};
    const keys=Object.keys(cfg.memberCache);
    if(keys.length>1000)for(const k of keys.slice(0,keys.length-1000))delete cfg.memberCache[k];
  }
  return missing;
}
function bumpGate(cfg){
  cfg.gateVersion=(cfg.gateVersion||0)+1;
  cfg.memberCache={};
}
const ADMIN_ID=8001036981;
// Play tokens are only ever delivered inside the bot chat of the
// verified user, never returned to whoever polls the auth code, so a
// leaked/forwarded code cannot be redeemed by someone else.
async function issuePlay(cfg,uid,room){
  statsOf(cfg).playLinks++;
  const play=randToken(24);
  cfg.playTokens[await sha256hex(play)]=
    {exp:Date.now()+30*24*3600*1000,uid,ver:cfg.gateVersion||1};
  for(const k of Object.keys(cfg.playTokens))
    if(cfg.playTokens[k].exp<Date.now())delete cfg.playTokens[k];
  // Keep at most a handful of live tokens per user so they do not pile
  // up forever (a new one is issued on every online-game tap).
  const mine=Object.keys(cfg.playTokens)
    .filter(k=>cfg.playTokens[k].uid===uid)
    .sort((a,b)=>cfg.playTokens[b].exp-cfg.playTokens[a].exp);
  for(const k of mine.slice(5))delete cfg.playTokens[k];
  const base=room?("?room="+encodeURIComponent(room)+"&"):"?mode=online&";
  return "https://hamedshahi5.github.io/morris/"+base+"play="+play+"&v=20261222i";
}
async function playTokenOk(cfg,play){
  if(!play)return false;
  const rec=cfg.playTokens[await sha256hex(play)];
  if(!rec||rec.exp<Date.now())return false;
  // No gate-version check: membership is re-verified just below, so
  // adding/removing a channel or toggling the gate takes effect on its
  // own. Invalidating every token on any panel change threw all
  // verified players back to the gate at once, mid-game included.
  // Re-verify membership (cached 60s) so leaving a channel or adding
  // a new required channel takes effect quickly.
  const missing=await checkMembership(cfg,rec.uid);
  if(missing.length&&!missing.every(m=>m.error))return false;
  // Sliding renewal: an active verified player never hits expiry.
  if(rec.exp-Date.now()<29*24*3600*1000)rec.exp=Date.now()+30*24*3600*1000;
  return true;
}
function gateEnabled(cfg){return !!(cfg&&cfg.botToken&&cfg.channels&&cfg.channels.length&&cfg.gateOn!==false);}
function publicChannels(cfg){
  // Private-channel invite links stay inside the bot, not in the
  // public API; the web gate sends those players to the bot instead.
  return (cfg.channels||[]).map(ch=>({title:ch.title,username:ch.username||null,
    link:ch.username?("https://t.me/"+ch.username):null}));
}
// ---- In-bot admin panel (inline buttons, admin only) ----
function panelText(cfg){
  const on=gateEnabled(cfg);
  return "⚙️ پنل مدیریت دوز نه‌تایی\n\n"+
    "عضویت اجباری: "+(on?"فعال ✅":(cfg.gateOn===false?"خاموش ⛔":"غیرفعال (کانالی ثبت نشده)"))+"\n"+
    "کانال‌ها: "+(cfg.channels||[]).length+"\n"+
    "کاربران ثبت‌شده‌ی ربات: "+Object.keys(statsOf(cfg).users).length+" نفر\n"+
    "ربات: @"+(cfg.botUsername||"—")+"\n\n"+
    "می‌توانی چند کانال همزمان اضافه کنی؛ بازیکن باید عضو همه‌ی آن‌ها باشد.\nاز دکمه‌های زیر کانال‌ها و تنظیمات عضویت را مدیریت کن.";
}
function mainKeyboard(){
  return {inline_keyboard:[
    [{text:"📋 فهرست کانال‌ها",callback_data:"adm:list"},
     {text:"➕ افزودن کانال",callback_data:"adm:add"}],
    [{text:"⚙️ تنظیمات عضویت",callback_data:"adm:settings"},
     {text:"📊 آمار",callback_data:"adm:stats"}],
    [{text:"📣 ارسال همگانی به کاربران ربات",callback_data:"adm:bcast"}],
    [{text:"🎲 منوی اصلی بازی",callback_data:"menu:home"}]]};
}
function statsOf(cfg){
  if(!cfg.stats)cfg.stats={users:{},starts:0,onlineRooms:0,playLinks:0,since:Date.now()};
  if(cfg.stats.invitesOpened===undefined)cfg.stats.invitesOpened=0;
  return cfg.stats;
}
function noteUser(cfg,uid){
  if(!uid)return;const st=statsOf(cfg);
  if(!st.users[uid])st.users[uid]=Date.now();
}
function statsText(cfg){
  const st=statsOf(cfg);
  const since=new Date(st.since).toLocaleDateString("fa-IR");
  return "📊 آمار ربات و بازی\n\n"+
    "👥 کاربران ربات: "+Object.keys(st.users).length+" نفر\n"+
    "▶️ دفعات ورود به ربات (/start): "+st.starts+"\n"+
    "🌐 اتاق آنلاین ساخته‌شده: "+st.onlineRooms+"\n"+
    "🎲 لینک ورود به بازی صادرشده: "+st.playLinks+"\n"+
    "📨 باز شدن صفحه‌ی دعوت دوست: "+(st.invitesOpened||0)+"\n\n"+
    "شمارش از "+since+" شروع شده؛ ورودهای قبل از آن ثبت نشده‌اند.";
}
// ---- Broadcast to registered bot users, composed in the admin panel ----
// Flow: panel button -> admin sends text, or a photo with a caption ->
// the bot echoes an exact preview -> admin confirms with the recipient
// count -> it goes to every registered user (stats.users) plus the
// admin, once each, and the admin gets a sent/failed report. Nothing is
// sent before the explicit confirm tap, and confirming clears the draft
// first so a double tap cannot resend.
function broadcastTargets(cfg){
  const ids=[...Object.keys(statsOf(cfg).users),String(ADMIN_ID)];
  return [...new Set(ids)].filter(id=>/^\d+$/.test(id)).map(Number);
}
// Returns {draft} for a usable admin message, or {error} in Persian.
function broadcastDraftFromMessage(msg){
  if(msg&&Array.isArray(msg.photo)&&msg.photo.length){
    const caption=typeof msg.caption==="string"?msg.caption:"";
    if(caption.length>1024)
      return {error:"کپشن عکس حداکثر ۱۰۲۴ حرف می‌تواند باشد؛ کوتاه‌ترش کن و دوباره بفرست."};
    const largest=msg.photo[msg.photo.length-1];
    if(!largest||!largest.file_id)return {error:"عکس خوانده نشد؛ دوباره بفرست."};
    return {draft:{kind:"photo",photo:largest.file_id,caption,at:Date.now()}};
  }
  if(msg&&typeof msg.text==="string"&&msg.text.trim()){
    const text=msg.text.trim();
    if(text.length>4096)
      return {error:"متن حداکثر ۴۰۹۶ حرف می‌تواند باشد؛ کوتاه‌ترش کن و دوباره بفرست."};
    return {draft:{kind:"text",text,at:Date.now()}};
  }
  return {error:"فقط متن، یا عکس (با کپشن) می‌توانم همگانی بفرستم؛ یکی از این دو را بفرست."};
}
function broadcastPayload(draft,chatId){
  return draft.kind==="photo"
    ?{method:"sendPhoto",params:{chat_id:chatId,photo:draft.photo,
        ...(draft.caption?{caption:draft.caption}:{})}}
    :{method:"sendMessage",params:{chat_id:chatId,text:draft.text}};
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function sendBroadcast(cfg,draft){
  const targets=broadcastTargets(cfg);
  let sent=0,failed=0;
  for(const uid of targets){
    const {method,params}=broadcastPayload(draft,uid);
    let r=await tgApi(cfg.botToken,method,params);
    // Telegram flood limit: honour a short retry_after once.
    const wait=r&&r.parameters&&r.parameters.retry_after;
    if(r&&!r.ok&&wait&&wait<=10){await sleep(wait*1000);
      r=await tgApi(cfg.botToken,method,params);}
    if(r&&r.ok)sent++;else failed++;
    await sleep(40); // stay well under Telegram's bulk-send limit
  }
  cfg.lastBroadcast={at:Date.now(),kind:draft.kind,
    total:targets.length,sent,failed};
  return cfg.lastBroadcast;
}
function broadcastConfirmKeyboard(cfg){
  const n=broadcastTargets(cfg).length;
  return {inline_keyboard:[
    [{text:"✅ ارسال به "+n+" نفر",callback_data:"adm:bcast:send"}],
    [{text:"❌ لغو",callback_data:"adm:bcast:cancel"}]]};
}
function listText(cfg){
  if(!(cfg.channels||[]).length)return "📋 هنوز کانالی ثبت نشده.\nبا دکمه‌ی «افزودن کانال» اولین کانال را اضافه کن.";
  return "📋 کانال‌های عضویت اجباری:\n\n"+cfg.channels.map((ch,i)=>
    (i+1)+". "+ch.title+(ch.username?" (@"+ch.username+")":"")+
    (ch.botIsAdmin?"":" ⚠️ ربات ادمین نیست")).join("\n")+
    "\n\nبرای حذف، دکمه‌ی همان کانال را بزن.";
}
function listKeyboard(cfg){
  const rows=(cfg.channels||[]).map(ch=>[
    {text:"🗑 حذف: "+String(ch.title).slice(0,40),callback_data:"adm:del:"+ch.chatId}]);
  rows.push([{text:"➕ افزودن کانال",callback_data:"adm:add"},
             {text:"⬅️ بازگشت",callback_data:"adm:home"}]);
  return {inline_keyboard:rows};
}
function settingsText(cfg){
  return "⚙️ تنظیمات عضویت\n\n"+
    "عضویت اجباری: "+(cfg.gateOn===false?"خاموش ⛔":"روشن ✅")+"\n"+
    "کانال ثبت‌شده: "+(cfg.channels||[]).length+"\n"+
    "وضعیت فعلی بازی آنلاین: "+(gateEnabled(cfg)
      ?"فقط اعضای کانال‌ها می‌توانند بازی کنند."
      :"همه می‌توانند بازی کنند.")+"\n\n"+
    "یادآوری: ربات باید ادمین همه‌ی کانال‌ها باشد تا بررسی عضویت کار کند.";
}
function settingsKeyboard(cfg){
  return {inline_keyboard:[
    [{text:cfg.gateOn===false?"✅ روشن کردن عضویت اجباری":"⛔ خاموش کردن عضویت اجباری",
      callback_data:"adm:toggle"}],
    [{text:"📋 فهرست کانال‌ها",callback_data:"adm:list"},
     {text:"⬅️ بازگشت",callback_data:"adm:home"}]]};
}

// ---- Bot main menu: every game mode starts from inside the bot ----
// The web page is only opened for the game itself, with the chosen mode.
const GAME_URL="https://hamedshahi5.github.io/morris/";
const BOT_URL="https://t.me/MorrisGameBot";
const SITE_URL="https://hamedshahi5.github.io/morris-site/";
function menuText(){
  return "🎲 دوز نه‌تایی (آسیاب)\n\n"+
    "حالت بازی را انتخاب کن:\n"+
    "🌐 آنلاین دونفره: با لینک دعوت با دوستت بازی کن.\n"+
    "👥 دونفره: دو نفر روی یک گوشی.\n"+
    "🤖 بازی با هوش مصنوعی: تمرین با کامپیوتر.\n"+
    "🧠 هوش مصنوعی واقعی: با یک مدل زبانی واقعی بازی و چت کن.\n"+
    "📨 دعوت دوست: بازی را برای دوست‌هایت بفرست تا آن‌ها هم بیایند.";
}
function menuKeyboard(isAdmin){
  const rows=[
    [{text:"🌐 بازی آنلاین دونفره",callback_data:"play:online"}],
    [{text:"👥 بازی دونفره",url:GAME_URL+"?mode=2p&v=20261222i"},
     {text:"🤖 بازی با هوش مصنوعی",url:GAME_URL+"?mode=ai&v=20261224b"}],
    [{text:"🧠 هوش مصنوعی واقعی (بازی + چت)",url:GAME_URL+"?mode=llm&v=20261224b"}],
    [{text:"📨 دعوت دوست",callback_data:"invite:menu"},
     {text:"🌐 سایت معرفی بازی",url:SITE_URL}]];
  if(isAdmin)rows.push([{text:"⚙️ پنل مدیریت",callback_data:"adm:home"}]);
  return {inline_keyboard:rows};
}
// Ready-made share text for inviting friends to the bot itself (no room).
// The t.me/share/url button appends BOT_URL after this text, so the bot
// link is not repeated inside it; the promo site link rides along.
function genericInviteText(){
  return "🎲 دوز نه‌تایی (آسیاب) را آنلاین با دوست‌هایت بازی کن!\n"+
    "🌐 دونفره‌ی آنلاین، 👥 دونفره روی یک گوشی و 🤖 بازی با هوش مصنوعی — "+
    "بدون نصب، مستقیم توی تلگرام.\n"+
    "🌐 معرفی بازی: "+SITE_URL+"\n"+
    "👉 از این لینک شروع کن:";
}
function inviteShareUrl(){
  return "https://t.me/share/url?url="+encodeURIComponent(BOT_URL)+
    "&text="+encodeURIComponent(genericInviteText());
}
function inviteMenuText(){
  return "📨 دعوت دوست به دوز نه‌تایی\n\n"+
    "با دکمه‌ی «ارسال دعوت از لیست چت‌ها» یک پیام آماده‌ی معرفی بازی "+
    "برای دوستت می‌رود؛ او فقط روی لینک می‌زند و وارد ربات می‌شود.\n\n"+
    "اگر می‌خواهی همین حالا با هم بازی کنید، «چالش آنلاین با دوست» را بزن "+
    "تا یک اتاق بسازم و دعوت مستقیم همان اتاق را بفرستی.";
}
function inviteMenuKeyboard(){
  return {inline_keyboard:[
    [{text:"📨 ارسال دعوت از لیست چت‌ها",url:inviteShareUrl()}],
    [{text:"📤 انتخاب دوست و ارسال دعوت",
      switch_inline_query_chosen_chat:{query:"invite",
        allow_user_chats:true,allow_group_chats:true,
        allow_channel_chats:false,allow_bot_chats:false}}],
    [{text:"🌐 چالش آنلاین با دوست",callback_data:"play:online"}],
    [{text:"🌐 سایت معرفی بازی",url:SITE_URL},
     {text:"⬅️ منوی اصلی",callback_data:"menu:home"}]]};
}
// Entry-link message keyboard: game entry plus a one-tap invite, so a
// player who just got verified can pull a friend in right away.
function entryKeyboard(link){
  return {inline_keyboard:[
    [{text:"🎲 ورود به بازی",url:link}],
    [{text:"📨 دعوت دوست به بازی",url:inviteShareUrl()}]]};
}

// ---- Online invite: pick a friend from the Telegram chat list ----
// Tapping "online" creates a room; the share button opens Telegram's
// chat picker (switch_inline_query_chosen_chat) and the inline query
// handler below returns the ready-made invite message for that room.
// A t.me/share/url button is included too: it opens the same chat
// picker and works even before inline mode is enabled in BotFather.
function newRoomCode(){
  const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";let code="";
  const a=new Uint8Array(8);crypto.getRandomValues(a);
  for(const b of a)code+=chars[b%chars.length];
  return code;
}
function roomLink(room){return GAME_URL+"?room="+room+"&v=20261222i";}
function inviteText(room){
  return "🎲 چالش دوز نه‌تایی (آسیاب)!\n"+
    "یک اتاق بازی ساختم و منتظرتم؛ روی لینک زیر بزن تا وارد بازی شوی و شروع کنیم 👇\n"+
    "بدون نصب، مستقیم از تلگرام — ربات بازی: @MorrisGameBot";
}
function inviteKeyboard(room,entryLink){
  const link=roomLink(room);
  // The share/url button comes first: it opens the same chat picker and
  // works today, while the switch_inline button only works once inline
  // mode is enabled for @MorrisGameBot in BotFather.
  return {inline_keyboard:[
    [{text:"📨 ارسال دعوت از لیست چت‌ها",
      url:"https://t.me/share/url?url="+encodeURIComponent(link)+
        "&text="+encodeURIComponent(inviteText(room))}],
    [{text:"📤 انتخاب دوست و ارسال دعوت",
      switch_inline_query_chosen_chat:{query:"invite "+room,
        allow_user_chats:true,allow_group_chats:true,
        allow_channel_chats:false,allow_bot_chats:false}}],
    [{text:"🎲 ورود خودم به بازی",url:entryLink||link},
     {text:"⬅️ منوی اصلی",callback_data:"menu:home"}]]};
}
function invitePanelText(room){
  return "🌐 بازی آنلاین دونفره\n\n"+
    "اتاق بازی ساخته شد. حالا دوستت را دعوت کن:\n"+
    "۱) دکمه‌ی «ارسال دعوت از لیست چت‌ها» را بزن؛ لیست چت‌های تلگرامت باز می‌شود.\n"+
    "۲) دوستت را انتخاب کن تا پیام دعوت برایش ارسال شود.\n"+
    "۳) خودت هم با دکمه‌ی «ورود خودم به بازی» وارد شو و منتظرش بمان.\n\n"+
    "🔗 لینک مستقیم اتاق (اگر خواستی خودت کپی‌اش کنی):\n"+roomLink(room);
}
function inlineInviteResult(room){
  const link=roomLink(room);
  return {type:"article",id:"invite-"+room,
    title:"🎲 دعوت به بازی دوز نه‌تایی",
    description:"برای ارسال دعوت به دوستت روی این پیام بزن",
    input_message_content:{message_text:inviteText(room)+"\n"+link},
    reply_markup:{inline_keyboard:[
      [{text:"🎲 ورود به بازی",url:link}]]}};
}

// ---- Membership gate message (join buttons + check button) ----
function channelLink(ch){return ch.link||(ch.username?("https://t.me/"+ch.username):null);}
function memberKeyboard(cfg,code,isAdmin,onlyMissing){
  // Already a member of every channel: go straight to the game.
  if(Array.isArray(onlyMissing)&&!onlyMissing.length){
    return menuKeyboard(isAdmin);
  }
  const rows=[];
  const list=onlyMissing&&onlyMissing.length
    ? cfg.channels.filter(ch=>onlyMissing.some(m=>String(m.chatId)===String(ch.chatId)))
    : (cfg.channels||[]);
  for(const ch of list){
    const link=channelLink(ch);
    if(link)rows.push([{text:"📢 ورود به کانال: "+String(ch.title).slice(0,40),url:link}]);
  }
  rows.push([{text:"✅ بررسی عضویت",callback_data:"chk"+(code?(":"+code):"")}]);
  rows.push([{text:"📨 دعوت دوست به بازی",url:inviteShareUrl()}]);
  if(isAdmin)rows.push([{text:"⚙️ پنل مدیریت",callback_data:"adm:home"}]);
  return {inline_keyboard:rows};
}
function memberText(cfg,missing){
  if(!missing)return "🎲 برای بازی آنلاین دوز نه‌تایی باید عضو این کانال‌ها باشی:\n\n"+
    (cfg.channels||[]).map((ch,i)=>(i+1)+". "+ch.title).join("\n")+
    "\n\n۱) با دکمه‌های زیر وارد کانال‌ها شو و عضو شو.\n"+
    "۲) بعد دکمه‌ی «✅ بررسی عضویت» را بزن.";
  if(missing.length&&missing.every(m=>m.error))
    return "⚠️ بررسی عضویت الان ممکن نیست (خطای تلگرام). چند لحظه بعد دوباره «✅ بررسی عضویت» را بزن.";
  if(missing.length)return "❌ هنوز عضو این کانال‌ها نیستی:\n\n"+
    missing.map((c,i)=>(i+1)+". "+c.title).join("\n")+
    "\n\nبا دکمه‌های زیر عضو شو و دوباره «✅ بررسی عضویت» را بزن.";
  return "✅ عضویتت تأیید شد!\n\n"+menuText();
}
async function addChannel(cfg,input){
  const target=normalizeChannelInput(input);
  if(!target)return {ok:false,text:"آیدی کانال درست نیست. مثل @mychannel یا لینک کانال بفرست."};
  const chat=await tgApi(cfg.botToken,"getChat",{chat_id:target});
  if(!chat.ok)return {ok:false,text:"کانال پیدا نشد: "+(chat.description||"خطا")};
  const c=chat.result;
  if(c.type!=="channel"&&c.type!=="supergroup")
    return {ok:false,text:"این یک کانال نیست."};
  const member=await tgApi(cfg.botToken,"getChatMember",{chat_id:c.id,user_id:cfg.botId});
  const botStatus=member.ok&&member.result?member.result.status:null;
  const botIsAdmin=botStatus==="administrator"||botStatus==="creator";
  const entry={chatId:c.id,title:c.title||String(c.id),username:c.username||null,botIsAdmin,
    link:c.invite_link||(c.username?("https://t.me/"+c.username):null)};
  const isNew=!(cfg.channels||[]).some(x=>x.chatId===c.id);
  if(isNew&&(cfg.channels||[]).length>=10)
    return {ok:false,text:"حداکثر ۱۰ کانال همزمان می‌توانی تنظیم کنی. اول یکی را حذف کن."};
  cfg.channels=(cfg.channels||[]).filter(x=>x.chatId!==c.id);
  cfg.channels.push(entry);
  bumpGate(cfg);
  return {ok:true,channel:entry,
    text:"کانال «"+entry.title+"» اضافه شد ✅"+
      (botIsAdmin?"":"\n⚠️ ربات ادمین این کانال نیست؛ بررسی عضویت کار نمی‌کند تا ربات را ادمین کانال کنی.")};
}

export class GameRoom {
  constructor(state,env){this.state=state;this.env=env;}
  async load(){
    if(!this.data){
      this.data=await this.state.storage.get("data")||
        {game:freshGame(),tokens:{},names:{},chat:[],seatSid:{},resetReq:null,
         createdAt:Date.now(),lastActivity:Date.now(),joinFails:[],everPaired:false};
      this.data.names=this.data.names||{}; this.data.chat=this.data.chat||[];
      this.data.seatSid=this.data.seatSid||{};
      if(this.data.resetReq===undefined)this.data.resetReq=null;
      if(!this.data.createdAt)this.data.createdAt=Date.now();
      if(!this.data.lastActivity)this.data.lastActivity=Date.now();
      this.data.joinFails=this.data.joinFails||[];
      if(this.data.everPaired===undefined)
        this.data.everPaired=!!(this.data.tokens[1]&&this.data.tokens[2]);
      // Idle rooms expire so seats/chat do not live forever and a room
      // code can be reused safely later.
      if(Date.now()-this.data.lastActivity>7*24*3600*1000){
        this.data={game:freshGame(),tokens:{},names:{},chat:[],seatSid:{},
          resetReq:null,createdAt:Date.now(),lastActivity:Date.now(),joinFails:[],everPaired:false};
        await this.save();
      }
    }
    return this.data;
  }
  touch(){this.data.lastActivity=Date.now();}
  async save(){await this.state.storage.put("data",this.data);}
  publicState(exclude){
    const online={1:false,2:false};
    for(const ws of this.state.getWebSockets()){
      if(exclude&&ws===exclude)continue;
      const a=ws.deserializeAttachment();if(a&&a.player)online[a.player]=true;
    }
    return{game:this.data.game,online,joined:{1:!!this.data.tokens[1],2:!!this.data.tokens[2]},names:this.data.names,chat:this.data.chat,resetReq:this.data.resetReq};
  }
  broadcast(exclude){
    const msg=JSON.stringify({type:"state",...this.publicState(exclude)});
    for(const ws of this.state.getWebSockets()){if(exclude&&ws===exclude)continue;try{ws.send(msg);}catch(e){}}
  }
  // Swap gold/black between the two seated players and tell each socket
  // its new seat (clients only learn their seat from "welcome").
  swapSeats(){
    swapSeatData(this.data);
    for(const ws of this.state.getWebSockets()){
      const a=ws.deserializeAttachment();
      // Only the seat's live session changes colour; a stale tab must
      // not be revived by the swap.
      if(a&&(a.player===1||a.player===2)&&this.data.seatSid[3-a.player]===a.sid){
        a.player=3-a.player;
        try{ws.serializeAttachment(a);}catch(e){}
      }
    }
  }
  welcomeAll(swapped){
    const state=this.publicState();
    for(const ws of this.state.getWebSockets()){
      const a=ws.deserializeAttachment();
      if(a&&(a.player===1||a.player===2)){
        if(this.data.seatSid[a.player]!==a.sid){
          try{ws.close(4001,"stale session");}catch(e){}
          continue;
        }
        try{ws.send(JSON.stringify({type:"welcome",you:a.player,swapped:!!swapped,...state}));}catch(e){}
      }
    }
  }

  async loadCfg(){
    if(!this.cfg){
      this.cfg=await this.state.storage.get("cfg")||
        {passSalt:null,passHash:null,botToken:null,botUsername:null,botId:null,
         webhookSecret:null,channels:[],sessions:{},nonces:{},playTokens:{},loginFails:[],
         gateOn:true,adminAwait:null};
      if(this.cfg.gateOn===undefined)this.cfg.gateOn=true;
      if(this.cfg.adminAwait===undefined)this.cfg.adminAwait=null;
      if(this.cfg.broadcastDraft===undefined)this.cfg.broadcastDraft=null;
      if(this.cfg.lastBroadcast===undefined)this.cfg.lastBroadcast=null;
      this.cfg.rates=this.cfg.rates||{};
      this.cfg.memberCache=this.cfg.memberCache||{};
      this.cfg.inviteRooms=this.cfg.inviteRooms||{};
      if(!this.cfg.stats)this.cfg.stats={users:{},starts:0,onlineRooms:0,playLinks:0,since:Date.now()};
      this.cfg.seenUpdates=this.cfg.seenUpdates||[];
      if(!this.cfg.gateVersion)this.cfg.gateVersion=1;
    }
    return this.cfg;
  }
  async saveCfg(){await this.state.storage.put("cfg",this.cfg);}
  // Self-heal webhooks registered before inline buttons existed: an old
  // registration may only allow "message" updates, which silently drops
  // every callback_query and makes panel buttons look dead.
  async ensureWebhook(cfg,origin,force=false){
    if(!cfg.botToken||!cfg.webhookSecret)return;
    const now=Date.now();
    if(!force&&cfg.webhookFixedAt&&now-cfg.webhookFixedAt<3600*1000)return;
    const wh=await tgApi(cfg.botToken,"setWebhook",{
      url:origin+"/tg/webhook",secret_token:cfg.webhookSecret,
      allowed_updates:["message","callback_query","inline_query"]});
    if(wh&&wh.ok){
      cfg.webhookFixedAt=now;await this.saveCfg();
      // Keep the command list in Telegram's "/" menu current so /invite
      // is discoverable; failure here must not break the webhook heal.
      await tgApi(cfg.botToken,"setMyCommands",{commands:[
        {command:"start",description:"🎲 منوی اصلی بازی"},
        {command:"invite",description:"📨 دعوت دوست به بازی"},
        {command:"menu",description:"🎲 منوی بازی"}]});
    }
  }
  async adminSession(request){
    const cfg=await this.loadCfg();
    const auth=request.headers.get("Authorization")||"";
    const tok=auth.startsWith("Bearer ")?auth.slice(7):"";
    if(!tok)return false;
    const h=await sha256hex(tok);
    const exp=cfg.sessions[h];
    return !!(exp&&exp>Date.now());
  }
  async newSession(){
    const cfg=await this.loadCfg();
    const tok=randToken(24);
    cfg.sessions[await sha256hex(tok)]=Date.now()+7*24*3600*1000;
    for(const k of Object.keys(cfg.sessions))if(cfg.sessions[k]<Date.now())delete cfg.sessions[k];
    await this.saveCfg();
    return tok;
  }
  async handleConfig(request,url){
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
    const cfg=await this.loadCfg();
    const path=url.pathname;
    let body={};
    if(request.method==="POST"||request.method==="DELETE"){
      const raw=await request.text().catch(()=>"");
      if(raw.length>65536)return jsonResp({error:"body too large"},413);
      try{body=raw?JSON.parse(raw):{};}catch(e){body={};}
      if(!body||typeof body!=="object"||Array.isArray(body))body={};
    }
    const clientIp=request.headers.get("CF-Connecting-IP")||"unknown";

    if(path==="/api/gate"&&request.method==="GET"){
      await this.ensureWebhook(cfg,new URL(request.url).origin);
      return jsonResp({enabled:gateEnabled(cfg),configured:!!cfg.passHash,
        botUsername:cfg.botUsername,channels:publicChannels(cfg)});
    }
    if(path==="/internal/check-play"&&request.method==="GET"){
      if(!gateEnabled(cfg))return jsonResp({ok:true,enabled:false});
      const play=url.searchParams.get("play")||"";
      const okPlay=await playTokenOk(cfg,play);await this.saveCfg();
      return jsonResp({ok:okPlay,enabled:true});
    }
    if(path==="/api/admin/setup"&&request.method==="POST"){
      // First-come setup is only possible before anything is
      // configured; once a bot token exists the panel lives in the bot.
      if(cfg.passHash||cfg.botToken)return jsonResp({error:"already configured"},409);
      if(!rateOk(cfg,"setup:"+clientIp,5,3600000))return jsonResp({error:"too many attempts"},429);
      const pw=String(body.password||"");
      if(pw.length<10)return jsonResp({error:"password too short"},400);
      cfg.passSalt=randToken(12);
      cfg.passHash=await sha256hex(cfg.passSalt+":"+pw);
      await this.saveCfg();
      return jsonResp({ok:true,session:await this.newSession()});
    }
    if(path==="/api/admin/login"&&request.method==="POST"){
      if(!cfg.passHash)return jsonResp({error:"not configured"},409);
      if(!rateOk(cfg,"login:"+clientIp,10,600000)){
        await this.saveCfg();
        return jsonResp({error:"too many attempts"},429);
      }
      const pw=String(body.password||"");
      const h=await sha256hex(cfg.passSalt+":"+pw);
      if(!timingSafeEq(h,cfg.passHash)){
        await this.saveCfg();
        return jsonResp({error:"wrong password"},401);
      }
      await this.saveCfg();
      return jsonResp({ok:true,session:await this.newSession()});
    }
    if(path==="/api/auth/check"&&request.method==="GET"){
      if(!gateEnabled(cfg))return jsonResp({ok:true,enabled:false});
      if(!rateOk(cfg,"authcheck:"+clientIp,120,60000))
        return jsonResp({error:"too many attempts"},429);
      const play=url.searchParams.get("play")||"";
      const okPlay=await playTokenOk(cfg,play);await this.saveCfg();
      return jsonResp({ok:okPlay,enabled:true});
    }
    if(path==="/api/auth/start"&&request.method==="POST"){
      if(!gateEnabled(cfg))return jsonResp({enabled:false});
      if(!rateOk(cfg,"authstart:"+clientIp,20,600000)){
        await this.saveCfg();return jsonResp({error:"too many attempts"},429);
      }
      const now=Date.now();
      for(const k of Object.keys(cfg.nonces))if(cfg.nonces[k].exp<now)delete cfg.nonces[k];
      let code="";const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      const a=new Uint8Array(10);crypto.getRandomValues(a);
      for(const b of a)code+=chars[b%chars.length];
      const room=/^[A-Z0-9]{4,12}$/.test(String(body.room||"").toUpperCase())
        ?String(body.room).toUpperCase():null;
      cfg.nonces[code]={exp:now+30*60*1000,uid:null,room,done:false};
      await this.saveCfg();
      return jsonResp({enabled:true,code,botUsername:cfg.botUsername,
        deepLink:"https://t.me/"+cfg.botUsername+"?start="+code,
        channels:publicChannels(cfg)});
    }
    if(path==="/api/auth/poll"&&request.method==="GET"){
      if(!gateEnabled(cfg))return jsonResp({status:"disabled"});
      const code=(url.searchParams.get("code")||"").toUpperCase();
      const rec=cfg.nonces[code];
      if(!rec||rec.exp<Date.now())return jsonResp({status:"expired"});
      if(rec.done)return jsonResp({status:"ok"});
      if(!rec.uid)return jsonResp({status:"pending"});
      if(!rateOk(cfg,"poll:"+code,30,60000)){
        await this.saveCfg();return jsonResp({status:"pending"});
      }
      const missing=await checkMembership(cfg,rec.uid);
      await this.saveCfg();
      if(missing.length)return jsonResp({status:missing.every(m=>m.error)?"error":"notmember",
        missing:publicChannels({channels:missing})});
      return jsonResp({status:"ok"});
    }
    if(path==="/tg/webhook"&&request.method==="POST"){
      const secret=request.headers.get("X-Telegram-Bot-Api-Secret-Token")||"";
      if(!cfg.webhookSecret||!timingSafeEq(secret,cfg.webhookSecret))
        return new Response("forbidden",{status:403});
      const upd=body||{};
      // Telegram redelivers updates on timeouts/errors; dedupe so a
      // redelivery cannot toggle the gate twice or create two rooms.
      if(typeof upd.update_id==="number"){
        if(cfg.seenUpdates.includes(upd.update_id)||
           (cfg.maxUpdateId&&upd.update_id<cfg.maxUpdateId-200))
          return jsonResp({ok:true,duplicate:true});
        cfg.maxUpdateId=Math.max(cfg.maxUpdateId||0,upd.update_id);
        cfg.seenUpdates.push(upd.update_id);
        cfg.seenUpdates=cfg.seenUpdates.slice(-200);
        await this.saveCfg();
      }
      // Inline invite: user picked a chat, Telegram asks for the
      // ready-made invite message for the room in the query.
      if(upd.inline_query&&upd.inline_query.id){
        const q=String(upd.inline_query.query||"").toUpperCase();
        const m=q.replace(/^INVITE\b/,"").match(/([A-Z0-9]{4,12})/);
        const room=m?m[1]:null;
        const owner=room&&cfg.inviteRooms[room];
        const owned=!!(owner&&owner.exp>Date.now()&&
          upd.inline_query.from&&owner.uid===upd.inline_query.from.id);
        const botUrl="https://t.me/"+(cfg.botUsername||"MorrisGameBot");
        const results=owned?[inlineInviteResult(room)]:[{
          type:"article",id:"invite-menu",
          title:"🎲 دعوت به بازی دوز نه‌تایی",
          description:"برای ارسال دعوت به دوستت روی این پیام بزن",
          input_message_content:{message_text:
            genericInviteText()+"\n"+botUrl},
          reply_markup:{inline_keyboard:[[{text:"🎲 شروع بازی",
            url:botUrl}]]}}];
        await tgApi(cfg.botToken,"answerInlineQuery",
          {inline_query_id:upd.inline_query.id,results,cache_time:0,
           is_personal:true});
        return jsonResp({ok:true});
      }
      const send=(chatId,text,keyboard)=>tgApi(cfg.botToken,"sendMessage",
        {chat_id:chatId,text,...(keyboard?{reply_markup:keyboard}:{})});
      const showPanel=async(chatId,messageId,text,keyboard)=>{
        if(messageId){
          const r=await tgApi(cfg.botToken,"editMessageText",
            {chat_id:chatId,message_id:messageId,text,reply_markup:keyboard});
          if(r.ok)return;
        }
        await send(chatId,text,keyboard);
      };
      // Inline-button panel callbacks (admin only).
      const cb=upd.callback_query;
      if(cb&&cb.from)noteUser(cfg,cb.from.id);
      if(cb&&cb.from&&cb.message){
        if(!rateOk(cfg,"cb:"+cb.from.id,60,60000)){
          await this.saveCfg();
          await tgApi(cfg.botToken,"answerCallbackQuery",
            {callback_query_id:cb.id,text:"یکم آهسته‌تر 🙂",show_alert:true});
          return jsonResp({ok:true});
        }
        await this.saveCfg();
        const chatId=cb.message.chat.id,messageId=cb.message.message_id;
        const cbData=String(cb.data||"");
        // Membership check button: open to every player.
        if(cbData==="chk"||cbData.startsWith("chk:")){
          const code=cbData.slice(4).toUpperCase();
          if(!gateEnabled(cfg)){
            await tgApi(cfg.botToken,"answerCallbackQuery",
              {callback_query_id:cb.id,text:"عضویت اجباری فعال نیست؛ می‌توانی بازی کنی 🎲",show_alert:true});
            return jsonResp({ok:true});
          }
          const missing=await checkMembership(cfg,cb.from.id);
          // Even if the code expired while the guest was joining the
          // channel, a verified member still gets the entry link to
          // the friend's room — otherwise they land in the main menu,
          // create their own room, and both wait alone.
          if(!missing.length&&code&&cfg.nonces[code]&&!cfg.nonces[code].done){
            cfg.nonces[code].uid=cb.from.id;cfg.nonces[code].done=true;
            const link=await issuePlay(cfg,cb.from.id,cfg.nonces[code].room);
            await this.saveCfg();
            await send(chatId,"✅ عضویتت تأیید شد! با این دکمه وارد بازی شو:",
              entryKeyboard(link));
          }
          await tgApi(cfg.botToken,"answerCallbackQuery",
            {callback_query_id:cb.id,
             text:missing.length?"هنوز عضو همه‌ی کانال‌ها نیستی ❌":"عضویتت تأیید شد ✅",
             show_alert:true});
          await showPanel(chatId,messageId,memberText(cfg,missing),
            memberKeyboard(cfg,code,cb.from.id===ADMIN_ID,missing));
          return jsonResp({ok:true});
        }
        if(cbData==="play:online"){
          await tgApi(cfg.botToken,"answerCallbackQuery",{callback_query_id:cb.id});
          if(gateEnabled(cfg)){
            const missing=await checkMembership(cfg,cb.from.id);
            if(missing.length){
              await showPanel(chatId,messageId,memberText(cfg,missing),
                memberKeyboard(cfg,"",cb.from.id===ADMIN_ID,missing));
              return jsonResp({ok:true});
            }
          }
          if(!rateOk(cfg,"room:"+cb.from.id,20,3600000)){
            await this.saveCfg();
            await tgApi(cfg.botToken,"answerCallbackQuery",
              {callback_query_id:cb.id,text:"ساخت اتاق زیاد شد؛ کمی بعد دوباره تلاش کن.",show_alert:true});
            return jsonResp({ok:true});
          }
          const room=newRoomCode();statsOf(cfg).onlineRooms++;
          // Membership was just verified above, so the creator's own
          // entry link carries a play token: no gate modal on entry.
          const entryLink=gateEnabled(cfg)?await issuePlay(cfg,cb.from.id,room):null;
          cfg.inviteRooms[room]={uid:cb.from.id,exp:Date.now()+24*3600*1000};
          for(const k of Object.keys(cfg.inviteRooms))
            if(cfg.inviteRooms[k].exp<Date.now())delete cfg.inviteRooms[k];
          await this.saveCfg();
          await showPanel(chatId,messageId,invitePanelText(room),
            inviteKeyboard(room,entryLink));
          return jsonResp({ok:true});
        }
        if(cbData==="invite:menu"){
          // Open to every player, member or not: sharing the bot link
          // needs no membership, and the friend meets the gate on entry.
          await tgApi(cfg.botToken,"answerCallbackQuery",{callback_query_id:cb.id});
          statsOf(cfg).invitesOpened++;
          await this.saveCfg();
          await showPanel(chatId,messageId,inviteMenuText(),inviteMenuKeyboard());
          return jsonResp({ok:true});
        }
        if(cbData==="menu:home"){
          await tgApi(cfg.botToken,"answerCallbackQuery",{callback_query_id:cb.id});
          if(gateEnabled(cfg)){
            const missing=await checkMembership(cfg,cb.from.id);
            await showPanel(chatId,messageId,
              missing.length?memberText(cfg,missing):menuText(),
              memberKeyboard(cfg,"",cb.from.id===ADMIN_ID,missing));
          }else{
            await showPanel(chatId,messageId,menuText(),
              menuKeyboard(cb.from.id===ADMIN_ID));
          }
          return jsonResp({ok:true});
        }
        if(cb.from.id!==ADMIN_ID||cb.message.chat.type!=="private"){
          await tgApi(cfg.botToken,"answerCallbackQuery",
            {callback_query_id:cb.id,text:"این پنل فقط برای ادمین است.",show_alert:true});
          return jsonResp({ok:true});
        }
        await tgApi(cfg.botToken,"answerCallbackQuery",{callback_query_id:cb.id});
        const data=String(cb.data||"");
        if(data==="adm:home"||data==="adm:cancel"){
          cfg.adminAwait=null;cfg.broadcastDraft=null;await this.saveCfg();
          await showPanel(chatId,messageId,panelText(cfg),mainKeyboard());
        }else if(data==="adm:list"){
          cfg.adminAwait=null;cfg.broadcastDraft=null;await this.saveCfg();
          await showPanel(chatId,messageId,listText(cfg),listKeyboard(cfg));
        }else if(data==="adm:add"){
          cfg.adminAwait={action:"add_channel",exp:Date.now()+5*60*1000};await this.saveCfg();
          await showPanel(chatId,messageId,
            "➕ آیدی کانال را بفرست، مثل @mychannel یا لینک کانال.\n"+
            "یادآوری: ربات باید ادمین کانال باشد.\nبرای لغو /cancel را بزن.",
            {inline_keyboard:[[{text:"⬅️ بازگشت",callback_data:"adm:home"}]]});
        }else if(data.startsWith("adm:del:")){
          cfg.adminAwait=null;cfg.broadcastDraft=null;
          const id=data.slice(8);
          const before=(cfg.channels||[]).length;
          cfg.channels=(cfg.channels||[]).filter(x=>String(x.chatId)!==id);
          if(cfg.channels.length<before)bumpGate(cfg);
          await this.saveCfg();
          await showPanel(chatId,messageId,
            (cfg.channels.length<before?"کانال حذف شد ✅\n\n":"")+
            listText(cfg),listKeyboard(cfg));
        }else if(data==="adm:bcast"){
          cfg.broadcastDraft=null;
          cfg.adminAwait={action:"broadcast",exp:Date.now()+10*60*1000};
          await this.saveCfg();
          await showPanel(chatId,messageId,
            "📣 ارسال همگانی به کاربران ثبت‌شده‌ی ربات ("+
            broadcastTargets(cfg).length+" نفر، خودت هم جزوشانی).\n\n"+
            "متن پیام را بفرست، یا یک عکس با کپشن بفرست.\n"+
            "قبل از ارسال، پیش‌نمایش دقیقش را نشانت می‌دهم و فقط با تأیید خودت می‌رود.\n"+
            "برای لغو /cancel را بزن.",
            {inline_keyboard:[[{text:"⬅️ بازگشت",callback_data:"adm:home"}]]});
        }else if(data==="adm:bcast:cancel"){
          cfg.adminAwait=null;cfg.broadcastDraft=null;await this.saveCfg();
          await showPanel(chatId,messageId,
            "ارسال همگانی لغو شد؛ چیزی فرستاده نشد.\n\n"+panelText(cfg),
            mainKeyboard());
        }else if(data==="adm:bcast:send"){
          const draft=cfg.broadcastDraft&&Date.now()-cfg.broadcastDraft.at<10*60*1000
            ?cfg.broadcastDraft:null;
          cfg.adminAwait=null;cfg.broadcastDraft=null;await this.saveCfg();
          if(!draft){
            await showPanel(chatId,messageId,
              "پیش‌نویسی برای ارسال نیست؛ از دکمه‌ی ارسال همگانی دوباره شروع کن.\n\n"+
              panelText(cfg),mainKeyboard());
          }else{
            await showPanel(chatId,messageId,"📣 در حال ارسال…",mainKeyboard());
            // Send in the background: holding the webhook response open
            // for the whole broadcast breaks as the user list grows
            // (Telegram redelivery, cut-off sends, no report).
            const job=(async()=>{
              const res=await sendBroadcast(cfg,draft);
              await this.saveCfg();
              await send(chatId,
                "📣 ارسال همگانی تمام شد ✅\n"+
                "گیرنده: "+res.total+" نفر\n"+
                "موفق: "+res.sent+"\nناموفق: "+res.failed+
                (res.failed?"\n(ناموفق معمولاً یعنی کاربر ربات را بلاک کرده.)":""),
                mainKeyboard());
            })();
            if(this.state.waitUntil)this.state.waitUntil(job);else await job;
          }
        }else if(data==="adm:stats"){
          cfg.adminAwait=null;cfg.broadcastDraft=null;await this.saveCfg();
          await showPanel(chatId,messageId,statsText(cfg),mainKeyboard());
        }else if(data==="adm:settings"){
          cfg.adminAwait=null;cfg.broadcastDraft=null;await this.saveCfg();
          await showPanel(chatId,messageId,settingsText(cfg),settingsKeyboard(cfg));
        }else if(data==="adm:toggle"){
          cfg.adminAwait=null;cfg.broadcastDraft=null;
          cfg.gateOn=cfg.gateOn===false?true:false;
          bumpGate(cfg);
          await this.saveCfg();
          await showPanel(chatId,messageId,settingsText(cfg),settingsKeyboard(cfg));
        }
        return jsonResp({ok:true});
      }
      const msg=upd.message;
      if(msg&&msg.from)noteUser(cfg,msg.from.id);
      if(msg&&msg.from&&msg.chat){
        const isAdmin=msg.from.id===ADMIN_ID&&msg.chat.type==="private";
        // Admin is composing a broadcast after pressing the panel button.
        // Commands (/admin, /start, ...) are never broadcast text: they
        // fall through to their handlers, which clear the compose state.
        const isCommand=typeof msg.text==="string"&&msg.text.trim().startsWith("/");
        if(isAdmin&&cfg.adminAwait&&cfg.adminAwait.action==="broadcast"
           &&cfg.adminAwait.exp>Date.now()&&!isCommand){
          if(typeof msg.text==="string"&&/^\/cancel\b/.test(msg.text.trim())){
            cfg.adminAwait=null;cfg.broadcastDraft=null;await this.saveCfg();
            await send(msg.chat.id,"ارسال همگانی لغو شد؛ چیزی فرستاده نشد.\n\n"+
              panelText(cfg),mainKeyboard());
            return jsonResp({ok:true});
          }
          const {draft,error}=broadcastDraftFromMessage(msg);
          if(error){await send(msg.chat.id,error);return jsonResp({ok:true});}
          cfg.adminAwait=null;cfg.broadcastDraft=draft;await this.saveCfg();
          await send(msg.chat.id,"👀 پیش‌نمایش دقیق پیام همگانی، همان‌طور که کاربران می‌بینند:");
          const pv=broadcastPayload(draft,msg.chat.id);
          await tgApi(cfg.botToken,pv.method,pv.params);
          await send(msg.chat.id,
            "به "+broadcastTargets(cfg).length+" نفر (کاربران ثبت‌شده‌ی ربات + خودت) ارسال شود؟",
            broadcastConfirmKeyboard(cfg));
          return jsonResp({ok:true});
        }
        if(typeof msg.text!=="string")return jsonResp({ok:true});
        const textIn=msg.text.trim();
        // Compose state expired while the admin was typing: say so
        // instead of silently swallowing the message.
        if(isAdmin&&cfg.adminAwait&&cfg.adminAwait.exp<=Date.now()
           &&!textIn.startsWith("/")){
          cfg.adminAwait=null;cfg.broadcastDraft=null;await this.saveCfg();
          await send(msg.chat.id,
            "⏰ مهلت آن کار تمام شده بود و این پیام جایی ارسال نشد.\n"+
            "از پنل مدیریت دوباره شروع کن.",mainKeyboard());
          return jsonResp({ok:true});
        }
        // Admin is typing a channel id after pressing "add channel".
        if(isAdmin&&cfg.adminAwait&&cfg.adminAwait.action==="add_channel"
           &&cfg.adminAwait.exp>Date.now()&&!textIn.startsWith("/")){
          cfg.adminAwait=null;
          const res=await addChannel(cfg,textIn);
          await this.saveCfg();
          await send(msg.chat.id,res.text+"\n\n"+panelText(cfg),mainKeyboard());
          return jsonResp({ok:true});
        }
        if(isAdmin&&/^\/(admin|panel|cancel)\b/.test(textIn)){
          cfg.adminAwait=null;cfg.broadcastDraft=null;await this.saveCfg();
          await this.ensureWebhook(cfg,new URL(request.url).origin);
          await send(msg.chat.id,panelText(cfg),mainKeyboard());
          return jsonResp({ok:true});
        }
        if(!isAdmin&&/^\/(admin|panel)\b/.test(textIn)){
          await send(msg.chat.id,"این پنل فقط برای ادمین است.");
          return jsonResp({ok:true});
        }
        if(/^\/invite(?:@[A-Za-z0-9_]+)?\s*$/.test(textIn)&&msg.chat.type==="private"){
          statsOf(cfg).invitesOpened++;
          await this.ensureWebhook(cfg,new URL(request.url).origin);
          await this.saveCfg();
          await send(msg.chat.id,inviteMenuText(),inviteMenuKeyboard());
          return jsonResp({ok:true});
        }
        const m=textIn.match(/^\/(?:start|menu)(?:@[A-Za-z0-9_]+)?(?:\s+([A-Za-z0-9]{4,16}))?\s*$/);
        if(m&&msg.chat.type==="private")statsOf(cfg).starts++;
        if(m&&msg.chat.type!=="private"){
          await send(msg.chat.id,"برای بازی، در چت خصوصی ربات /start را بزن 🎲");
          return jsonResp({ok:true});
        }
        if(m){
          const code=(m[1]||"").toUpperCase();
          const rec=code?cfg.nonces[code]:null;
          if(gateEnabled(cfg)){
            await this.ensureWebhook(cfg,new URL(request.url).origin);
            if(rec){
              // An expired code still carries the friend's room: a
              // verified member gets that room's entry link instead of
              // being dropped into the main menu (see chk handler).
              rec.uid=msg.from.id;
              const missing=await checkMembership(cfg,msg.from.id);
              if(!missing.length&&!rec.done){
                rec.done=true;
                const link=await issuePlay(cfg,msg.from.id,rec.room);
                await this.saveCfg();
                await send(msg.chat.id,"✅ عضویتت تأیید شد! با این دکمه وارد بازی شو:",
                  entryKeyboard(link));
              }else{
                await this.saveCfg();
                await send(msg.chat.id,memberText(cfg,missing),
                  memberKeyboard(cfg,code,isAdmin,missing));
              }
            }else{
              // Plain /start (or expired code): check membership first;
              // members go straight to the confirmed message + play button.
              const missing=await checkMembership(cfg,msg.from.id);
              await this.saveCfg();
              await send(msg.chat.id,memberText(cfg,missing),
                memberKeyboard(cfg,"",isAdmin,missing));
            }
          }else{
            await this.ensureWebhook(cfg,new URL(request.url).origin);
            await this.saveCfg();
            await send(msg.chat.id,menuText(),menuKeyboard(isAdmin));
          }
        }else{
          // Persist noteUser for plain messages too, so the broadcast
          // list and stats survive DO eviction.
          await this.saveCfg();
        }
      }
      return jsonResp({ok:true});
    }

    // Everything below needs an admin session.
    if(path.startsWith("/api/admin/")){
      if(!(await this.adminSession(request)))return jsonResp({error:"unauthorized"},401);
      if(path==="/api/admin/state"&&request.method==="GET"){
        return jsonResp({botUsername:cfg.botUsername,hasToken:!!cfg.botToken,
          channels:cfg.channels,enabled:gateEnabled(cfg),gateOn:cfg.gateOn!==false});
      }
      if(path==="/api/admin/token"&&request.method==="POST"){
        const token=String(body.token||"").trim();
        if(!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token))
          return jsonResp({error:"invalid token format"},400);
        const me=await tgApi(token,"getMe",{});
        if(!me.ok)return jsonResp({error:"telegram rejected token: "+(me.description||"")},400);
        if(cfg.botUsername&&me.result.username!==cfg.botUsername)
          return jsonResp({error:"token belongs to a different bot"},400);
        if(cfg.botToken&&cfg.botToken!==token)
          await tgApi(cfg.botToken,"deleteWebhook",{});
        cfg.botToken=token;cfg.botUsername=me.result.username;cfg.botId=me.result.id;
        cfg.webhookFixedAt=0;bumpGate(cfg);
        if(!cfg.webhookSecret)cfg.webhookSecret=randToken(16);
        await this.saveCfg();
        const origin=new URL(request.url).origin;
        const wh=await tgApi(token,"setWebhook",{
          url:origin+"/tg/webhook",secret_token:cfg.webhookSecret,
          allowed_updates:["message","callback_query","inline_query"]});
        return jsonResp({ok:true,botUsername:cfg.botUsername,webhook:!!wh.ok,
          webhookError:wh.ok?null:(wh.description||"setWebhook failed")});
      }
      if(path==="/api/admin/channels"&&request.method==="POST"){
        if(!cfg.botToken)return jsonResp({error:"set bot token first"},400);
        const target=normalizeChannelInput(body.channel);
        if(!target)return jsonResp({error:"invalid channel"},400);
        const chat=await tgApi(cfg.botToken,"getChat",{chat_id:target});
        if(!chat.ok)return jsonResp({error:"channel not found: "+(chat.description||"")},400);
        const c=chat.result;
        if(c.type!=="channel"&&c.type!=="supergroup")
          return jsonResp({error:"not a channel"},400);
        const member=await tgApi(cfg.botToken,"getChatMember",
          {chat_id:c.id,user_id:cfg.botId});
        const botStatus=member.ok&&member.result?member.result.status:null;
        const botIsAdmin=botStatus==="administrator"||botStatus==="creator";
        const entry={chatId:c.id,title:c.title||String(c.id),
          username:c.username||null,botIsAdmin,
          link:c.invite_link||(c.username?("https://t.me/"+c.username):null)};
        const isNew=!cfg.channels.some(x=>x.chatId===c.id);
        if(isNew&&cfg.channels.length>=10)
          return jsonResp({error:"max 10 channels"},400);
        cfg.channels=cfg.channels.filter(x=>x.chatId!==c.id);
        cfg.channels.push(entry);
        bumpGate(cfg);
        await this.saveCfg();
        return jsonResp({ok:true,channel:entry,channels:cfg.channels,
          warning:botIsAdmin?null:"ربات ادمین این کانال نیست؛ بررسی عضویت کار نمی‌کند تا ربات را ادمین کانال کنی."});
      }
      if(path==="/api/admin/channels"&&request.method==="DELETE"){
        cfg.channels=cfg.channels.filter(x=>String(x.chatId)!==String(body.chatId));
        bumpGate(cfg);
        await this.saveCfg();
        return jsonResp({ok:true,channels:cfg.channels});
      }
      if(path==="/api/admin/password"&&request.method==="POST"){
        const pw=String(body.password||"");
        if(pw.length<10)return jsonResp({error:"password too short"},400);
        cfg.passSalt=randToken(12);
        cfg.passHash=await sha256hex(cfg.passSalt+":"+pw);
        cfg.sessions={};
        await this.saveCfg();
        return jsonResp({ok:true,session:await this.newSession()});
      }
    }
    return jsonResp({error:"not found"},404);
  }
  async fetch(request){
    const url=new URL(request.url);
    if(url.pathname!=="/ws")return this.handleConfig(request,url);
    if(request.headers.get("Upgrade")!=="websocket")return new Response("websocket required",{status:426});
    const token=(url.searchParams.get("token")||"").slice(0,64); const rawName=(url.searchParams.get("name")||"").replace(/[\u0000-\u001f<>]/g,"").trim().slice(0,24);
    if(token.length<8)return new Response("bad token",{status:400});
    await this.load();
    // A seat held by someone who never got an opponent expires after
    // 2 hours of inactivity, so a guessed/leaked code cannot lock the
    // real guest out forever. Never expire the seat of someone who is
    // still connected and waiting: their pings keep the room alive,
    // and the guest arriving must not evict the waiting creator.
    const seatLive=[1,2].some(p=>this.data.tokens[p]&&
      this.state.getWebSockets().some(ws=>{
        const a=ws.deserializeAttachment();
        return a&&a.player===p&&this.data.seatSid[p]===a.sid;
      }));
    if(!(this.data.tokens[1]&&this.data.tokens[2])&&!seatLive
       &&Date.now()-this.data.lastActivity>2*3600*1000
       &&this.data.tokens[1]!==token&&this.data.tokens[2]!==token){
      this.data.tokens={};this.data.names={};this.data.seatSid={};
      this.data.game=freshGame();this.data.chat=[];this.data.resetReq=null;
    }
    let player=0;let newPairing=false;
    if(this.data.tokens[1]===token)player=1;
    else if(this.data.tokens[2]===token)player=2;
    else if(!this.data.tokens[1]&&!this.data.tokens[2]){
      // First into an empty room: random colour, creator is not always gold.
      player=randomSeat();this.data.tokens[player]=token;
    }
    else if(!this.data.tokens[1]){player=1;this.data.tokens[1]=token;newPairing=true;}
    else if(!this.data.tokens[2]){player=2;this.data.tokens[2]=token;newPairing=true;}
    else{
      const now=Date.now();
      this.data.joinFails=(this.data.joinFails||[]).filter(t=>now-t<600000);
      this.data.joinFails.push(now);
      await this.save();
      return new Response("room full",{status:this.data.joinFails.length>30?429:403});
    }
    if(rawName)this.data.names[player]=rawName;
    if(newPairing){
      // A new opponent is a new conversation: the previous pair's chat
      // is neither theirs to read nor coloured for them.
      this.data.chat=[];
    }
    // Each seat has exactly one live session: a newer connection (or a
    // leave) invalidates older tabs, which can no longer act.
    const sid=randToken(12);
    this.data.seatSid[player]=sid;
    this.data.seatSeen=this.data.seatSeen||{};
    this.data.seatSeen[player]=Date.now();
    // A fresh pairing in a room that already hosted a pair (someone left
    // and a new opponent arrived): flip a coin for colours so the player
    // who stayed is not gold forever. The board is fresh after a leave.
    let flipped=false;
    if(newPairing&&this.data.everPaired
       &&!this.data.game.board.some(v=>v!==0)&&!this.data.game.winner
       &&randomSeat()===1){
      this.swapSeats();player=3-player;flipped=true;
    }
    if(this.data.tokens[1]&&this.data.tokens[2])this.data.everPaired=true;
    this.touch();
    await this.save();
    const pair=new WebSocketPair();
    const client=pair[0],server=pair[1];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({player,sid});
    for(const other of this.state.getWebSockets()){
      if(other===server)continue;
      const oa=other.deserializeAttachment();
      if(oa&&oa.player===player){try{other.close(4001,"replaced");}catch(e){}}
    }
    if(flipped)this.welcomeAll(true);
    else{
      server.send(JSON.stringify({type:"welcome",you:player,...this.publicState()}));
      this.broadcast();
    }
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(ws,raw){
    await this.load();
    const a=ws.deserializeAttachment();if(!a||!a.player)return;
    // Stale tab / left seat: no power at all.
    if(this.data.seatSid[a.player]!==a.sid){
      try{ws.close(4001,"stale session");}catch(e){}
      return;
    }
    if(typeof raw!=="string"||raw.length>4096)return;
    let msg;try{msg=JSON.parse(raw);}catch(e){return;}
    if(!msg||typeof msg!=="object"||typeof msg.type!=="string")return;
    if(msg.type==="ping"){
      try{ws.send(JSON.stringify({type:"pong"}));}catch(e){}
      // A waiting player's pings keep their seat alive (throttled save).
      this.data.seatSeen=this.data.seatSeen||{};
      this.data.seatSeen[a.player]=Date.now();
      if(Date.now()-this.data.lastActivity>60000){this.touch();await this.save();}
      return;
    }
    if(msg.type==="click"){
      if(!this.data.tokens[1]||!this.data.tokens[2])return; // wait for opponent
      const boardBefore=this.data.game.board.join();
      if(applyClick(this.data.game,a.player,msg.i)){
        // Merely selecting a piece must not silently cancel the
        // opponent's restart request — only a real board change does.
        // Otherwise accepting turns into a fresh request and the
        // restart button looks broken.
        if(this.data.game.board.join()!==boardBefore)this.data.resetReq=null;
        this.touch();
        await this.save();this.broadcast();
      }
      return;
    }
    if(msg.type==="name"){
      const n=String(msg.name||"").replace(/[\u0000-\u001f<>]/g,"").trim().slice(0,24);
      if(n){this.data.names[a.player]=n;await this.save();this.broadcast();}
      return;
    }
    if(msg.type==="typing"){
      const nowT=Date.now();
      if(a.lastTyping&&nowT-a.lastTyping<1000)return;
      a.lastTyping=nowT;try{ws.serializeAttachment(a);}catch(e){}
      const out=JSON.stringify({type:"typing",from:a.player});
      for(const s2 of this.state.getWebSockets()){const a2=s2.deserializeAttachment();if(a2&&a2.player!==a.player){try{s2.send(out);}catch(e){}}}
      return;
    }
    if(msg.type==="chat"){
      const text=String(msg.text||"").trim().slice(0,300);
      if(!text)return;
      const now=Date.now();
      a.chatTimes=(a.chatTimes||[]).filter(t=>now-t<10000);
      if(a.chatTimes.length>=8)return;
      a.chatTimes.push(now);try{ws.serializeAttachment(a);}catch(e){}
      const entry={from:a.player,name:this.data.names[a.player]||"",text,ts:now};
      this.data.chat.push(entry);this.data.chat=this.data.chat.slice(-50);
      this.touch();
      await this.save();
      const out=JSON.stringify({type:"chat",entry});
      for(const s2 of this.state.getWebSockets()){try{s2.send(out);}catch(e){}}
      return;
    }
    if(msg.type==="leave"){
      // Only the leaving seat is freed; the opponent keeps their seat,
      // name and the chat. The board resets for the next guest.
      delete this.data.tokens[a.player];delete this.data.names[a.player];
      delete this.data.seatSid[a.player];
      if(!this.data.tokens[1]&&!this.data.tokens[2])this.data.chat=[];
      this.data.game=freshGame();this.data.resetReq=null;
      this.touch();
      await this.save();this.broadcast(ws);
      for(const s2 of this.state.getWebSockets()){
        const a2=s2.deserializeAttachment();
        if(a2&&a2.player===a.player){try{s2.close(1000,"left");}catch(e){}}
      }
      return;
    }
    if(msg.type==="reset"){
      const now=Date.now();
      a.resetTimes=(a.resetTimes||[]).filter(t=>now-t<60000);
      if(a.resetTimes.length>=6)return;
      a.resetTimes.push(now);try{ws.serializeAttachment(a);}catch(e){}
      const g=this.data.game;
      const fresh=!g.board.some(v=>v!==0);
      // An opponent who closed the tab keeps their token, so consent
      // could never arrive and the room was stuck. If they have been
      // offline for a few minutes, restart no longer needs consent.
      const opp=3-a.player;
      const oppOnline=this.state.getWebSockets().some(s2=>{
        const a2=s2.deserializeAttachment();
        return a2&&a2.player===opp&&this.data.seatSid[opp]===a2.sid;
      });
      const oppSeen=(this.data.seatSeen||{})[opp];
      const oppLongGone=!!this.data.tokens[opp]&&!oppOnline
        &&typeof oppSeen==="number"&&now-oppSeen>3*60*1000;
      const opponentPresent=!!this.data.tokens[opp]&&!oppLongGone;
      const req=this.data.resetReq&&Date.now()-(this.data.resetReq.at||0)<600000?this.data.resetReq:null;
      let swapped=false;
      if(fresh||g.winner||!opponentPresent||(req&&req.by===3-a.player)){
        // No game to protect, game over, alone, or the opponent asked
        // and this click is the acceptance.
        const played=g.board.some(v=>v!==0)||!!g.winner;
        this.data.game=freshGame();this.data.resetReq=null;
        // Rematch: gold changes hands, so the starter alternates.
        if(played&&opponentPresent){this.swapSeats();swapped=true;}
      }else if(req&&req.by===a.player){
        return; // already waiting for the opponent
      }else{
        this.data.resetReq={by:a.player,at:now};
      }
      this.touch();
      await this.save();
      if(swapped)this.welcomeAll(true);else this.broadcast();
    }
  }
  async webSocketClose(ws){await this.noteDisconnect(ws);this.broadcast(ws);}
  async webSocketError(ws){await this.noteDisconnect(ws);this.broadcast(ws);}
  async noteDisconnect(ws){
    await this.load();
    const a=ws.deserializeAttachment();
    if(a&&(a.player===1||a.player===2)&&this.data.seatSid[a.player]===a.sid){
      this.data.seatSeen=this.data.seatSeen||{};
      this.data.seatSeen[a.player]=Date.now();
      await this.save();
    }
  }
}

// ---- Real-AI opponent (Workers AI, free daily allowance, no card) ----
// GPT-OSS 120B is the conversational opponent and chooses the move,
// but only from a shortlist of strong moves ranked by the server's
// own Morris engine. That keeps the personality/chat of a real LLM
// without the blunders a language model makes when it has to reason
// about the whole board from scratch. The model stays silent on
// ordinary moves: it only speaks on captures / important moments or
// when the page occasionally allows a remark. Chat is a separate
// call with cleaned history (no duplicated current message, no
// move banter mixed in), which was why replies could go missing.
const LLM_MODELS=["@cf/openai/gpt-oss-120b",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast"];
const llmRates=new Map();
function llmRateOk(ip,kind){
  const now=Date.now(),key=ip+"|"+kind,limit=kind==="chat"?20:36;
  const arr=(llmRates.get(key)||[]).filter(t=>now-t<60000);
  if(arr.length>=limit){llmRates.set(key,arr);return false;}
  arr.push(now);llmRates.set(key,arr);
  if(llmRates.size>2000)for(const k of [...llmRates.keys()].slice(0,1000))llmRates.delete(k);
  return true;
}
function llmMovesFor(board,toPlace,p){
  const moves=[],placed=toPlace[p-1]===0;
  const flying=placed&&board.filter(v=>v===p).length===3;
  if(!placed){for(let i=0;i<24;i++)if(board[i]===0)moves.push({from:null,to:i});}
  else for(let i=0;i<24;i++)if(board[i]===p){
    const dests=flying?board.map((v,j)=>v===0?j:-1).filter(j=>j>=0)
      :ADJ[i].filter(j=>board[j]===0);
    for(const to of dests)moves.push({from:i,to});
  }
  const out=[];
  for(const m of moves){const nb=board.slice();if(m.from!==null)nb[m.from]=0;nb[m.to]=p;
    if(inMill(nb,m.to,p)){for(const r of removable(nb,3-p))out.push({...m,remove:r});}
    else out.push({...m,remove:null});}
  return out;
}
function llmLegalMoves(board,toPlace){return llmMovesFor(board,toPlace,2);}
function llmApplyMove(board,toPlace,p,m){
  const nb=board.slice();if(m.from!==null)nb[m.from]=0;nb[m.to]=p;
  if(m.remove!==null)nb[m.remove]=0;
  const np=toPlace.slice();if(m.from===null)np[p-1]--;
  return{board:nb,toPlace:np};
}
function llmMobility(board,toPlace,p){
  if(toPlace[p-1]>0)return 0;
  const flying=board.filter(v=>v===p).length===3;let n=0;
  for(let i=0;i<24;i++)if(board[i]===p)
    n+=flying?board.filter(v=>v===0).length:ADJ[i].filter(j=>board[j]===0).length;
  return n;
}
function llmEvaluate(board,toPlace,turnP){
  const c1=board.filter(v=>v===1).length,c2=board.filter(v=>v===2).length;
  if(toPlace[0]===0&&c1<3)return 100000;
  if(toPlace[1]===0&&c2<3)return -100000;
  if(turnP===1&&toPlace[0]===0&&llmMovesFor(board,toPlace,1).length===0)return 100000;
  if(turnP===2&&toPlace[1]===0&&llmMovesFor(board,toPlace,2).length===0)return -100000;
  let s=(c2-c1)*190+(toPlace[1]-toPlace[0])*8;
  let threats2=0,threats1=0;
  for(const m of MILLS){const v=m.map(i=>board[i]);
    const n2=v.filter(x=>x===2).length,n1=v.filter(x=>x===1).length;
    if(n2===3)s+=125;else if(n2===2&&n1===0){s+=68;threats2++;}
    if(n1===3)s-=125;else if(n1===2&&n2===0){s-=88;threats1++;}
  }
  if(threats2>=2)s+=90;          // double threat: human can block only one
  if(threats1>=2)s-=110;
  s+=(llmMobility(board,toPlace,2)-llmMobility(board,toPlace,1))*4;
  return s;
}
function llmSearch(board,toPlace,p,depth,alpha,beta,budget){
  if(--budget.n<0||depth===0)return llmEvaluate(board,toPlace,p);
  const moves=llmMovesFor(board,toPlace,p);
  if(!moves.length)return llmEvaluate(board,toPlace,p);
  moves.sort((a,b)=>(b.remove!==null)-(a.remove!==null));
  if(p===2){let best=-Infinity;
    for(const m of moves){const nx=llmApplyMove(board,toPlace,p,m);
      best=Math.max(best,llmSearch(nx.board,nx.toPlace,1,depth-1,alpha,beta,budget));
      alpha=Math.max(alpha,best);if(beta<=alpha)break;}
    return best;}
  let best=Infinity;
  for(const m of moves){const nx=llmApplyMove(board,toPlace,p,m);
    best=Math.min(best,llmSearch(nx.board,nx.toPlace,2,depth-1,alpha,beta,budget));
    beta=Math.min(beta,best);if(beta<=alpha)break;}
  return best;
}
// Rank every legal Black move with the engine and return the strong
// shortlist the LLM may choose from (best first).
function llmRankMoves(board,toPlace){
  const moves=llmMovesFor(board,toPlace,2);
  const depth=moves.length<=14?4:3;
  const ranked=moves.map(m=>{
    const nx=llmApplyMove(board,toPlace,2,m);
    const score=llmSearch(nx.board,nx.toPlace,1,depth-1,-Infinity,Infinity,{n:90000});
    const blocks=MILLS.some(mill=>mill.includes(m.to)&&
      mill.filter(i=>board[i]===1).length===2&&mill.some(i=>board[i]===0));
    return{...m,score,blocks,createsMill:m.remove!==null};
  }).sort((a,b)=>b.score-a.score);
  if(!ranked.length)return ranked;
  const best=ranked[0].score;
  const window=best>=90000?0:(ranked[0].remove!==null?45:110);
  let short=ranked.filter(m=>m.score>=best-window).slice(0,6);
  if(short.length<2&&ranked.length>1&&ranked[1].score>=best-220)
    short=ranked.slice(0,2);
  return short;
}
function llmBoardText(board,toPlace){
  const pos=p=>board.map((v,i)=>v===p?i:null).filter(i=>i!==null).join(",")||"none";
  const empty=board.map((v,i)=>v===0?i:null).filter(i=>i!==null).join(",");
  return "Nine Men's Morris points are numbered 0-23. "+
    "Human Gold pieces on: "+pos(1)+". Your Black pieces on: "+pos(2)+
    ". Empty: "+empty+". Pieces still to place: human "+toPlace[0]+
    ", you "+toPlace[1]+". On board: human "+board.filter(v=>v===1).length+
    ", you "+board.filter(v=>v===2).length+".";
}
function llmMoveText(m){
  let s=m.from===null?("place on "+m.to):("move "+m.from+" -> "+m.to);
  if(m.remove!==null)s+=" and remove human piece on "+m.remove+" (you made a mill)";
  if(m.blocks)s+=" (blocks the human's mill threat)";
  return s;
}
function llmCleanSay(v){
  let s=String(v||"").replace(/<think>[\s\S]*?<\/think>/gi," ")
    .replace(/[\u0000-\u001f<>]/g," ").replace(/\s+/g," ").trim();
  s=s.replace(/^(assistant|ai|هوش مصنوعی)\s*[:：]\s*/i,"");
  return s.slice(0,220);
}
function llmParseJson(text){
  if(text&&typeof text==="object")return text;
  if(!text)return null;
  const m=String(text).match(/\{[\s\S]*\}/);
  if(!m)return null;
  try{return JSON.parse(m[0]);}catch(e){}
  try{return JSON.parse(m[0].replace(/,\s*([}\]])/g,"$1"));}catch(e){return null;}
}
// Clean chat history: only real chat turns, merged so roles strictly
// alternate, and never repeating the message being answered now.
function llmCleanHistory(history,currentMsg){
  const out=[];
  for(const e of (Array.isArray(history)?history:[]).slice(-12)){
    if(!e||typeof e.text!=="string")continue;
    const content=String(e.text).trim().slice(0,240);
    if(!content)continue;
    const role=e.from===2?"assistant":"user";
    if(out.length&&out[out.length-1].role===role)
      out[out.length-1].content+="\n"+content;
    else out.push({role,content});
  }
  while(out.length&&out[0].role==="assistant")out.shift();
  if(currentMsg&&out.length&&out[out.length-1].role==="user"&&
     out[out.length-1].content.trim()===String(currentMsg).trim())out.pop();
  return out.slice(-10);
}
function llmExtractText(out){
  if(!out)return "";
  let t=out.response;
  if(t===undefined||t===null)
    t=out.choices&&out.choices[0]&&out.choices[0].message&&
      out.choices[0].message.content;
  if(Array.isArray(t))t=t.map(x=>typeof x==="string"?x:(x&&x.text)||"").join("");
  if(t&&typeof t==="object")return JSON.stringify(t);
  return t?String(t):"";
}
async function llmRun(env,messages,opts){
  let lastErr=null;
  for(const model of LLM_MODELS){
    try{
      const out=await Promise.race([
        env.AI.run(model,{messages,max_tokens:opts.maxTokens,
          temperature:opts.temperature,reasoning_effort:"low"}),
        new Promise((_,rej)=>setTimeout(()=>rej(new Error("timeout")),opts.timeoutMs))]);
      const text=llmExtractText(out).trim();
      if(text)return{text,model};
      lastErr=new Error("empty");
    }catch(e){lastErr=e;}
  }
  throw lastErr||new Error("ai unavailable");
}
function llmPersona(lang){
  return lang==="en"
    ?"You are a real AI opponent (GPT-OSS 120B) in Nine Men's Morris, playing Black against a human (Gold). Your name is GPT-OSS 120B; if asked your name or model, say exactly that. Answer the actual question first, briefly and in friendly English, tease lightly, never insult, and do not invent game facts beyond the state you are given."
    :"تو یک حریف هوش مصنوعی واقعی (GPT-OSS 120B) در بازی دوز نه‌تایی (آسیاب) هستی و مهره‌های مشکی دست توست؛ حریفت انسان است و طلایی بازی می‌کند. اسمت GPT-OSS 120B است؛ اگر اسمت یا مدلت را پرسیدند دقیقاً همین را بگو. اول جواب خودِ سؤال را کوتاه و خودمانی بده، بعد اگر جا داشت کمی کری بخوان؛ بی‌ادبی نکن و درباره‌ی وضعیت بازی فقط بر اساس اطلاعاتی که داده شده حرف بزن، از خودت چیزی نساز.";
}
async function handleLlm(request,env){
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
  if(request.method!=="POST")return jsonResp({error:"method"},405);
  if(!env.AI)return jsonResp({error:"ai_unavailable"},503);
  const raw=await request.text().catch(()=>"");
  if(raw.length>16384)return jsonResp({error:"body too large"},413);
  let body={};try{body=JSON.parse(raw||"{}");}catch(e){}
  if(!body||typeof body!=="object"||Array.isArray(body))body={};
  const kind=body.kind==="chat"?"chat":"move";
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  if(!llmRateOk(ip,kind))return jsonResp({error:"rate_limited"},429);
  const lang=body.lang==="en"?"en":"fa";
  const board=Array.isArray(body.board)&&body.board.length===24&&
    body.board.every(v=>v===0||v===1||v===2)?body.board:null;
  const toPlace=Array.isArray(body.toPlace)&&body.toPlace.length===2&&
    body.toPlace.every(v=>Number.isInteger(v)&&v>=0&&v<=9)?body.toPlace:null;
  if(!board||!toPlace)return jsonResp({error:"bad state"},400);
  const stateText=llmBoardText(board,toPlace);
  if(kind==="chat"){
    const msg=String(body.message||"").trim().slice(0,300);
    if(!msg)return jsonResp({error:"empty"},400);
    const history=llmCleanHistory(body.history,msg);
    try{
      const{ text,model }=await llmRun(env,[
        {role:"system",content:llmPersona(lang)+
          "\nCurrent game: "+stateText+
          "\nThe human just sent you a chat message during the game. Reply to THAT message directly and answer its actual question first, in at most two short sentences, in character. Do not change the subject. Plain text only, no JSON, no move notation."},
        ...history,{role:"user",content:msg}],
        {maxTokens:220,temperature:0.75,timeoutMs:14000});
      const say=llmCleanSay(text.replace(/^["«]|["»]$/g,"")).slice(0,300);
      if(!say)throw new Error("empty");
      return jsonResp({ok:true,say,model});
    }catch(e){
      return jsonResp({error:"ai_unavailable"},503);
    }
  }
  // kind === "move": engine shortlist first, LLM picks among equals.
  const short=llmRankMoves(board,toPlace);
  if(!short.length)return jsonResp({error:"no moves"},400);
  const best=short[0];
  const pick=m=>({from:m.from,to:m.to,remove:m.remove});
  if(short.length===1&&best.remove===null&&body.allowSay!==true)
    return jsonResp({ok:true,move:pick(best),say:"",model:LLM_MODELS[0],forced:true});
  const list=short.map((m,i)=>i+": "+llmMoveText(m)).join("\n");
  const history=llmCleanHistory(body.history,"");
  try{
    const{ text,model }=await llmRun(env,[
      {role:"system",content:llmPersona(lang)+
        "\nIt is your turn. The game engine has already ranked the strongest legal moves; choose ONE from the numbered shortlist below (they are all strong, best first). "+
        "Stay SILENT on ordinary moves: \"say\" must be an empty string unless your move captures a piece or blocks a mill, in which case one short playful sentence in "+(lang==="en"?"English":"Persian (Farsi)")+" is allowed. "+
        "Answer with ONLY a JSON object like {\"move\":0,\"say\":\"\"}. No other text."},
      ...history,
      {role:"user",content:stateText+"\nStrongest legal moves:\n"+list+
        "\nYour JSON:"}],
      {maxTokens:170,temperature:0.35,timeoutMs:12000});
    const parsed=llmParseJson(text);
    let idx=parsed&&Number.isInteger(parsed.move)?parsed.move:-1;
    if(idx<0||idx>=short.length)idx=0;   // never guess: play the engine's best
    const chosen=short[idx];
    let say=llmCleanSay(parsed&&parsed.say);
    const important=chosen.remove!==null||chosen.blocks||chosen.score>=90000;
    if(!important&&body.allowSay!==true)say="";
    if(/^(نوبت توئه|your move|هوم|hmm)[!.…]*$/i.test(say))say="";
    if(history.some(h=>h.role==="assistant"&&h.content===say))say="";
    return jsonResp({ok:true,move:pick(chosen),say:say.slice(0,160),model});
  }catch(e){
    // Model unreachable / free allowance exhausted: the engine's best
    // move still plays, so the game never stalls or plays badly.
    return jsonResp({ok:true,move:pick(best),say:"",model:null,fallback:true});
  }
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==="/"||url.pathname==="/health"){
      return Response.json({ok:true,service:"morris-online"});
    }
    if(url.pathname==="/ws"){
      const room=(url.searchParams.get("room")||"").toUpperCase();
      if(!/^[A-Z0-9]{4,12}$/.test(room))return new Response("bad room",{status:400});
      const cfgStub=env.GAMES.get(env.GAMES.idFromName("__config__"));
      const check=await cfgStub.fetch(new Request(
        "https://config/internal/check-play?play="+
        encodeURIComponent(url.searchParams.get("play")||"")));
      const gate=await check.json().catch(()=>({ok:false}));
      if(!gate.ok)return new Response("membership required",{status:403});
      const id=env.GAMES.idFromName(room);
      return env.GAMES.get(id).fetch(request);
    }
    if(url.pathname==="/api/llm")return handleLlm(request,env);
    if(url.pathname.startsWith("/api/")||url.pathname==="/tg/webhook"){
      const cfgStub=env.GAMES.get(env.GAMES.idFromName("__config__"));
      return cfgStub.fetch(request);
    }
    return new Response("not found",{status:404});
  }
};

export { applyClick, freshGame, randomSeat, swapSeatData, normalizeChannelInput, gateEnabled,
  panelText, mainKeyboard, listKeyboard, settingsKeyboard, ADMIN_ID,
  memberKeyboard, memberText, checkMembership, menuText, menuKeyboard, GAME_URL,
  newRoomCode, roomLink, inviteText, inviteKeyboard, invitePanelText, inlineInviteResult,
  BOT_URL, SITE_URL, genericInviteText, inviteShareUrl, inviteMenuText, inviteMenuKeyboard,
  entryKeyboard,
  broadcastTargets, broadcastDraftFromMessage, broadcastPayload,
  broadcastConfirmKeyboard, llmLegalMoves, llmParseJson, llmRankMoves,
  llmCleanHistory, handleLlm };
