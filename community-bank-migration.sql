create table if not exists pyegup_pvp_private.community_bank (
 epoch integer primary key, balance bigint not null default 0 check(balance>=0 and balance<=9007199254740991)
);
create table if not exists pyegup_pvp_private.community_bank_claims (
 epoch integer not null, user_id uuid not null references auth.users(id) on delete cascade,
 claimed_milestones bigint not null default 0 check(claimed_milestones>=0), primary key(epoch,user_id)
);
alter table pyegup_pvp_private.community_bank enable row level security;
alter table pyegup_pvp_private.community_bank_claims enable row level security;
revoke all on pyegup_pvp_private.community_bank,pyegup_pvp_private.community_bank_claims from public,anon,authenticated;
insert into pyegup_pvp_private.community_bank(epoch) select epoch from pyegup_pvp_private.reset_epoch where id on conflict do nothing;
insert into pyegup_pvp_private.community_bank_claims(epoch,user_id,claimed_milestones)
 select reset_epoch,user_id,trunc(greatest(0,coalesce((state->>'prestiges')::numeric,0))/3)::bigint from public.game_saves
 on conflict do nothing;

-- Bank transfers are written atomically to the account save by the server.
-- Ordinary game saves cannot overwrite a newer transfer receipt.
create or replace function pyegup_pvp_private.guard_bank_revision() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user in ('authenticated','anon') and
 coalesce(new.state->'bankRevision','0'::jsonb) is distinct from coalesce(old.state->'bankRevision','0'::jsonb)
 then raise exception 'BANK_SYNC_REQUIRED'; end if;
 return new;
end $$;
revoke all on function pyegup_pvp_private.guard_bank_revision() from public,anon,authenticated;
create trigger guard_bank_revision before update on public.game_saves for each row execute function pyegup_pvp_private.guard_bank_revision();

create or replace function pyegup_pvp_private.community_bank_action(p_action text,p_expected bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); e integer; pot bigint; saved jsonb; revision bigint:=0; gems bigint:=0; milestones bigint:=0; claimed bigint:=0; delta bigint:=0; part bigint; remaining bigint;
begin
 if u is null or not pyegup_pvp_private.approved() then raise exception 'APPROVAL_REQUIRED' using errcode='42501';end if;
 if p_action not in ('status','donate','claim') then raise exception 'INVALID_ACTION';end if;
 perform pg_advisory_xact_lock_shared(941528208);
 select epoch into e from pyegup_pvp_private.reset_epoch where id;
 insert into pyegup_pvp_private.community_bank(epoch) values(e) on conflict do nothing;
 select balance into pot from pyegup_pvp_private.community_bank where epoch=e for update;
 select state into saved from public.game_saves where user_id=u and reset_epoch=e for update;
 if saved is not null then
  revision:=case when jsonb_typeof(saved->'bankRevision')='number' then least(9007199254740991,greatest(0,trunc((saved->>'bankRevision')::numeric)))::bigint else 0 end;
  gems:=case when jsonb_typeof(saved->'mana')='number' then least(9007199254740991,greatest(0,trunc((saved->>'mana')::numeric)))::bigint else 0 end;
  milestones:=case when jsonb_typeof(saved->'prestiges')='number' then trunc(least(9007199254740991,greatest(0,(saved->>'prestiges')::numeric))/3)::bigint else 0 end;
  insert into pyegup_pvp_private.community_bank_claims(epoch,user_id) values(e,u) on conflict do nothing;
  select claimed_milestones into claimed from pyegup_pvp_private.community_bank_claims where epoch=e and user_id=u for update;
 end if;
 if p_action<>'status' then
  if saved is null then raise exception 'SAVE_REQUIRED';end if;
  if p_expected is distinct from revision then raise exception 'BANK_SYNC_REQUIRED';end if;
  if p_action='donate' then
   if gems<8 then raise exception 'INSUFFICIENT_GEMS';end if;
   if pot>9007199254740983 then raise exception 'BANK_FULL';end if;
   delta:=-8;pot:=pot+8;
  else
   remaining:=greatest(0,milestones-claimed);
   while remaining>0 and pot>=2 loop
    part:=least(pot/2,9007199254740991-gems-delta);
    if part<=0 then exit;end if;
    pot:=pot-part;delta:=delta+part;remaining:=remaining-1;
   end loop;
   claimed:=greatest(claimed,milestones);
   update pyegup_pvp_private.community_bank_claims set claimed_milestones=claimed where epoch=e and user_id=u;
  end if;
  if delta<>0 then
   revision:=revision+1;
   update pyegup_pvp_private.community_bank set balance=pot where epoch=e;
   update public.game_saves set state=jsonb_set(jsonb_set(state,'{mana}',to_jsonb(gems+delta),true),'{bankRevision}',to_jsonb(revision),true),updated_at=now() where user_id=u and reset_epoch=e;
  end if;
 end if;
 return jsonb_build_object('balance',pot,'delta',delta,'revision',revision,'claimed_milestones',claimed,'epoch',e);
end $$;
revoke all on function pyegup_pvp_private.community_bank_action(text,bigint) from public,anon,authenticated;
grant execute on function pyegup_pvp_private.community_bank_action(text,bigint) to authenticated;
create or replace function public.pyegup_community_bank(p_action text,p_expected bigint default null) returns jsonb language sql security invoker set search_path='' as $$ select pyegup_pvp_private.community_bank_action(p_action,p_expected) $$;
revoke all on function public.pyegup_community_bank(text,bigint) from public,anon,authenticated;
grant execute on function public.pyegup_community_bank(text,bigint) to authenticated;