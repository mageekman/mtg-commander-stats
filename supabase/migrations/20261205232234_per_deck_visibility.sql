-- NULL preserves pre-existing shared-game permissions. No old deck becomes public.
alter table public.decks add column is_public boolean;
comment on column public.decks.is_public is 'Explicit deck-page/card-list visibility to signed-in players. NULL preserves legacy limited friend access; false restricts to the owner.';
create function private.default_deck_visibility() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.is_public is null then
  select coalesce(p.public_full_stats or p.share_deck_stats,false) into new.is_public from public.profiles p where p.id=new.owner_id;
  new.is_public:=coalesce(new.is_public,false);
 end if;
 return new;
end $$;
revoke all on function private.default_deck_visibility() from public,anon,authenticated;
create trigger default_deck_visibility before insert on public.decks for each row execute function private.default_deck_visibility();
create function private.public_deck(target_deck uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in to view public decks.' using errcode='42501';end if;
 select jsonb_build_object('id',d.id,'name',d.name,'commander',d.commander,'is_public',true,
  'decklist',d.decklist,'decklist_url',d.decklist_url,'bracket_level',d.bracket_level,'theme',d.theme,'archived_at',d.archived_at,
  'owner_handle',p.handle,'owner_name',p.display_name,
  'record',case when coalesce(p.deck_settings->'record','true'::jsonb)='true'::jsonb then
   (select jsonb_build_object('games',count(*),'wins',count(*) filter(where g.won)) from public.personal_games g where g.deck_id=d.id and g.owner_id=d.owner_id) end)
 into result from public.decks d join public.profiles p on p.id=d.owner_id where d.id=target_deck and d.is_public=true;
 -- Deliberately omit personal notes, opponent records, and game notes.
 return result;
end $$;
revoke all on function private.public_deck(uuid) from public,anon;
grant execute on function private.public_deck(uuid) to authenticated;
create function public.get_public_deck(target_deck uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.public_deck(target_deck)$$;
revoke all on function public.get_public_deck(uuid) from public,anon;
grant execute on function public.get_public_deck(uuid) to authenticated;
-- Explicit Private also closes older limited-access routes. NULL retains their
-- existing friendship, profile-sharing and recorded-game checks unchanged.
do $patch$
declare signature text;fn regprocedure;definition text;
begin
 foreach signature in array array['public.get_friend_game_decks(uuid)','private.connected_friend_deck(uuid,uuid)','private.game_history_links(uuid[])','private.normalize_recorded_game_players(uuid,jsonb,uuid,jsonb)'] loop
  fn:=to_regprocedure(signature);if fn is null then continue;end if;
  definition:=pg_get_functiondef(fn);
  if position('d.archived_at is null' in definition)=0 then raise exception 'Review deck-access function % before adding visibility support.',signature;end if;
  definition:=replace(definition,'d.archived_at is null','d.archived_at is null and d.is_public is distinct from false');
  if signature='private.connected_friend_deck(uuid,uuid)' then definition:=replace(definition,'''commander'',d.commander,''owner_handle''','''commander'',d.commander,''is_public'',d.is_public,''owner_handle''');end if;
  execute definition;
 end loop;
end $patch$;
notify pgrst,'reload schema';
