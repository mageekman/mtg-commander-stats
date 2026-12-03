const node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
export function mountPlaygroupGames(host,client,group,{viewerId=null,loadArtwork=name=>window.commandLedgerCommanderArtwork?.(name)}={}){
 let page=1,request=0;host.className='pg-management pg-games';const heading=node('div');heading.className='pg-heading';heading.append(node('h3','Group games'));const refresh=node('button','Refresh');refresh.type='button';heading.append(refresh);const status=node('p');status.setAttribute('role','status');status.className='pg-muted';const list=node('div'),controls=node('div');controls.className='pg-actions';host.append(heading,status,list,controls);
 async function load(){const current=++request;status.textContent='Loading group games…';refresh.disabled=true;try{const{data,error}=await client.rpc('get_playgroup_games',{target_group:group,page_number:page});if(error)throw error;if(current!==request||!host.isConnected)return;list.replaceChildren();controls.replaceChildren();if(!data.games.length)list.append(node('p','No games have been shared with this playgroup yet.'));
  for(const game of data.games){
   const snapshot=game.snapshot,players=snapshot.players||[],seat=viewerId?players.findIndex(p=>p.participant_id===viewerId):-1,winner=Number.isInteger(snapshot.winner_player)?players[snapshot.winner_player]:null;
   const commander=(seat>=0?players[seat]:winner||players[0])?.commander,card=node('article');card.className='pg-group-game pg-ledger-game';
   const art=node('div');art.className='pg-game-art';art.setAttribute('aria-hidden','true');const copy=node('div');copy.className='pg-game-copy';const date=node('time',game.played_at);date.dateTime=game.played_at;
   const title=node('strong',seat===0?snapshot.deck_name||commander||'Group game':commander||snapshot.deck_name||'Group game');const names=node('p',players.map(p=>p.name||p.commander||'Player').join(' · '));const result=node('div');result.className='pg-game-result';
   const outcome=seat>=0&&winner?(seat===snapshot.winner_player?'WIN':'LOSS'):'GROUP GAME';result.textContent=outcome;if(outcome==='WIN'||outcome==='LOSS')result.classList.add(outcome.toLowerCase());
   copy.append(date,title,names,node('small','Winner: '+(winner?.name||winner?.commander||'Unknown')));card.append(art,copy,result);list.append(card);
   if(commander)Promise.resolve().then(()=>loadArtwork(commander)).then(url=>{if(!url||!art.isConnected)return;const image=node('img');image.src=url;image.alt='';image.loading='lazy';image.decoding='async';image.onerror=()=>image.remove();art.append(image)}).catch(()=>{});
  }
  const pages=Math.max(1,Math.ceil(data.total/5));if(pages>1){const prev=node('button','Previous'),next=node('button','Next');prev.type=next.type='button';prev.disabled=page===1;next.disabled=page>=pages;prev.onclick=()=>{page--;load()};next.onclick=()=>{page++;load()};controls.append(prev,node('span',page+' / '+pages),next)}status.textContent=data.total+' shared game'+(data.total===1?'':'s');
 }catch{if(current===request&&host.isConnected)status.textContent='Group games could not load. Use Refresh to try again.'}finally{if(current===request)refresh.disabled=false}}
 refresh.onclick=()=>{page=1;load()};document.addEventListener('command-ledger-game-recorded',()=>{if(host.isConnected){page=1;load()}});load();
}
