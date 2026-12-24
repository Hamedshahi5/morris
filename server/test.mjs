import { applyClick, freshGame } from "./worker.js";
let g=freshGame();
// P1 builds mill 0,1,2 ; P2 plays 21,22,9
const seq=[[1,0],[2,21],[1,1],[2,22],[1,2]];
for(const [p,i] of seq){ if(!applyClick(g,p,i)) throw new Error("rejected "+p+" "+i); }
console.log("mustRemove",g.mustRemove,"turn",g.turn);
if(!g.mustRemove) throw new Error("mill not detected");
if(applyClick(g,2,9)) throw new Error("wrong player accepted");
if(!applyClick(g,1,21)) throw new Error("removal rejected");
console.log("after removal board21",g.board[21],"turn",g.turn);
if(g.board[21]!==0||g.turn!==2) throw new Error("bad removal state");
// occupied / out of range
if(applyClick(g,2,0)) throw new Error("occupied accepted");
if(applyClick(g,2,99)) throw new Error("range accepted");
console.log("ALL MORRIS ONLINE LOGIC TESTS PASSED");

// ---- Broadcast panel helpers ----
import { mainKeyboard, broadcastTargets, broadcastDraftFromMessage,
  broadcastPayload, broadcastConfirmKeyboard, ADMIN_ID } from "./worker.js";
const flat=mainKeyboard().inline_keyboard.flat();
if(!flat.some(b=>b.callback_data==="adm:bcast")) throw new Error("broadcast button missing");
const cfg={stats:{users:{111:1,222:2,[ADMIN_ID]:3},starts:0,onlineRooms:0,playLinks:0,since:0}};
const targets=broadcastTargets(cfg);
if(JSON.stringify(targets)!==JSON.stringify([111,222,ADMIN_ID]))
  throw new Error("targets wrong: "+targets);
let d=broadcastDraftFromMessage({text:"  سلام  "});
if(!d.draft||d.draft.kind!=="text"||d.draft.text!=="سلام") throw new Error("text draft wrong");
d=broadcastDraftFromMessage({photo:[{file_id:"small"},{file_id:"big"}],caption:"یلدا"});
if(!d.draft||d.draft.photo!=="big"||d.draft.caption!=="یلدا") throw new Error("photo draft wrong");
if(!broadcastDraftFromMessage({video:{file_id:"v"}}).error) throw new Error("video not rejected");
if(!broadcastDraftFromMessage({photo:[{file_id:"x"}],caption:"a".repeat(1025)}).error)
  throw new Error("long caption not rejected");
if(!broadcastDraftFromMessage({text:"a".repeat(4097)}).error) throw new Error("long text not rejected");
let pl=broadcastPayload({kind:"photo",photo:"big",caption:""},999);
if(pl.method!=="sendPhoto"||pl.params.chat_id!==999||"caption" in pl.params)
  throw new Error("photo payload wrong");
pl=broadcastPayload({kind:"text",text:"سلام"},999);
if(pl.method!=="sendMessage"||pl.params.text!=="سلام") throw new Error("text payload wrong");
const ck=broadcastConfirmKeyboard(cfg).inline_keyboard.flat();
if(!ck.some(b=>b.callback_data==="adm:bcast:send"&&b.text.includes("3")))
  throw new Error("confirm button/count wrong");
console.log("ALL BROADCAST PANEL TESTS PASSED");

