
create schema if not exists pyegup_pvp_private;
revoke all on schema pyegup_pvp_private from public,anon,authenticated;
grant usage on schema pyegup_pvp_private to authenticated;
create table pyegup_pvp_private.accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 name text not null, nickname text not null, username text not null,
 status text not null check(status in ('pending','approved','rejected')),
 created_at timestamptz not null default now(), reviewed_at timestamptz
);
alter table pyegup_pvp_private.accounts enable row level security;
insert into pyegup_pvp_private.accounts(user_id,name,nickname,username,status)
select id,coalesce(raw_user_meta_data->>'profile_name',''),coalesce(raw_user_meta_data->>'game_nickname',split_part(email,'@',1)),coalesce(split_part(email,'@',1),''),'approved' from auth.users;
create function pyegup_pvp_private.register_account() returns trigger language plpgsql security definer set search_path='' as $$
declare n text:=btrim(coalesce(new.raw_user_meta_data->>'profile_name','')); nick text:=btrim(coalesce(new.raw_user_meta_data->>'game_nickname',''));
begin
 if char_length(n)<1 or char_length(n)>30 or n ~ '[[:cntrl:]]' then raise exception 'NAME_REQUIRED'; end if;
 if char_length(nick)<2 or char_length(nick)>20 or nick ~ '[[:cntrl:]]' then raise exception 'NICKNAME_REQUIRED'; end if;
 insert into pyegup_pvp_private.accounts(user_id,name,nickname,username,status) values(new.id,n,nick,split_part(new.email,'@',1),'pending');
 return new;
