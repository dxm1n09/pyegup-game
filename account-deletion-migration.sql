
create table pyegup_pvp_private.archived_rewards(
 user_id uuid primary key references auth.users(id) on delete cascade,
 gems integer not null default 0 check(gems>=0)
);
alter table pyegup_pvp_private.archived_rewards enable row level security;
revoke all on pyegup_pvp_private.archived_rewards from public,anon,authenticated;
create function pyegup_pvp_private.archived_reward_total() returns integer language sql stable security definer set search_path='' as $$
 select coalesce((select gems from pyegup_pvp_private.archived_rewards where user_id=auth.uid()),0)
$$;
revoke execute on function pyegup_pvp_private.archived_reward_total() from public,anon,authenticated;
grant execute on function pyegup_pvp_private.archived_reward_total() to authenticated;
create or replace function public.pyegup_pvp(p_action text,p_match uuid default null,p_score integer default 0) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r jsonb;
begin
 r:=pyegup_pvp_private.play(p_action,p_match,p_score);
 return jsonb_set(r,'{reward_total}',to_jsonb(coalesce((r->>'reward_total')::integer,0)+pyegup_pvp_private.archived_reward_total()));
end $$;
create function pyegup_pvp_private.delete_self(p_confirm text) returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); session_id_text text:=auth.jwt()->>'session_id';
begin
 if u is null or p_confirm is distinct from 'DELETE' then raise exception 'CONFIRM_REQUIRED'; end if;
 if session_id_text is null or not exists(select 1 from auth.sessions s where s.id::text=session_id_text and s.user_id=u and s.created_at>clock_timestamp()-interval '2 minutes' and (s.not_after is null or s.not_after>clock_timestamp())) then raise exception 'REAUTH_REQUIRED'; end if;
 perform pg_advisory_xact_lock(941528207);
 if not exists(select 1 from auth.users where id=u) then raise exception 'ACCOUNT_NOT_FOUND'; end if;
 if exists(select 1 from auth.users where id=u and raw_app_meta_data->>'pyegup_admin'='true') and not exists(select 1 from auth.users au join pyegup_pvp_private.accounts a on a.user_id=au.id where au.id<>u and au.raw_app_meta_data->>'pyegup_admin'='true' and a.status='approved') then raise exception 'LAST_ADMIN'; end if;
 -- Resolve ended games before archiving credits for other players.
 update pyegup_pvp_private.matches set finished=true,winner=case when a_score>=10 and b_score>=10 and a_score>b_score then a when a_score>=10 and b_score>=10 and b_score>a_score then b else null end where not finished and (a=u or b=u) and ends+interval '2 seconds'<=clock_timestamp();
 insert into pyegup_pvp_private.archived_rewards(user_id,gems)
 select winner,count(*)::integer*5 from pyegup_pvp_private.matches where (a=u or b=u) and finished and winner is not null and winner<>u group by winner
 on conflict(user_id) do update set gems=pyegup_pvp_private.archived_rewards.gems+excluded.gems;
 -- All owned saves, ranking, approval, matches, and sessions cascade.
 delete from auth.users where id=u;
 return found;
end $$;
revoke execute on function pyegup_pvp_private.delete_self(text) from public,anon,authenticated;
grant execute on function pyegup_pvp_private.delete_self(text) to authenticated;
create function public.pyegup_delete_self(p_confirm text) returns boolean language sql security invoker set search_path='' as $$ select pyegup_pvp_private.delete_self(p_confirm) $$;
revoke execute on function public.pyegup_delete_self(text) from public,anon;
grant execute on function public.pyegup_delete_self(text) to authenticated;