// ---- Fair colours: random first seat + rematch seat swap ----
import { randomSeat, swapSeatData } from "./worker.js";
{
  const seen=new Set();
  for(let i=0;i<200;i++){const r=randomSeat();if(r!==1&&r!==2)throw new Error("bad seat "+r);seen.add(r);}
  if(seen.size!==2)throw new Error("randomSeat never varied");
  const data={tokens:{1:"tokA",2:"tokB"},names:{1:"حامد",2:"رها"},
    seatSid:{1:"sidA",2:"sidB"},
    chat:[{from:1,text:"سلام"},{from:2,text:"علیک"}],
    resetReq:{by:1,at:1}};
  swapSeatData(data);
  if(data.tokens[1]!=="tokB"||data.tokens[2]!=="tokA")throw new Error("tokens not swapped");
  if(data.names[1]!=="رها"||data.names[2]!=="حامد")throw new Error("names not swapped");
  if(data.seatSid[1]!=="sidB"||data.seatSid[2]!=="sidA")throw new Error("seatSid not swapped");
  if(data.chat[0].from!==2||data.chat[1].from!==1)throw new Error("chat from not flipped");
  if(data.resetReq.by!==2)throw new Error("resetReq not flipped");
  swapSeatData(data); // swapping twice restores the original colours
  if(data.tokens[1]!=="tokA"||data.names[1]!=="حامد"||data.chat[0].from!==1)
    throw new Error("double swap did not restore");
  const solo={tokens:{2:"tokB"},names:{2:"رها"},seatSid:{2:"sidB"},chat:[],resetReq:null};
  swapSeatData(solo);
  if(solo.tokens[1]!=="tokB"||solo.tokens[2]!==undefined)throw new Error("solo swap wrong");
}
console.log("ALL FAIR-COLOUR TESTS PASSED");

// ---- 2026-12-22 scan fixes ----
{
  // seatSeen follows the player across a colour swap (offline-reset logic)
  const data={tokens:{1:"a",2:"b"},names:{},seatSid:{},seatSeen:{1:111,2:222},chat:[],resetReq:null};
  swapSeatData(data);
  if(data.seatSeen[1]!==222||data.seatSeen[2]!==111)throw new Error("seatSeen not swapped");
}
console.log("ALL SCAN-FIX TESTS PASSED");

// ---- Invite improvements: menu button, invite panel, share texts ----
import { menuKeyboard, menuText, inviteKeyboard, invitePanelText, inviteText,
  inlineInviteResult, genericInviteText, inviteShareUrl, inviteMenuText,
  inviteMenuKeyboard, entryKeyboard, memberKeyboard, BOT_URL, SITE_URL }
  from "./worker.js";
{
  const menu=menuKeyboard(false).inline_keyboard.flat();
  if(!menu.some(b=>b.callback_data==="invite:menu"))throw new Error("menu invite button missing");
  if(!menu.some(b=>b.url===SITE_URL))throw new Error("menu site button missing");
  if(!menuText().includes("دعوت دوست"))throw new Error("menu text invite line missing");
  // Room invite: working share/url button first, inline button second.
  const rows=inviteKeyboard("ABCD2345",null).inline_keyboard;
  if(!rows[0][0].url||!rows[0][0].url.startsWith("https://t.me/share/url?"))
    throw new Error("room invite first button is not share/url");
  if(!decodeURIComponent(rows[0][0].url).includes("room=ABCD2345"))
    throw new Error("room invite share url missing room link");
  if(!rows[1][0].switch_inline_query_chosen_chat||
     rows[1][0].switch_inline_query_chosen_chat.query!=="invite ABCD2345")
    throw new Error("room invite inline button wrong");
  if(!invitePanelText("ABCD2345").includes("room=ABCD2345"))
    throw new Error("invite panel missing copyable room link");
  if(!inviteText("ABCD2345").includes("@MorrisGameBot"))
    throw new Error("room invite text missing bot username");
  const inl=inlineInviteResult("ABCD2345");
  if(!inl.input_message_content.message_text.includes("room=ABCD2345"))
    throw new Error("inline invite message missing room link");
  // Generic invite panel + share text.
  if(!genericInviteText().includes(SITE_URL))throw new Error("generic invite missing site");
  const share=inviteShareUrl();
  if(!share.startsWith("https://t.me/share/url?")||
     !decodeURIComponent(share).includes(BOT_URL))
    throw new Error("generic share url wrong");
  const panel=inviteMenuKeyboard().inline_keyboard.flat();
  if(!panel.some(b=>b.url===share))throw new Error("invite panel share button missing");
  if(!panel.some(b=>b.callback_data==="play:online"))throw new Error("invite panel challenge button missing");
  if(!panel.some(b=>b.callback_data==="menu:home"))throw new Error("invite panel back button missing");
  if(!inviteMenuText().includes("دعوت دوست"))throw new Error("invite panel text wrong");
  // Entry message and gate message both carry a one-tap invite.
  const entry=entryKeyboard("https://example.test/play").inline_keyboard.flat();
  if(!entry.some(b=>b.url==="https://example.test/play"))throw new Error("entry button missing");
  if(!entry.some(b=>b.url===share))throw new Error("entry invite button missing");
  const cfg2={channels:[{chatId:-1001,title:"کانال",username:"chan",link:"https://t.me/chan"}]};
  const gate=memberKeyboard(cfg2,"",false,[{chatId:-1001}]).inline_keyboard.flat();
  if(!gate.some(b=>b.callback_data==="chk"))throw new Error("gate check button missing");
  if(!gate.some(b=>b.url===share))throw new Error("gate invite button missing");
  const verified=memberKeyboard(cfg2,"",false,[]).inline_keyboard.flat();
  if(!verified.some(b=>b.callback_data==="invite:menu"))throw new Error("verified menu invite missing");
}
console.log("ALL INVITE TESTS PASSED");

