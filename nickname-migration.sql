
alter table pyegup_pvp_private.accounts add column nickname_changes integer not null default 0 check(nickname_changes between 0 and 3);
create or replace function pyegup_pvp_private.account_status() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('status',coalesce((select status from pyegup_pvp_private.accounts where user_id=auth.uid()),'pending'),'admin',pyegup_pvp_private.admin(),'nickname',(select nickname from pyegup_pvp_private.accounts where user_id=auth.uid()),'nickname_remaining',coalesce((select 3-nickname_changes from pyegup_pvp_private.accounts where user_id=auth.uid()),0))
$$;
create function pyegup_pvp_private.change_nickname(p_nickname text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); n text:=btrim(p_nickname); old_n text; changes integer;
begin
 if u is null or not pyegup_pvp_private.approved() then raise exception 'APPROVAL_REQUIRED'; end if;
 if n is null or char_length(n) not between 2 and 20 or n ~ '[[:cntrl:]]' then raise exception 'INVALID_NICKNAME'; end if;
 select nickname,nickname_changes into old_n,changes from pyegup_pvp_private.accounts where user_id=u for update;
 if not found then raise exception 'ACCOUNT_NOT_FOUND'; end if;
 if n=old_n then return jsonb_build_object('nickname',old_n,'nickname_remaining',3-changes); end if;
 if changes>=3 then raise exception 'NICKNAME_LIMIT'; end if;
 update pyegup_pvp_private.accounts set nickname=n,nickname_changes=nickname_changes+1 where user_id=u;
 update auth.users set raw_user_meta_data=coalesce(raw_user_meta_data,'{}'::jsonb)||jsonb_build_object('game_nickname',n) where id=u;
 update public.game_leaderboard set nickname=n where user_id=u;
 return jsonb_build_object('nickname',n,'nickname_remaining',2-changes);
end $$;
revoke execute on function pyegup_pvp_private.change_nickname(text) from public,anon,authenticated;
grant execute on function pyegup_pvp_private.change_nickname(text) to authenticated;
create function public.pyegup_change_nickname(p_nickname text) returns jsonb language sql security invoker set search_path='' as $$ select pyegup_pvp_private.change_nickname(p_nickname) $$;
revoke execute on function public.pyegup_change_nickname(text) from public,anon;
grant execute on function public.pyegup_change_nickname(text) to authenticated;
create function pyegup_pvp_private.canonical_rank_name() returns trigger language plpgsql security definer set search_path='' as $$
declare canonical_n text; canonical_u text;
begin
 select nickname,username into canonical_n,canonical_u from pyegup_pvp_private.accounts where user_id=new.user_id and status='approved';
 if not found then raise exception 'APPROVAL_REQUIRED'; end if;
 new.nickname:=canonical_n; new.username:=canonical_u;
 return new;
end $$;
revoke execute on function pyegup_pvp_private.canonical_rank_name() from public,anon,authenticated;
create trigger canonical_rank_name before insert or update on public.game_leaderboard for each row execute function pyegup_pvp_private.canonical_rank_name();
