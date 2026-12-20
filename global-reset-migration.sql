
create table pyegup_pvp_private.reset_epoch(id boolean primary key default true check(id), epoch integer not null default 0 check(epoch>=0));
insert into pyegup_pvp_private.reset_epoch default values;
create table pyegup_pvp_private.reset_request(id boolean primary key default true check(id), requester uuid references auth.users(id) on delete set null, status text not null default 'pending' check(status in ('pending','approved','rejected')), created_at timestamptz not null default now(), reviewed_at timestamptz, reviewer uuid references auth.users(id) on delete set null);
create table pyegup_pvp_private.reset_backup(user_id uuid primary key references auth.users(id) on delete cascade, state jsonb, rank jsonb, backed_up_at timestamptz not null default now());
alter table pyegup_pvp_private.reset_epoch enable row level security;
alter table pyegup_pvp_private.reset_request enable row level security;
alter table pyegup_pvp_private.reset_backup enable row level security;
revoke all on pyegup_pvp_private.reset_epoch,pyegup_pvp_private.reset_request,pyegup_pvp_private.reset_backup from public,anon,authenticated;
alter table public.game_saves add column reset_epoch integer not null default 0;
alter table public.game_leaderboard add column reset_epoch integer not null default 0;
create function pyegup_pvp_private.guard_reset_lock() returns trigger language plpgsql security invoker set search_path='' as $$
begin perform pg_advisory_xact_lock_shared(941528208);return null;end $$;
create function pyegup_pvp_private.guard_reset_epoch() returns trigger language plpgsql security definer set search_path='' as $$
begin if new.reset_epoch<>(select epoch from pyegup_pvp_private.reset_epoch where id) then raise exception 'GAME_RESET_REQUIRED';end if;return new;end $$;
revoke execute on function pyegup_pvp_private.guard_reset_lock(),pyegup_pvp_private.guard_reset_epoch() from public,anon,authenticated;
create trigger reset_lock before insert or update on public.game_saves for each statement execute function pyegup_pvp_private.guard_reset_lock();
create trigger reset_lock before insert or update on public.game_leaderboard for each statement execute function pyegup_pvp_private.guard_reset_lock();
create trigger reset_epoch_guard before insert or update on public.game_saves for each row execute function pyegup_pvp_private.guard_reset_epoch();
create trigger reset_epoch_guard before insert or update on public.game_leaderboard for each row execute function pyegup_pvp_private.guard_reset_epoch();
create function pyegup_pvp_private.reset_info() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare admin boolean:=pyegup_pvp_private.admin(); result jsonb;
begin
 if auth.uid() is null or not pyegup_pvp_private.approved() then raise exception 'APPROVAL_REQUIRED';end if;
 select jsonb_build_object('epoch',e.epoch,'status',coalesce(r.status,'unused'),'requester',case when admin then coalesce(a.nickname,'탈퇴한 사용자') else null end) into result from pyegup_pvp_private.reset_epoch e left join pyegup_pvp_private.reset_request r on r.id left join pyegup_pvp_private.accounts a on a.user_id=r.requester where e.id;
 return result;
end $$;
create function pyegup_pvp_private.request_reset() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not pyegup_pvp_private.approved() then raise exception 'APPROVAL_REQUIRED';end if;
 insert into pyegup_pvp_private.reset_request(requester) values(auth.uid()) on conflict(id) do nothing;
 return pyegup_pvp_private.reset_info();
end $$;
create function pyegup_pvp_private.review_reset(p_accept boolean,p_confirm text) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not pyegup_pvp_private.admin() or not pyegup_pvp_private.approved() then raise exception 'NOT_ADMIN';end if;
 if p_accept is null or (p_accept and p_confirm is distinct from 'RESET ALL') then raise exception 'CONFIRM_REQUIRED';end if;
 perform pg_advisory_xact_lock(941528207);
 perform pg_advisory_xact_lock(941528208);
 if not exists(select 1 from pyegup_pvp_private.reset_request where id and status='pending' for update) then raise exception 'NO_PENDING_REQUEST';end if;
 if p_accept then
  insert into pyegup_pvp_private.reset_backup(user_id,state,rank)
  select coalesce(s.user_id,l.user_id),s.state,to_jsonb(l) from public.game_saves s full join public.game_leaderboard l on l.user_id=s.user_id;
  delete from public.game_saves;
  delete from public.game_leaderboard;
  delete from pyegup_pvp_private.queue;
  delete from pyegup_pvp_private.matches;
  delete from pyegup_pvp_private.archived_rewards;
  update pyegup_pvp_private.reset_epoch set epoch=epoch+1 where id;
 end if;
 update pyegup_pvp_private.reset_request set status=case when p_accept then 'approved' else 'rejected' end, reviewed_at=now(),reviewer=auth.uid() where id;
 return pyegup_pvp_private.reset_info();
end $$;
revoke execute on function pyegup_pvp_private.reset_info(),pyegup_pvp_private.request_reset(),pyegup_pvp_private.review_reset(boolean,text) from public,anon,authenticated;
grant execute on function pyegup_pvp_private.reset_info(),pyegup_pvp_private.request_reset(),pyegup_pvp_private.review_reset(boolean,text) to authenticated;
create function public.pyegup_reset_info() returns jsonb language sql security invoker set search_path='' as $$select pyegup_pvp_private.reset_info()$$;
create function public.pyegup_request_reset() returns jsonb language sql security invoker set search_path='' as $$select pyegup_pvp_private.request_reset()$$;
create function public.pyegup_review_reset(p_accept boolean,p_confirm text default '') returns jsonb language sql security invoker set search_path='' as $$select pyegup_pvp_private.review_reset(p_accept,p_confirm)$$;
revoke execute on function public.pyegup_reset_info(),public.pyegup_request_reset(),public.pyegup_review_reset(boolean,text) from public,anon;
grant execute on function public.pyegup_reset_info(),public.pyegup_request_reset(),public.pyegup_review_reset(boolean,text) to authenticated;
