const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el};
export function bulkDeckPatch(values,now=()=>new Date().toISOString()){
 const patch={};
 if(values.visibility){if(!['public','private'].includes(values.visibility))throw Error('Choose a valid visibility.');patch.is_public=values.visibility==='public'}
 if(values.bracket){if(values.bracket==='clear')patch.bracket_level=null;else{const n=Number(values.bracket);if(!Number.isInteger(n)||n<1||n>5)throw Error('Choose a valid bracket.');patch.bracket_level=n}}
 if(values.changeTheme){const theme=String(values.theme||'').trim();if(theme.length>120)throw Error('Theme must be 120 characters or fewer.');patch.theme=theme||null}
 if(values.status){if(!['active','archived'].includes(values.status))throw Error('Choose a valid deck status.');patch.archived_at=values.status==='archived'?now():null}
 if(!Object.keys(patch).length)throw Error('Choose at least one setting to change.');return patch;
}
export async function saveBulkDecks(client,owner,ids,patch){
 const unique=[...new Set(ids)];if(!owner||!unique.length)throw Error('Select at least one deck.');
 const {data:{user},error:authError}=await client.auth.getUser();if(authError||user?.id!==owner)throw Error('Your account changed. Reload before editing decks.');
 const {data,error}=await client.from('decks').update(patch).eq('owner_id',owner).in('id',unique).select('id');if(error)throw error;
 return {updated:data?.length||0,requested:unique.length};
}
let current=null,openDialog=null,trigger=null;
export function setBulkDeckEditor(options){
 if(current?.user?.id!==options.user?.id)openDialog?.close();current=options;
 const host=document.querySelector('.home-deck-heading');if(!host)return;
 if(!trigger){trigger=node('button','Bulk edit');trigger.id='bulkEditDecks';trigger.type='button';trigger.onclick=()=>openBulkDeckEditor(current);const actions=node('div');actions.className='bulk-deck-heading-actions';const create=host.querySelector('#newDeckButton');if(create)actions.append(create);actions.append(trigger);host.append(actions)}
 trigger.hidden=!options.user||!options.decks.length;
}
export function openBulkDeckEditor({client,user,decks,onSaved}){
 if(!user||openDialog)return;
 const dialog=node('dialog');openDialog=dialog;dialog.className='bulk-deck-dialog';dialog.setAttribute('aria-labelledby','bulkDeckTitle');
 const form=node('form'),title=node('h2','Bulk edit decks');title.id='bulkDeckTitle';form.append(title,node('p','Select decks, then choose the settings to apply. Other fields and recorded games stay unchanged.'));
 const picker=node('fieldset');picker.append(node('legend','1. Select decks'));const search=node('input');search.type='search';search.placeholder='Search decks or commanders';search.setAttribute('aria-label','Search decks to edit');picker.append(search);
 const selection=node('div');selection.className='bulk-deck-selection-actions';const all=node('button','Select visible'),none=node('button','Clear selection');all.type=none.type='button';selection.append(all,none);picker.append(selection);
 const list=node('div');list.className='bulk-deck-list';const rows=decks.map(deck=>{const row=node('label'),check=node('input'),text=node('span');check.type='checkbox';check.value=deck.id;check.setAttribute('aria-label','Select '+deck.name);text.append(node('strong',deck.name),node('small',deck.commander+(deck.archived_at?' · Archived':'')));row.append(check,text);list.append(row);return{row,check,deck}});picker.append(list);
 const count=node('p');count.className='bulk-deck-count';count.setAttribute('aria-live','polite');const update=()=>count.textContent=rows.filter(r=>r.check.checked).length+' decks selected';update();picker.append(count);list.onchange=update;
 search.oninput=()=>{const term=search.value.trim().toLowerCase();for(const r of rows)r.row.hidden=!(r.deck.name+' '+r.deck.commander).toLowerCase().includes(term)};
 all.onclick=()=>{for(const r of rows)if(!r.row.hidden)r.check.checked=true;update()};none.onclick=()=>{for(const r of rows)r.check.checked=false;update()};
 const settings=node('fieldset');settings.append(node('legend','2. Choose changes'));const select=(name,label,choices)=>{const wrap=node('label',label),input=node('select');input.name=name;input.setAttribute('aria-label',label);for(const[value,text]of choices){const option=node('option',text);option.value=value;input.append(option)}wrap.append(input);settings.append(wrap);return input};
 const visibility=select('visibility','Visibility',[['','Keep unchanged'],['public','Public'],['private','Private']]);
 settings.append(node('small','Public shares details, enabled record stats and card lists with signed-in players. Private limits deck pages to you. Profile stats use separate sharing settings.'));
 const bracket=select('bracket','Bracket',[['','Keep unchanged'],['clear','Clear bracket'],...Array.from({length:5},(_,i)=>[String(i+1),'Bracket '+(i+1)])]);
 const themeLabel=node('label'),changeTheme=node('input');changeTheme.type='checkbox';themeLabel.append(changeTheme,node('span','Change theme'));const theme=node('input');theme.type='text';theme.maxLength=120;theme.disabled=true;theme.setAttribute('aria-label','New theme');theme.placeholder='Leave blank to clear theme';changeTheme.onchange=()=>theme.disabled=!changeTheme.checked;settings.append(themeLabel,theme);
 const state=select('status','Deck status',[['','Keep unchanged'],['active','Active'],['archived','Archived']]);settings.append(node('small','Archiving removes decks from active lists and keeps their games and stats. Stat display preferences already apply to all your decks.'));
 const status=node('p');status.setAttribute('role','status');const actions=node('div');actions.className='bulk-deck-actions';const cancel=node('button','Cancel'),save=node('button','Apply changes');cancel.type='button';save.type='submit';actions.append(cancel,save);form.append(picker,settings,status,actions);dialog.append(form);document.body.append(dialog);
 let busy=false;cancel.onclick=()=>dialog.close();dialog.oncancel=event=>{if(busy)event.preventDefault()};dialog.onclose=()=>{openDialog=null;dialog.remove();trigger?.focus()};
 form.onsubmit=async event=>{event.preventDefault();if(busy)return;let patch,ids;try{patch=bulkDeckPatch({visibility:visibility.value,bracket:bracket.value,changeTheme:changeTheme.checked,theme:theme.value,status:state.value});ids=rows.filter(r=>r.check.checked).map(r=>r.deck.id);if(!ids.length)throw Error('Select at least one deck.')}catch(error){status.textContent=error.message;return}
 busy=true;for(const el of form.elements)el.disabled=true;status.textContent='Saving changes…';
 try{const result=await saveBulkDecks(client,user.id,ids,patch);if(result.updated!==result.requested){status.textContent=`Updated ${result.updated} of ${result.requested} decks. Some decks were unavailable. Reload to review your decks.`;save.hidden=true;cancel.textContent='Close';await onSaved();return}save.hidden=true;cancel.textContent='Close';status.textContent='Changes saved.';try{await onSaved();dialog.close()}catch{status.textContent='Changes saved. Reload the page to update your deck list.'}}catch(error){status.textContent='Could not save: '+error.message}finally{busy=false;for(const el of form.elements)el.disabled=false;theme.disabled=!changeTheme.checked}
 };dialog.showModal();
}