end $$;
create trigger pyegup_approval_signup after insert on auth.users for each row execute function pyegup_pvp_private.register_account();
create function pyegup_pvp_private.approved() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from pyegup_pvp_private.accounts where user_id=auth.uid() and status='approved')
$$;
create function pyegup_pvp_private.admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users where id=auth.uid() and raw_app_meta_data->>'pyegup_admin'='true')
$$;
create policy approval_guard on public.game_saves as restrictive for all to authenticated using ((select pyegup_pvp_private.approved())) with check ((select pyegup_pvp_private.approved()));
create policy approval_guard on public.game_leaderboard as restrictive for all to authenticated using ((select pyegup_pvp_private.approved())) with check ((select pyegup_pvp_private.approved()));
create function pyegup_pvp_private.account_status() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('status',coalesce((select status from pyegup_pvp_private.accounts where user_id=auth.uid()),'pending'),'admin',pyegup_pvp_private.admin())
$$;
create function pyegup_pvp_private.approvals() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not pyegup_pvp_private.admin() then raise exception 'NOT_ADMIN'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',user_id,'name',name,'nickname',nickname,'username',username,'created_at',created_at) order by created_at) from pyegup_pvp_private.accounts where status='pending'),'[]'::jsonb);
end $$;
create function pyegup_pvp_private.review(p_id uuid,p_accept boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not pyegup_pvp_private.admin() then raise exception 'NOT_ADMIN'; end if;
 update pyegup_pvp_private.accounts set status=case when p_accept then 'approved' else 'rejected' end,reviewed_at=now() where user_id=p_id and status='pending';
 return found;
end $$;
create table pyegup_pvp_private.queue(user_id uuid primary key references auth.users(id) on delete cascade, touched_at timestamptz not null);
create table pyegup_pvp_private.matches(
 id uuid primary key default gen_random_uuid(), a uuid not null references auth.users(id) on delete cascade,b uuid not null references auth.users(id) on delete cascade,
 starts timestamptz not null, ends timestamptz not null, a_score integer not null default 0,b_score integer not null default 0,
 a_last timestamptz,b_last timestamptz, a_seen boolean not null default false,b_seen boolean not null default false, finished boolean not null default false, winner uuid,
 check(a<>b)
);
alter table pyegup_pvp_private.queue enable row level security;
alter table pyegup_pvp_private.matches enable row level security;
create index pvp_match_a on pyegup_pvp_private.matches(a,ends desc);
create index pvp_match_b on pyegup_pvp_private.matches(b,ends desc);
create index pvp_match_winner on pyegup_pvp_private.matches(winner) where winner is not null;
create function pyegup_pvp_private.play(p_action text,p_match uuid,p_score integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); t timestamptz:=clock_timestamp(); m pyegup_pvp_private.matches%rowtype; rival uuid; own integer; other integer; reward integer; n text; active boolean;
begin
 if u is null or not pyegup_pvp_private.approved() then raise exception 'APPROVAL_REQUIRED'; end if;
 if p_action not in ('join','sync','cancel','idle') then raise exception 'INVALID_ACTION'; end if;
 -- serialize queue and match state transitions; short transactions only.
 perform pg_advisory_xact_lock(941528207);
 t:=clock_timestamp();
 delete from pyegup_pvp_private.queue where touched_at<t-interval '12 seconds';
 update pyegup_pvp_private.matches set finished=true,winner=case when a_score>=10 and b_score>=10 and a_score>b_score then a when b_score>=10 and a_score>=10 and b_score>a_score then b else null end where not finished and ends+interval '2 seconds'<=t;
 select * into m from pyegup_pvp_private.matches where (a=u or b=u) and not finished order by starts desc limit 1;
 active:=found;
 if not active and p_match is not null then select * into m from pyegup_pvp_private.matches where id=p_match and (a=u or b=u); active:=found; end if;
 if p_action='cancel' then delete from pyegup_pvp_private.queue where user_id=u; end if;
 if p_action='join' and (not active or m.finished) then
  m:=null; active:=false;
  insert into pyegup_pvp_private.queue values(u,t) on conflict(user_id) do update set touched_at=excluded.touched_at;
  select q.user_id into rival from pyegup_pvp_private.queue q where q.user_id<>u and not exists(select 1 from pyegup_pvp_private.matches x where not x.finished and (x.a=q.user_id or x.b=q.user_id)) order by q.touched_at limit 1;
  if found then
   delete from pyegup_pvp_private.queue where user_id in(u,rival);
   insert into pyegup_pvp_private.matches(a,b,starts,ends) values(u,rival,t+interval '3 seconds',t+interval '23 seconds') returning * into m; active:=true;
  end if;
 elsif p_action='sync' and not active and exists(select 1 from pyegup_pvp_private.queue where user_id=u) then
  update pyegup_pvp_private.queue set touched_at=t where user_id=u;
 end if;
 if active and not m.finished and p_action='sync' and p_match=m.id and t>=m.starts and t<=m.ends+interval '2 seconds' then
  -- Cumulative reports are idempotent, bounded by elapsed server time (20 taps/second).
  if m.a=u then
   update pyegup_pvp_private.matches set a_score=greatest(a_score,least(greatest(coalesce(p_score,0),0),floor(extract(epoch from (least(t,m.ends)-m.starts))*20)::integer)),a_last=t where id=m.id returning * into m;
  else
   update pyegup_pvp_private.matches set b_score=greatest(b_score,least(greatest(coalesce(p_score,0),0),floor(extract(epoch from (least(t,m.ends)-m.starts))*20)::integer)),b_last=t where id=m.id returning * into m;
  end if;
 end if;
 select count(*)::integer*5 into reward from pyegup_pvp_private.matches where winner=u and finished;
 if active then
  rival:=case when m.a=u then m.b else m.a end;
  own:=case when m.a=u then m.a_score else m.b_score end;
  other:=case when m.a=u then m.b_score else m.a_score end;
  select nickname into n from pyegup_pvp_private.accounts where user_id=rival;
  return jsonb_build_object('state',case when m.finished then 'finished' else 'match' end,'id',m.id,'starts',m.starts,'ends',m.ends,'now',t,'own',own,'other',other,'opponent',coalesce(n,'상대'),'result',case when not m.finished then null when m.winner=u then 'win' when m.winner is not null then 'lose' when m.a_score=m.b_score and m.a_score>=10 then 'draw' else 'none' end,'reward_total',reward);
 end if;
 return jsonb_build_object('state',case when exists(select 1 from pyegup_pvp_private.queue where user_id=u) then 'queue' else 'idle' end,'now',t,'reward_total',reward);
end $$;
revoke all on all tables in schema pyegup_pvp_private from public,anon,authenticated;
revoke execute on all functions in schema pyegup_pvp_private from public,anon,authenticated;
grant execute on function pyegup_pvp_private.approved(),pyegup_pvp_private.account_status(),pyegup_pvp_private.approvals(),pyegup_pvp_private.review(uuid,boolean),pyegup_pvp_private.play(text,uuid,integer) to authenticated;
create function public.pyegup_approval_status() returns jsonb language sql security invoker set search_path='' as $$ select pyegup_pvp_private.account_status() $$;
create function public.pyegup_pending_approvals() returns jsonb language sql security invoker set search_path='' as $$ select pyegup_pvp_private.approvals() $$;
create function public.pyegup_review_approval(p_id uuid,p_accept boolean) returns boolean language sql security invoker set search_path='' as $$ select pyegup_pvp_private.review(p_id,p_accept) $$;
create function public.pyegup_pvp(p_action text,p_match uuid default null,p_score integer default 0) returns jsonb language sql security invoker set search_path='' as $$ select pyegup_pvp_private.play(p_action,p_match,p_score) $$;
revoke execute on function public.pyegup_approval_status(),public.pyegup_pending_approvals(),public.pyegup_review_approval(uuid,boolean),public.pyegup_pvp(text,uuid,integer) from public,anon;
grant execute on function public.pyegup_approval_status(),public.pyegup_pending_approvals(),public.pyegup_review_approval(uuid,boolean),public.pyegup_pvp(text,uuid,integer) to authenticated;