// ---- Real-AI opponent: legal moves, JSON parsing, menu button ----
import { llmLegalMoves, llmParseJson, menuKeyboard as mk2, menuText as mt2 }
  from "./worker.js";
{
  // Empty board, Black to place: 24 placements, no removals.
  let ms=llmLegalMoves(Array(24).fill(0),[9,9]);
  if(ms.length!==24||ms.some(m=>m.from!==null||m.remove!==null))
    throw new Error("llm placement moves wrong");
  // Black can complete mill 0-1-2 by placing on 2 -> removal choices.
  const b=Array(24).fill(0); b[0]=2;b[1]=2;b[21]=1;b[22]=1;b[9]=1;
  ms=llmLegalMoves(b,[6,7]);
  const cap=ms.filter(m=>m.to===2);
  if(!cap.length||cap.some(m=>m.remove===null))
    throw new Error("llm mill removal not expanded");
  if(cap.some(m=>![21,22,9].includes(m.remove)))
    throw new Error("llm removal target wrong");
  // Movement phase: only adjacent destinations.
  const b2=Array(24).fill(0);
  [0,5,13,20].forEach(i=>b2[i]=2); [2,8,15,18].forEach(i=>b2[i]=1);
  ms=llmLegalMoves(b2,[0,0]);
  if(ms.some(m=>m.from===null))throw new Error("llm move phase has placement");
  if(!ms.length)throw new Error("llm move phase empty");
  // JSON parsing tolerates prose around the object.
  const pj=llmParseJson('حتماً! {"move":3,"say":"اینو بگیر"}');
  if(!pj||pj.move!==3)throw new Error("llm json parse failed");
  if(llmParseJson("no json here")!==null)throw new Error("llm json false positive");
  // Menu keeps the old AI button and adds the real-AI one.
  const menu=mk2(false).inline_keyboard.flat();
  if(!menu.some(x=>x.url&&x.url.includes("mode=ai")))throw new Error("old AI button gone");
  if(!menu.some(x=>x.url&&x.url.includes("mode=llm")))throw new Error("real-AI button missing");
  if(!mt2().includes("هوش مصنوعی واقعی"))throw new Error("menu text missing real AI");
}
console.log("ALL REAL-AI TESTS PASSED");

