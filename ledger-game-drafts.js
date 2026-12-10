export const gameOutcome=game=>game.is_draft?'In progress':game.won?'Win':'Loss';
export const seatIndex=value=>value===''||value===null||value===undefined?null:Number(value);
export const needsGameDraft=game=>!game.deck_id||!Number.isInteger(game.winner_player);
export async function readGameDrafts(client){const{data,error}=await client.rpc('manage_ledger_game_draft',{action:'list'});if(error)throw error;return(Array.isArray(data)?data:[]).map(g=>({...g,is_draft:true,won:null}))}
export async function saveGameEntry(client,owner,game,{gameId=null,draftId=null}={}){
 if(needsGameDraft(game)){return client.rpc('manage_ledger_game_draft',{action:'save',target_draft:draftId,source_game:gameId,game})}
 if(draftId)return client.rpc('manage_ledger_game_draft',{action:'finish',target_draft:draftId,game});
 return gameId?client.from('personal_games').update(game).eq('id',gameId).eq('owner_id',owner):client.from('personal_games').insert({...game,owner_id:owner});
}
