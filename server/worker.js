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
  if(g.quietMoves>=100){g.winner=-1;return;}
  const other=3-g.turn;
  if(g.toPlace[other-1]===0&&(count(g,other)<3||!hasMoves(g,other))){g.winner=g.turn;return;}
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

export class GameRoom {
  constructor(state,env){this.state=state;this.env=env;}
  async load(){
    if(!this.data){
      this.data=await this.state.storage.get("data")||{game:freshGame(),tokens:{},names:{},chat:[]}; this.data.names=this.data.names||{}; this.data.chat=this.data.chat||[];
    }
    return this.data;
  }
  async save(){await this.state.storage.put("data",this.data);}
  publicState(exclude){
    const online={1:false,2:false};
    for(const ws of this.state.getWebSockets()){
      if(exclude&&ws===exclude)continue;
      const a=ws.deserializeAttachment();if(a&&a.player)online[a.player]=true;
    }
    return{game:this.data.game,online,joined:{1:!!this.data.tokens[1],2:!!this.data.tokens[2]},names:this.data.names,chat:this.data.chat};
  }
  broadcast(exclude){
    const msg=JSON.stringify({type:"state",...this.publicState(exclude)});
    for(const ws of this.state.getWebSockets()){if(exclude&&ws===exclude)continue;try{ws.send(msg);}catch(e){}}
  }
  async fetch(request){
    const url=new URL(request.url);
    if(url.pathname!=="/ws")return new Response("not found",{status:404});
    if(request.headers.get("Upgrade")!=="websocket")return new Response("websocket required",{status:426});
    const token=(url.searchParams.get("token")||"").slice(0,64); const rawName=(url.searchParams.get("name")||"").replace(/[\u0000-\u001f<>]/g,"").trim().slice(0,24);
    if(token.length<8)return new Response("bad token",{status:400});
    await this.load();
    let player=0;
    if(this.data.tokens[1]===token)player=1;
    else if(this.data.tokens[2]===token)player=2;
    else if(!this.data.tokens[1]){player=1;this.data.tokens[1]=token;}
    else if(!this.data.tokens[2]){player=2;this.data.tokens[2]=token;}
    else return new Response("room full",{status:403});
    if(rawName)this.data.names[player]=rawName;
    await this.save();
    const pair=new WebSocketPair();
    const client=pair[0],server=pair[1];
    this.state.acceptWebSocket(server);
    server.serializeAttachment({player});
    server.send(JSON.stringify({type:"welcome",you:player,...this.publicState()}));
    this.broadcast();
    return new Response(null,{status:101,webSocket:client});
  }
  async webSocketMessage(ws,raw){
    await this.load();
    const a=ws.deserializeAttachment();if(!a||!a.player)return;
    let msg;try{msg=JSON.parse(raw);}catch(e){return;}
    if(msg.type==="ping"){try{ws.send(JSON.stringify({type:"pong"}));}catch(e){}return;}
    if(msg.type==="click"){
      if(!this.data.tokens[1]||!this.data.tokens[2])return; // wait for opponent
      if(applyClick(this.data.game,a.player,msg.i)){await this.save();this.broadcast();}
      return;
    }
    if(msg.type==="name"){
      const n=String(msg.name||"").replace(/[\u0000-\u001f<>]/g,"").trim().slice(0,24);
      if(n){this.data.names[a.player]=n;await this.save();this.broadcast();}
      return;
    }
    if(msg.type==="typing"){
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
      await this.save();
      const out=JSON.stringify({type:"chat",entry});
      for(const s2 of this.state.getWebSockets()){try{s2.send(out);}catch(e){}}
      return;
    }
    if(msg.type==="leave"){
      delete this.data.tokens[a.player];delete this.data.names[a.player];
      this.data.game=freshGame();this.data.chat=[];
      await this.save();this.broadcast();
      try{ws.close(1000,"left");}catch(e){}
      return;
    }
    if(msg.type==="reset"){
      this.data.game=freshGame();await this.save();this.broadcast();
    }
  }
  async webSocketClose(ws){await this.load();this.broadcast(ws);}
  async webSocketError(ws){await this.load();this.broadcast(ws);}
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
      const id=env.GAMES.idFromName(room);
      return env.GAMES.get(id).fetch(request);
    }
    return new Response("not found",{status:404});
  }
};

export { applyClick, freshGame };
