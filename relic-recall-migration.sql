-- One-time relic inventory recall; leave historic discoveries and other game progress intact.
lock table public.game_saves in share row exclusive mode;
create table pyegup_pvp_private.relic_recall_backup (
 user_id uuid primary key references auth.users(id) on delete cascade,
 old_relics jsonb not null,
 backed_up_at timestamptz not null default now()
);
alter table pyegup_pvp_private.relic_recall_backup enable row level security;
revoke all on table pyegup_pvp_private.relic_recall_backup from public,anon,authenticated;
insert into pyegup_pvp_private.relic_recall_backup(user_id,old_relics)
 select user_id,state->'relics' from public.game_saves
 where jsonb_typeof(state->'relics')='array' and state->'relics'<>'[]'::jsonb;
update public.game_saves set state=jsonb_set(jsonb_set(state,'{relics}','[]'::jsonb,true),'{relicRecallVersion}','1'::jsonb,true);
create function pyegup_pvp_private.guard_relic_recall() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.state->'relicRecallVersion' is distinct from '1'::jsonb then
  if tg_op='UPDATE' then
   new.state:=jsonb_set(jsonb_set(new.state,'{relics}',coalesce(old.state->'relics','[]'::jsonb),true),'{relicRecallVersion}','1'::jsonb,true);
  else
   -- On an upsert this INSERT trigger runs before UPDATE; leave the missing version detectable.
   new.state:=jsonb_set(new.state,'{relics}','[]'::jsonb,true);
  end if;
 end if;
 return new;
end $$;
revoke all on function pyegup_pvp_private.guard_relic_recall() from public,anon,authenticated;
create trigger guard_relic_recall before insert or update on public.game_saves for each row execute function pyegup_pvp_private.guard_relic_recall();