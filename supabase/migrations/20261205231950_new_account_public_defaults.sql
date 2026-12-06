-- New profiles start with every current public-profile sharing option checked.
-- ALTER DEFAULT never changes existing profiles, their preferences, or announcements.
alter table public.profiles
 alter column public_full_stats set default true,
 alter column public_games set default true,
 alter column public_wins set default true,
 alter column public_winrate set default true,
 alter column share_record set default true,
 alter column share_win_chart set default true,
 alter column share_win_trend set default true,
 alter column share_best_deck set default true,
 alter column share_most_played_deck set default true,
 alter column share_most_played_color set default true,
 alter column share_best_color_combo set default true,
 alter column share_color_usage set default true,
 alter column share_lost_to_color set default true,
 alter column share_lost_to_player set default true,
 alter column share_lost_to_commander set default true,
 alter column share_first_player set default true,
 alter column share_deck_rotation set default true,
 alter column share_games_together set default true,
 alter column share_friend_results set default true,
 alter column share_deck_stats set default true;
