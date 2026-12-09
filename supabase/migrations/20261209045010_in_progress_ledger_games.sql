-- Unfinished games are owner-only and separate from completed-game aggregates,
-- invitations, exports, and shared playgroup snapshots.
create table private.ledger_game_drafts (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id) on delete cascade,
 deck_id uuid references public.decks(id) on delete set null,
 data jsonb not null,
 original_record jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index ledger_game_drafts_owner on private.ledger_game_drafts(owner_id,updated_at desc);
alter table private.ledger_game_drafts enable row level security;
revoke all on private.ledger_game_drafts from public,anon,authenticated;
create policy draft_owner on private.ledger_game_drafts for all to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
create function private.manage_ledger_game_draft(action text,target_draft uuid,game jsonb,source_game uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();saved private.ledger_game_drafts;original public.personal_games;draft_id uuid;deck uuid;played date;players jsonb;first_seat int;winner int;clean jsonb;result jsonb;
begin
 if actor is null then raise exception 'Sign in to save games.' using errcode='42501';end if;
 if action='list' then
  select coalesce(jsonb_agg(d.data||jsonb_build_object('id',d.id,'deck_id',d.deck_id,'is_draft',true,'won',null) order by d.updated_at desc),'[]'::jsonb) into result from private.ledger_game_drafts d where d.owner_id=actor;
  return result;
 end if;
 if action not in ('save','delete','finish') then raise exception 'Invalid draft action.';end if;
 if target_draft is not null then
  select * into saved from private.ledger_game_drafts where id=target_draft and owner_id=actor for update;
  if saved.id is null then raise exception 'Saved game not found. Reload your Ledger.' using errcode='42501';end if;
 end if;
 if action='delete' then
  if saved.id is null then raise exception 'Choose a saved game.';end if;
  delete from private.ledger_game_drafts where id=saved.id and owner_id=actor;return jsonb_build_object('id',saved.id);
 end if;
 if jsonb_typeof(game) is distinct from 'object' or octet_length(game::text)>100000 then raise exception 'Game details are too large or invalid.';end if;
 played:=(game->>'played_at')::date;if played is null then raise exception 'Choose a game date.';end if;
 deck:=nullif(game->>'deck_id','')::uuid;
 if deck is not null and not exists(select 1 from public.decks where id=deck and owner_id=actor) then raise exception 'Choose one of your decks.' using errcode='42501';end if;
 players:=game->'players';
 if jsonb_typeof(players) is distinct from 'array' then raise exception 'Enter your game participants.';end if;
 if jsonb_array_length(players)<2 or jsonb_array_length(players)>6 or exists(select 1 from jsonb_array_elements(players) p where jsonb_typeof(p) is distinct from 'object' or length(coalesce(p->>'name',''))>80 or length(coalesce(p->>'commander',''))>500) then raise exception 'Games support two to six player slots.';end if;
 first_seat:=nullif(game->>'first_player','')::int;winner:=nullif(game->>'winner_player','')::int;
 if first_seat is not null and (first_seat<0 or first_seat>=jsonb_array_length(players)) or winner is not null and (winner<0 or winner>=jsonb_array_length(players)) then raise exception 'Choose a player in this game.';end if;
 clean:=jsonb_build_object('deck_id',deck,'played_at',played,'players',players,'first_player',first_seat,'winner_player',winner,'notes',coalesce(game->>'notes',''),'playgroup_id',nullif(game->>'playgroup_id','')::uuid);
 if length(clean->>'notes')>20000 then raise exception 'Notes are too long.';end if;
 if action='finish' then
  if saved.id is null or deck is null or winner is null then raise exception 'Choose your deck and a winner to finish this game.';end if;
  -- Existing triggers validate friend links, create invitations once, and share
  -- independent group snapshots only now. Reuse identity on retries/conversion.
  insert into public.personal_games(id,owner_id,deck_id,played_at,won,players,opponents,first_player,winner_player,notes,playgroup_id,imported_game_invitation_id,shared_game_id,created_at)
  values(saved.id,actor,deck,played,winner=0,case when saved.original_record->>'imported_game_invitation_id' is not null then saved.original_record->'players' else players end,array(select coalesce(p->>'commander','') from jsonb_array_elements(players) with ordinality p(p,n) where n>1),first_seat,winner,clean->>'notes',case when saved.original_record->>'imported_game_invitation_id' is not null then null else nullif(clean->>'playgroup_id','')::uuid end,nullif(saved.original_record->>'imported_game_invitation_id','')::uuid,nullif(saved.original_record->>'shared_game_id','')::uuid,coalesce((saved.original_record->>'created_at')::timestamptz,saved.created_at));
  -- Reopened imported games keep UPDATE semantics: old tagged players do
  -- not receive requests again, while newly added friends still can.
  if saved.original_record->>'imported_game_invitation_id' is not null then
   update public.personal_games set players=clean->'players',playgroup_id=nullif(clean->>'playgroup_id','')::uuid where id=saved.id and owner_id=actor;
  end if;
  delete from private.ledger_game_drafts where id=saved.id and owner_id=actor;
  return jsonb_build_object('id',saved.id,'is_draft',false);
 end if;
 if source_game is not null then
  if saved.id is not null then raise exception 'Cannot replace a second game.';end if;
  select * into original from public.personal_games where id=source_game and owner_id=actor for update;
  if original.id is null then raise exception 'Game not found.' using errcode='42501';end if;
  draft_id:=original.id;
 else draft_id:=coalesce(saved.id,gen_random_uuid());end if;
 insert into private.ledger_game_drafts(id,owner_id,deck_id,data,original_record,created_at)
 values(draft_id,actor,deck,clean,case when original.id is not null then to_jsonb(original) end,coalesce(original.created_at,now()))
 on conflict(id) do update set deck_id=excluded.deck_id,data=excluded.data,updated_at=now() where ledger_game_drafts.owner_id=actor;
 if not found then raise exception 'Saved game not available.' using errcode='42501';end if;
 if source_game is not null then delete from public.personal_games where id=source_game and owner_id=actor;end if;
 return clean||jsonb_build_object('id',draft_id,'is_draft',true,'won',null);
end $$;
revoke all on function private.manage_ledger_game_draft(text,uuid,jsonb,uuid) from public,anon;
grant execute on function private.manage_ledger_game_draft(text,uuid,jsonb,uuid) to authenticated;
create function public.manage_ledger_game_draft(action text,target_draft uuid default null,game jsonb default '{}'::jsonb,source_game uuid default null) returns jsonb
language sql security invoker set search_path='' as $$select private.manage_ledger_game_draft(action,target_draft,game,source_game)$$;
revoke all on function public.manage_ledger_game_draft(text,uuid,jsonb,uuid) from public,anon;
grant execute on function public.manage_ledger_game_draft(text,uuid,jsonb,uuid) to authenticated;
-- When an already completed game returns to in-progress and is finished again,
-- preserve server-recorded participant links without trusting arbitrary draft IDs.
do $patch$
declare fn regprocedure;definition text;
begin
 fn:=to_regprocedure('public.normalize_saved_game_friend_links()');
 if fn is not null then
  definition:=pg_get_functiondef(fn);
  if position('case when tg_op=''UPDATE'' then old.players else null end' in definition)=0 then raise exception 'Review game participant normalization before enabling drafts.';end if;
  definition:=replace(definition,'case when tg_op=''UPDATE'' then old.players else null end','case when tg_op=''UPDATE'' then old.players else (select d.original_record->''players'' from private.ledger_game_drafts d where d.id=new.id and d.owner_id=new.owner_id) end');
  execute definition;
 end if;
end $patch$;
notify pgrst,'reload schema';
