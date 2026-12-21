alter table public.game_leaderboard add column if not exists level numeric not null default 1 check (level >= 1), add column if not exists prestige_count numeric not null default 0 check (prestige_count >= 0);

create or replace function pyegup_pvp_private.sync_rank_progress() returns trigger language plpgsql security invoker set search_path='' as $$
declare saved jsonb;
begin
 select state into saved from public.game_saves where user_id=new.user_id and reset_epoch=new.reset_epoch;
 if jsonb_typeof(saved->'tapLevel')='number' then new.level:=greatest(1,trunc((saved->>'tapLevel')::numeric)+1); else new.level:=1; end if;
 if jsonb_typeof(saved->'prestiges')='number' then new.prestige_count:=greatest(0,trunc((saved->>'prestiges')::numeric)); else new.prestige_count:=0; end if;
 return new;
end $$;
revoke all on function pyegup_pvp_private.sync_rank_progress() from public,anon,authenticated;
create trigger sync_rank_progress before insert or update on public.game_leaderboard for each row execute function pyegup_pvp_private.sync_rank_progress();
update public.game_leaderboard set level=level;

create or replace function pyegup_pvp_private.admin_user_list() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not pyegup_pvp_private.admin() or not pyegup_pvp_private.approved() then raise exception 'ADMIN_REQUIRED' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('name',a.name,'username',a.username,'nickname',a.nickname,'status',a.status) order by a.created_at desc),'[]'::jsonb) from pyegup_pvp_private.accounts a);
end $$;
revoke all on function pyegup_pvp_private.admin_user_list() from public,anon,authenticated;
grant execute on function pyegup_pvp_private.admin_user_list() to authenticated;
create or replace function public.pyegup_admin_user_list() returns jsonb language sql stable security invoker set search_path='' as $$ select pyegup_pvp_private.admin_user_list() $$;
revoke all on function public.pyegup_admin_user_list() from public,anon,authenticated;
grant execute on function public.pyegup_admin_user_list() to authenticated;