-- Wer das Geld gesammelt hat, blieb nach dem Löschen des Kontos als Sammelstelle
-- eingetragen. Neue Beträge gingen dann an jemanden ohne Konto und ohne IBAN.
-- Jetzt wird die Stelle frei, sobald nichts mehr offen ist.

-- Gibt die Sammelstelle frei. Was dort noch liegt und niemandem mehr überwiesen wird,
-- gilt als an die Person ausgezahlt, so bleiben alle Stände gleich.
create function private.release_hub(g uuid) returns void
language plpgsql set search_path = private, pg_temp as $$
declare r groups; rest bigint;
begin
  select * into r from groups where id = g;
  if r.hub is null then return; end if;
  rest := case r.mode when 'ende' then cash(g) else least(balance(r.hub), cash(g)) end;
  if r.mode = 'ende' and rest < 0 then
    insert into payments (group_id, member_id, kind, amount, confirmed) values (g, r.hub, 'in', -rest, true);
  elsif rest > 0 then
    insert into payments (group_id, member_id, kind, amount, confirmed) values (g, r.hub, 'out', rest, true);
  end if;
  update groups set hub = null where id = g;
end $$;
revoke all on function private.release_hub(uuid) from public, anon, authenticated;

create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare r record; other uuid;
begin
  if auth.uid() is null then raise exception 'Bitte melde dich an.'; end if;
  for r in select m.id, m.group_id, g.hub, g.created_by, g.title
           from members m join groups g on g.id = m.group_id
           where m.user_id = auth.uid() order by g.id for update of g loop
    select id into other from members
      where group_id = r.group_id and user_id is not null and id <> r.id order by pos limit 1;
    if other is null then
      perform drop_group(r.group_id);
      continue;
    end if;
    if r.hub = r.id then
      if has_open(r.group_id) then
        raise exception 'Du sammelst in „%“ noch das Geld. Schließ dort zuerst die Abrechnung ab.', r.title;
      end if;
      perform release_hub(r.group_id);
    end if;
    if r.created_by = r.id then update groups set created_by = other where id = r.group_id; end if;
    update groups set asked = null where id = r.group_id and asked = r.id;
  end loop;
  delete from auth.users where id = auth.uid(); -- Profil fällt mit weg, in Gruppen bleibt nur der Name
end $$;

-- Verlassen geht auch als frühere Sammelstelle und, bei "Am Ende abrechnen", mit einem
-- Kleinbetrag, der ohnehin nie überwiesen wird. Vorher saß man damit für immer fest.
create or replace function public.leave_group(p_group uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group); other uuid; g groups; b bigint;
begin
  select * into g from groups where id = p_group;
  select id into other from members where group_id = p_group and user_id is not null and id <> m order by pos limit 1;
  if other is null then raise exception 'Du bist hier die letzte Person. Lösche stattdessen die Gruppe.'; end if;
  if g.hub = m then
    if has_open(p_group) then raise exception 'Du sammelst hier noch das Geld. Schließ zuerst die Abrechnung ab.'; end if;
    perform release_hub(p_group);
  end if;
  b := balance(m);
  if (case g.mode when 'ende' then abs(b) >= greatest(1, g.min_payout) else b <> 0 end)
     or exists (select 1 from payments where member_id = m and not confirmed) then
    raise exception 'Das geht erst, wenn dein Stand auf 0,00 € ist.';
  end if;
  update groups set created_by = other where id = p_group and created_by = m;
  update groups set asked = null where id = p_group and asked = m;
  update members set user_id = null where id = m;
end $$;