// ---- Real-AI fixes: strong shortlist, clean chat, silence, fallback ----
import { llmRankMoves, llmCleanHistory, handleLlm } from "./worker.js";
{
  // Capture available: every shortlisted move must take a piece.
  const b=Array(24).fill(0); b[0]=2;b[1]=2;b[21]=1;b[22]=1;b[9]=1;
  const short=llmRankMoves(b,[6,7]);
  if(!short.length||short.some(m=>m.remove===null))
    throw new Error("shortlist must only contain captures here");
  // Human threatens mill 21-22-23: blocking on 23 must be shortlisted.
  const b2=Array(24).fill(0); b2[21]=1;b2[22]=1;b2[0]=2;b2[5]=2;
  const short2=llmRankMoves(b2,[7,7]);
  if(!short2.some(m=>m.to===23&&m.blocks))
    throw new Error("blocking move missing from shortlist");
  // History: duplicate current message dropped, roles alternate.
  const h=llmCleanHistory([
    {from:2,text:"سلام"},{from:1,text:"خوبی؟"},{from:1,text:"اسمت چیه؟"},
    {from:2,text:"مشکی‌ام"},{from:1,text:"جواب بده"}], "جواب بده");
  if(h.length!==2||h[0].role!=="user"||h[1].role!=="assistant")
    throw new Error("history cleaning wrong: "+JSON.stringify(h));
  if(h.some(x=>x.content==="جواب بده"))throw new Error("duplicate current msg kept");

  const req=body=>new Request("https://x/api/llm",{method:"POST",
    headers:{"Content-Type":"application/json","CF-Connecting-IP":"1.2.3.4"},
    body:JSON.stringify(body)});
  // Chat answers with the primary model and does not duplicate the msg.
  let seen=null;
  const envChat={AI:{run:async(model,input)=>{seen={model,input};
    return{response:"سلام حامد! آره، اینجام و جواب می‌دم 😄"};}}};
  let r=await handleLlm(req({kind:"chat",lang:"fa",message:"سلام، جواب می‌دی؟",
    board:Array(24).fill(0),toPlace:[9,9],
    history:[{from:1,text:"سلام، جواب می‌دی؟"}]}),envChat);
  let d=await r.json();
  if(!d.ok||!d.say.includes("جواب می‌دم"))throw new Error("chat reply failed");
  if(seen.model!=="@cf/openai/gpt-oss-120b")throw new Error("primary model not gpt-oss-120b");
  const userMsgs=seen.input.messages.filter(m=>m.role==="user");
  if(userMsgs.length!==1)throw new Error("current chat message duplicated");
  // Ordinary move: model chatter is suppressed.
  const envMove={AI:{run:async()=>({response:JSON.stringify(
    {move:0,say:"الکی حرف می‌زنم برای هر حرکت!"})})}};
  r=await handleLlm(req({kind:"move",lang:"fa",
    board:[1,...Array(23).fill(0)],toPlace:[8,9],history:[],allowSay:false}),envMove);
  d=await r.json();
  if(!d.ok||d.say!=="")throw new Error("ordinary-move chatter not suppressed");
  // Capture move: a short remark is allowed, and a piece is taken.
  r=await handleLlm(req({kind:"move",lang:"fa",board:b,toPlace:[6,7],
    history:[],allowSay:false}),{AI:{run:async()=>({response:
    JSON.stringify({move:0,say:"این مهره‌ت رفت! 😏"})})}});
  d=await r.json();
  if(!d.ok||d.move.remove===null||!d.say)throw new Error("capture remark/move wrong");
  // Model down: engine best move still plays, silently.
  r=await handleLlm(req({kind:"move",lang:"fa",board:b,toPlace:[6,7],
    history:[]}),{AI:{run:async()=>{throw new Error("quota");}}});
  d=await r.json();
  if(!d.ok||!d.fallback||d.move.remove===null||d.say!=="")
    throw new Error("engine fallback move wrong");
  // Invalid model index: engine best, never a guessed number.
  r=await handleLlm(req({kind:"move",lang:"fa",board:b,toPlace:[6,7],
    history:[]}),{AI:{run:async()=>({response:"move 99 please"})}});
  d=await r.json();
  if(!d.ok||d.move.remove===null)throw new Error("invalid index not handled");
}
console.log("ALL REAL-AI FIX TESTS PASSED");
