-- Gruppenkasse: Datenmodell und alle erlaubten Aktionen.
--
-- Alle Tabellen liegen im Schema "private", das die API nicht ausliefert. Die App
-- kommt nur über die Funktionen im Schema "public" an Daten, und jede davon prüft
-- zuerst, ob die angemeldete Person zur Gruppe gehört.
-- Beträge sind immer ganze Cent.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated; -- nur für private.is_member() in den Foto-Regeln

create table private.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(name) between 2 and 70),
  iban text not null check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
  paypal text check (paypal ~ '^[A-Za-z0-9]{1,20}$'),
  updated_at timestamptz not null default now()
);

create table private.groups (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 40),
  -- 'ende': am Ende abrechnen, 'kasse': alle zahlen vorab ein
  mode text not null check (mode in ('ende', 'kasse')),
  min_payout int not null check (min_payout between 0 and 10000),
  invite_token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  next_no int not null default 1,
  created_at timestamptz not null default now()
);

create table private.members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references private.groups on delete cascade,
  -- leer, solange nur der Name eingetragen ist und noch niemand beigetreten ist
  user_id uuid references auth.users on delete set null,
  name text not null check (char_length(name) between 1 and 30),
  pos int not null,
  declined_hub boolean not null default false,
  want_payout boolean not null default false,
  unique (group_id, user_id),
  unique (group_id, id)
);
create unique index members_name on private.members (group_id, lower(name));
create index members_user on private.members (user_id);

alter table private.groups
  add column created_by uuid references private.members on delete set null,
  -- wer das Geld sammelt; bei 'ende' erst nach "Jetzt abrechnen" gesetzt
  add column hub uuid references private.members,
  add column asked uuid references private.members on delete set null;

create table private.expenses (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references private.groups on delete cascade,
  no int not null,
  title text not null check (char_length(title) between 1 and 40),
  descr text not null default '' check (char_length(descr) <= 120),
  amount int not null check (amount between 1 and 99999999),
  paid_by uuid, -- leer: aus der Kasse bezahlt
  photo text,
  created_by uuid references private.members on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references private.members on delete set null,
  foreign key (group_id, paid_by) references private.members (group_id, id)
);
create index expenses_group on private.expenses (group_id);
create index expenses_payer on private.expenses (paid_by);

create table private.shares (
  expense_id uuid not null references private.expenses on delete cascade,
  member_id uuid not null references private.members,
  amount int not null check (amount >= 0),
  primary key (expense_id, member_id)
);
create index shares_member on private.shares (member_id);

create table private.payments (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references private.groups on delete cascade,
  member_id uuid not null,
  -- 'in': Mitglied zahlt an die Sammelstelle, 'out': Sammelstelle zahlt aus
  kind text not null check (kind in ('in', 'out')),
  amount int not null check (amount between 1 and 99999999),
  confirmed boolean not null,
  created_at timestamptz not null default now(),
  foreign key (group_id, member_id) references private.members (group_id, id)
);
create index payments_group on private.payments (group_id);
create index payments_member on private.payments (member_id);

-- Zweites Netz, falls das Schema je versehentlich freigegeben wird
alter table private.profiles enable row level security;
alter table private.groups enable row level security;
alter table private.members enable row level security;
alter table private.expenses enable row level security;
alter table private.shares enable row level security;
alter table private.payments enable row level security;

---------------------------------------------------------------- Hilfsfunktionen

create function private.is_member(g text) returns boolean
language sql stable security definer set search_path = private, pg_temp as $$
  select exists (select 1 from members where group_id::text = g and user_id = auth.uid());
$$;

create function private.is_creator(g text) returns boolean
language sql stable security definer set search_path = private, pg_temp as $$
  select exists (select 1 from groups join members on members.id = groups.created_by
    where groups.id::text = g and members.user_id = auth.uid());
$$;

-- Liefert die eigene Mitgliedsnummer oder bricht ab. Sperrt die Gruppe bei Änderungen,
-- damit zwei gleichzeitige Eingaben sich nicht überholen.
create function private.me(g uuid, lock boolean default true) returns uuid
language plpgsql set search_path = private, pg_temp as $$
declare m uuid;
begin
  if lock then perform 1 from groups where id = g for update; end if;
  select id into m from members where group_id = g and user_id = auth.uid();
  if m is null then raise exception 'Diese Gruppe gibt es nicht oder du gehörst nicht dazu.'; end if;
  return m;
end $$;

create function private.need_profile() returns void
language plpgsql set search_path = private, pg_temp as $$
begin
  if not exists (select 1 from profiles where user_id = auth.uid()) then
    raise exception 'Bitte vervollständige zuerst dein Konto.';
  end if;
end $$;

create function private.clean(s text) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select btrim(regexp_replace(coalesce(s, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
$$;

-- Geld, das gerade bei der Sammelstelle liegt
create function private.cash(g uuid) returns bigint
language sql stable set search_path = private, pg_temp as $$
  select coalesce((select sum(case kind when 'in' then amount else -amount end)
                   from payments where group_id = g and confirmed), 0)
       - coalesce((select sum(amount) from expenses
                   where group_id = g and paid_by is null and deleted_at is null), 0);
$$;

-- Plus: die Person bekommt Geld. Minus: sie schuldet etwas.
-- Bei 'ende' gehört eingesammeltes Geld nicht der Sammelstelle, darum wird es abgezogen.
create function private.balance(m uuid) returns bigint
language sql stable set search_path = private, pg_temp as $$
  select coalesce((select sum(amount) from expenses where paid_by = m and deleted_at is null), 0)
       - coalesce((select sum(s.amount) from shares s join expenses e on e.id = s.expense_id
                   where s.member_id = m and e.deleted_at is null), 0)
       + coalesce((select sum(case kind when 'in' then amount else -amount end)
                   from payments where member_id = m and confirmed), 0)
       - coalesce((select cash(id) from groups where hub = m and mode = 'ende'), 0);
$$;

create function private.valid_iban(i text) returns boolean
language plpgsql immutable set search_path = pg_catalog, pg_temp as $$
declare r text; c text; n int := 0;
begin
  if i is null or i !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$' then return false; end if;
  if left(i, 2) = 'AT' and length(i) <> 20 or left(i, 2) = 'DE' and length(i) <> 22 then return false; end if;
  -- Prüfziffern 00, 01 und 99 sind nie gültig
  if substr(i, 3, 2) in ('00', '01', '99') then return false; end if;
  r := substr(i, 5) || left(i, 4);
  foreach c in array string_to_array(r, null) loop
    if c ~ '[0-9]' then n := (n * 10 + c::int) % 97;
    else n := (n * 100 + ascii(c) - 55) % 97; end if;
  end loop;
  return n = 1;
end $$;

-- Offene Beträge außer dem der Sammelstelle, die über der Grenze liegen
create function private.has_open(g uuid) returns boolean
language sql stable set search_path = private, pg_temp as $$
  select exists (select 1 from members m join groups on groups.id = m.group_id
    where groups.id = g and m.id is distinct from groups.hub
      and abs(balance(m.id)) >= greatest(1, groups.min_payout))
    or exists (select 1 from payments where group_id = g and not confirmed);
$$;

-- Einträge zuerst, weil Anteile und Zahlungen auf Mitglieder verweisen
create function private.drop_group(g uuid) returns void
language sql set search_path = private, pg_temp as $$
  delete from payments where group_id = g;
  delete from expenses where group_id = g;
  delete from groups where id = g;
$$;

---------------------------------------------------------------- Konto

create function public.my_profile() returns jsonb
language sql stable security definer set search_path = private, pg_temp as $$
  select jsonb_build_object('name', name, 'iban', iban, 'paypal', paypal)
  from profiles where user_id = auth.uid();
$$;

create function public.save_profile(p_name text, p_iban text, p_paypal text) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare
  u uuid := auth.uid();
  i text := upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g'));
  pp text := nullif(clean(p_paypal), '');
  n text := clean(p_name);
  login numeric;
begin
  if u is null then raise exception 'Bitte melde dich an.'; end if;
  if char_length(n) not between 2 and 70 then raise exception 'Bitte gib deinen Vor- und Nachnamen ein.'; end if;
  if not valid_iban(i) then raise exception 'Diese IBAN stimmt nicht. Bitte prüfe sie noch einmal.'; end if;
  if pp !~ '^[A-Za-z0-9]{1,20}$' then raise exception 'Der PayPal.Me-Name darf nur Buchstaben und Ziffern enthalten.'; end if;
  -- Bestehende Zahlungsdaten ändern geht nur kurz nach einer Anmeldung mit Passwort.
  -- Ein offen liegendes Handy reicht also nicht, um die IBAN auszutauschen.
  if exists (select 1 from profiles where user_id = u
             and (name, iban, paypal) is distinct from (n, i, pp)) then
    select max((a ->> 'timestamp')::numeric) into login
      from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]')) a where a ->> 'method' = 'password';
    if login is null or login < extract(epoch from now()) - 300 then
      raise exception 'Bitte bestätige die Änderung mit deinem Passwort.';
    end if;
  end if;
  insert into profiles (user_id, name, iban, paypal) values (u, n, i, pp)
  on conflict (user_id) do update
    set name = excluded.name, iban = excluded.iban, paypal = excluded.paypal, updated_at = now();
end $$;

create function public.delete_account() returns void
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
    if r.hub = r.id and has_open(r.group_id) then
      raise exception 'Du sammelst in „%“ noch das Geld. Schließ dort zuerst die Abrechnung ab.', r.title;
    end if;
    if r.created_by = r.id then update groups set created_by = other where id = r.group_id; end if;
    update groups set asked = null where id = r.group_id and asked = r.id;
  end loop;
  delete from auth.users where id = auth.uid(); -- Profil fällt mit weg, in Gruppen bleibt nur der Name
end $$;

---------------------------------------------------------------- Gruppen

create function public.my_groups() returns jsonb
language sql stable security definer set search_path = private, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'mode', g.mode)
    order by g.created_at desc), '[]')
  from groups g join members m on m.group_id = g.id where m.user_id = auth.uid();
$$;

create function private.new_member(g uuid, p_name text, u uuid) returns uuid
language plpgsql set search_path = private, pg_temp as $$
declare n text := clean(p_name); m uuid;
begin
  if char_length(n) not between 1 and 30 then raise exception 'Namen dürfen höchstens 30 Zeichen haben.'; end if;
  if (select count(*) from members where group_id = g) >= 50 then
    raise exception 'In einer Gruppe gehen höchstens 50 Personen.';
  end if;
  insert into members (group_id, user_id, name, pos)
    values (g, u, n, (select coalesce(max(pos), 0) + 1 from members where group_id = g))
    returning id into m;
  return m;
exception when unique_violation then
  raise exception 'Den Namen „%“ gibt es in der Gruppe schon.', n;
end $$;

create function public.create_group(p_title text, p_mode text, p_my_name text, p_names text[]) returns uuid
language plpgsql security definer set search_path = private, pg_temp as $$
declare g uuid; m uuid; n text;
begin
  perform need_profile();
  if char_length(clean(p_title)) not between 1 and 40 then raise exception 'Bitte gib der Gruppe einen Namen mit höchstens 40 Zeichen.'; end if;
  if p_mode is null or p_mode not in ('ende', 'kasse') then raise exception 'Bitte wähle, wie abgerechnet wird.'; end if;
  insert into groups (title, mode, min_payout)
    values (clean(p_title), p_mode, case p_mode when 'kasse' then 500 else 100 end) returning id into g;
  m := new_member(g, p_my_name, auth.uid());
  update groups set created_by = m where id = g;
  foreach n in array coalesce(p_names, '{}') loop
    if clean(n) <> '' then perform new_member(g, n, null); end if;
  end loop;
  return g;
end $$;

create function public.rename_group(p_group uuid, p_title text) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
begin
  perform me(p_group);
  if char_length(clean(p_title)) not between 1 and 40 then raise exception 'Bitte gib der Gruppe einen Namen mit höchstens 40 Zeichen.'; end if;
  update groups set title = clean(p_title) where id = p_group;
end $$;

create function public.set_min_payout(p_group uuid, p_cents int) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group);
begin
  if not exists (select 1 from groups where id = p_group and m in (hub, created_by)) then
    raise exception 'Das kann nur ändern, wer die Gruppe erstellt hat oder das Geld sammelt.';
  end if;
  if p_cents is null or p_cents not between 0 and 10000 then raise exception 'Bitte einen Betrag zwischen 0 und 100 Euro eingeben.'; end if;
  update groups set min_payout = p_cents where id = p_group;
end $$;

create function public.add_member(p_group uuid, p_name text) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
begin
  perform me(p_group);
  perform new_member(p_group, p_name, null);
end $$;

create function public.remove_member(p_group uuid, p_member uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
begin
  perform me(p_group);
  if exists (select 1 from members where id = p_member and group_id = p_group and user_id is not null) then
    raise exception 'Wer schon beigetreten ist, kann die Gruppe nur selbst verlassen.';
  end if;
  delete from members where id = p_member and group_id = p_group;
exception when foreign_key_violation then
  raise exception 'Diese Person kommt schon in Rechnungen vor und kann nicht entfernt werden.';
end $$;

create function public.leave_group(p_group uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group); other uuid;
begin
  if exists (select 1 from groups where id = p_group and hub = m) then
    raise exception 'Du sammelst hier das Geld und kannst die Gruppe darum nicht verlassen.';
  end if;
  if balance(m) <> 0 or exists (select 1 from payments where member_id = m and not confirmed) then
    raise exception 'Das geht erst, wenn dein Stand auf 0,00 € ist.';
  end if;
  select id into other from members where group_id = p_group and user_id is not null and id <> m order by pos limit 1;
  if other is null then raise exception 'Du bist hier die letzte Person. Lösche stattdessen die Gruppe.'; end if;
  update groups set created_by = other where id = p_group and created_by = m;
  update groups set asked = null where id = p_group and asked = m;
  update members set user_id = null where id = m;
end $$;

create function public.delete_group(p_group uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group);
begin
  if not exists (select 1 from groups where id = p_group and created_by = m) then
    raise exception 'Löschen kann nur, wer die Gruppe erstellt hat.';
  end if;
  if has_open(p_group) and exists (select 1 from members where group_id = p_group and user_id is not null and id <> m) then
    raise exception 'Es sind noch Beträge offen. Rechnet zuerst ab.';
  end if;
  perform drop_group(p_group);
end $$;

---------------------------------------------------------------- Einladen

create function public.reset_invite(p_group uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group);
begin
  update groups set invite_token = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
    where id = p_group and created_by = m;
  if not found then raise exception 'Das kann nur, wer die Gruppe erstellt hat.'; end if;
end $$;

create function public.invite_info(p_token text) returns jsonb
language plpgsql stable security definer set search_path = private, pg_temp as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'Bitte melde dich an.'; end if;
  select jsonb_build_object('group', g.id, 'title', g.title,
      'member', exists (select 1 from members where group_id = g.id and user_id = auth.uid()),
      'free', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by pos)
                        from members where group_id = g.id and user_id is null), '[]'))
    into r from groups g where g.invite_token = p_token;
  if r is null then raise exception 'Dieser Einladungslink gilt nicht mehr. Lass dir einen neuen schicken.'; end if;
  return r;
end $$;

create function public.join_group(p_token text, p_member uuid, p_name text) returns uuid
language plpgsql security definer set search_path = private, pg_temp as $$
declare g uuid;
begin
  perform need_profile();
  select id into g from groups where invite_token = p_token for update;
  if g is null then raise exception 'Dieser Einladungslink gilt nicht mehr. Lass dir einen neuen schicken.'; end if;
  if exists (select 1 from members where group_id = g and user_id = auth.uid()) then return g; end if;
  if p_member is null then
    perform new_member(g, p_name, auth.uid());
  else
    update members set user_id = auth.uid() where id = p_member and group_id = g and user_id is null;
    if not found then raise exception 'Diesen Namen hat schon jemand anderes übernommen.'; end if;
  end if;
  return g;
end $$;

---------------------------------------------------------------- Lesen

create function public.group_state(p_group uuid) returns jsonb
language plpgsql stable security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group, false);
begin
  return (select jsonb_build_object(
    'id', g.id, 'title', g.title, 'mode', g.mode, 'min_payout', g.min_payout,
    'invite_token', g.invite_token, 'created_by', g.created_by, 'hub', g.hub, 'asked', g.asked,
    'me', m, 'cash', cash(g.id),
    'members', (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'joined', user_id is not null,
        'declined_hub', declined_hub, 'want_payout', want_payout, 'balance', balance(id)) order by pos)
      from members where group_id = g.id),
    'expenses', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'descr', e.descr,
        'amount', e.amount, 'paid_by', e.paid_by, 'photo', e.photo, 'created_by', e.created_by,
        'created_at', e.created_at, 'deleted_by', e.deleted_by, 'deleted', e.deleted_at is not null,
        'shares', (select jsonb_agg(jsonb_build_object('member', s.member_id, 'amount', s.amount) order by mm.pos)
                   from shares s join members mm on mm.id = s.member_id where s.expense_id = e.id)) order by e.no desc)
      from expenses e where e.group_id = g.id), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'member', member_id, 'kind', kind,
        'amount', amount, 'confirmed', confirmed, 'created_at', created_at) order by created_at desc)
      from payments where group_id = g.id), '[]'))
  from groups g where g.id = p_group);
end $$;

---------------------------------------------------------------- Rechnungen

create function public.save_expense(p_group uuid, p_id uuid, p_title text, p_descr text, p_amount int,
  p_paid_by uuid, p_who uuid[], p_photo text) returns uuid
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group); g groups; old expenses; e uuid; num int; n int; avail bigint;
begin
  select * into g from groups where id = p_group;
  if char_length(clean(p_title)) not between 1 and 40 then raise exception 'Bitte gib mit höchstens 40 Zeichen an, was es ist.'; end if;
  if char_length(clean(p_descr)) > 120 then raise exception 'Die Beschreibung darf höchstens 120 Zeichen haben.'; end if;
  if p_amount is null or p_amount not between 1 and 99999999 then raise exception 'Bitte einen Betrag wie 84,50 eingeben.'; end if;
  if p_photo is not null and p_photo !~ ('^' || p_group || '/[0-9a-f-]{36}\.jpg$') then raise exception 'Das Foto passt nicht zu dieser Gruppe.'; end if;
  select count(*) into n from members where group_id = p_group and id = any (p_who);
  if n = 0 then raise exception 'Bitte mindestens eine Person auswählen.'; end if;
  if n <> (select count(distinct x) from unnest(p_who) x) then raise exception 'Jemand davon gehört nicht zur Gruppe.'; end if;

  if p_id is not null then
    select * into old from expenses where id = p_id and group_id = p_group and deleted_at is null;
    if old.id is null then raise exception 'Diesen Eintrag gibt es nicht mehr.'; end if;
  end if;
  if p_paid_by is null then
    if g.mode <> 'kasse' or g.hub is null then raise exception 'Es gibt hier keine Kasse, aus der bezahlt werden kann.'; end if;
    avail := cash(p_group) + case when old.id is not null and old.paid_by is null then old.amount else 0 end;
    if p_amount > avail then raise exception 'So viel Geld ist nicht in der Kasse. Jemand muss auslegen oder nachzahlen.'; end if;
  elsif not exists (select 1 from members where id = p_paid_by and group_id = p_group) then
    raise exception 'Jemand davon gehört nicht zur Gruppe.';
  end if;

  if old.id is null then
    update groups set next_no = next_no + 1 where id = p_group returning next_no - 1 into num;
    insert into expenses (group_id, no, title, descr, amount, paid_by, photo, created_by)
      values (p_group, num, clean(p_title), clean(p_descr), p_amount, p_paid_by, p_photo, m) returning id into e;
  else
    e := old.id; num := old.no;
    update expenses set title = clean(p_title), descr = clean(p_descr), amount = p_amount,
      paid_by = p_paid_by, photo = p_photo where id = e;
    delete from shares where expense_id = e;
  end if;
  -- Restcent wandern je Rechnung weiter, damit nicht immer dieselbe Person sie trägt
  insert into shares (expense_id, member_id, amount)
    select e, id, p_amount / n + case when (k + num) % n < p_amount % n then 1 else 0 end
    from (select id, row_number() over (order by pos) - 1 as k
          from members where group_id = p_group and id = any (p_who)) x;
  return e;
end $$;

create function public.set_photo(p_group uuid, p_id uuid, p_photo text) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
begin
  perform me(p_group);
  if p_photo is null or p_photo !~ ('^' || p_group || '/[0-9a-f-]{36}\.jpg$') then raise exception 'Das Foto passt nicht zu dieser Gruppe.'; end if;
  update expenses set photo = p_photo where id = p_id and group_id = p_group and deleted_at is null;
  if not found then raise exception 'Diesen Eintrag gibt es nicht mehr.'; end if;
end $$;

create function public.delete_expense(p_group uuid, p_id uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group);
begin
  update expenses set deleted_at = now(), deleted_by = m
    where id = p_id and group_id = p_group and deleted_at is null;
end $$;

create function public.restore_expense(p_group uuid, p_id uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare e expenses;
begin
  perform me(p_group);
  select * into e from expenses where id = p_id and group_id = p_group and deleted_at is not null;
  if e.id is null then return; end if;
  if e.paid_by is null and e.amount > cash(p_group) then
    raise exception 'Dafür ist nicht mehr genug Geld in der Kasse.';
  end if;
  update expenses set deleted_at = null, deleted_by = null where id = p_id;
end $$;

---------------------------------------------------------------- Wer das Geld sammelt

create function public.ask_hub(p_group uuid, p_member uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group); g groups;
begin
  select * into g from groups where id = p_group;
  if g.mode <> 'kasse' or g.hub is not null then raise exception 'Die Kasse ist schon vergeben.'; end if;
  if g.created_by is distinct from m then raise exception 'Das kann nur, wer die Gruppe erstellt hat.'; end if;
  if not exists (select 1 from members where id = p_member and group_id = p_group) then raise exception 'Diese Person gehört nicht zur Gruppe.'; end if;
  if p_member = m then update groups set hub = m, asked = null where id = p_group;
  else
    update members set declined_hub = false where id = p_member;
    update groups set asked = p_member where id = p_group;
  end if;
end $$;

create function public.answer_hub(p_group uuid, p_yes boolean) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group);
begin
  if not exists (select 1 from groups where id = p_group and asked = m and hub is null) then
    raise exception 'Die Anfrage gilt nicht mehr.';
  end if;
  update groups set asked = null, hub = case when p_yes then m end where id = p_group;
  if not coalesce(p_yes, false) then update members set declined_hub = true where id = m; end if;
end $$;

-- "Am Ende abrechnen": Wer am meisten ausgelegt hat, sammelt ein. Braucht ein Konto,
-- weil sonst keine IBAN da ist.
create function public.settle(p_group uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
begin
  perform me(p_group);
  if not exists (select 1 from groups where id = p_group and mode = 'ende') then raise exception 'Diese Gruppe hat eine Kasse.'; end if;
  if exists (select 1 from groups where id = p_group and hub is not null) then return; end if;
  if not has_open(p_group) then raise exception 'Es gibt noch nichts abzurechnen.'; end if;
  update groups set hub = (select id from members where group_id = p_group and user_id is not null
    order by balance(id) desc, pos limit 1) where id = p_group;
end $$;

create function public.unsettle(p_group uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
begin
  perform me(p_group);
  if exists (select 1 from payments where group_id = p_group) then
    raise exception 'Es wurde schon Geld überwiesen. Die Abrechnung läuft weiter.';
  end if;
  update groups set hub = null where id = p_group and mode = 'ende';
end $$;

---------------------------------------------------------------- Zahlungen

-- Meldet eine Zahlung an die Sammelstelle. Zählt erst, wenn diese sie bestätigt.
create function public.pay_in(p_group uuid, p_member uuid, p_amount int) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group); g groups;
begin
  select * into g from groups where id = p_group;
  if g.hub is null then raise exception 'Noch sammelt hier niemand das Geld.'; end if;
  if m not in (g.hub, p_member) then raise exception 'Das kann nur die Person selbst oder wer das Geld sammelt.'; end if;
  if not exists (select 1 from members where id = p_member and group_id = p_group) then raise exception 'Diese Person gehört nicht zur Gruppe.'; end if;
  if p_amount is null or p_amount not between 1 and 99999999 then raise exception 'Bitte einen Betrag wie 50,00 eingeben.'; end if;
  if g.mode = 'ende' then
    if p_member = g.hub then raise exception 'Du sammelst das Geld selbst ein.'; end if;
    if exists (select 1 from payments where member_id = p_member and not confirmed) then
      raise exception 'Diese Zahlung ist schon gemeldet und muss nur noch bestätigt werden.';
    end if;
    if p_amount > -balance(p_member) then raise exception 'Der Stand hat sich geändert. Bitte sieh noch einmal nach.'; end if;
  end if;
  insert into payments (group_id, member_id, kind, amount, confirmed) values (p_group, p_member, 'in', p_amount, m = g.hub);
end $$;

create function public.confirm_payment(p_group uuid, p_id uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group);
begin
  if not exists (select 1 from groups where id = p_group and hub = m) then raise exception 'Das kann nur, wer das Geld sammelt.'; end if;
  update payments set confirmed = true where id = p_id and group_id = p_group;
  if not found then raise exception 'Diese Meldung wurde inzwischen zurückgezogen.'; end if;
end $$;

create function public.pay_out(p_group uuid, p_member uuid, p_amount int) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group); g groups;
begin
  select * into g from groups where id = p_group;
  if g.hub is distinct from m then raise exception 'Das kann nur, wer das Geld sammelt.'; end if;
  if p_member = m or not exists (select 1 from members where id = p_member and group_id = p_group) then raise exception 'An diese Person kann nichts ausgezahlt werden.'; end if;
  if p_amount is null or p_amount < 1 or p_amount > balance(p_member) then raise exception 'Der Stand hat sich geändert. Bitte sieh noch einmal nach.'; end if;
  if g.mode = 'kasse' and p_amount > cash(p_group) then raise exception 'So viel Geld ist nicht in der Kasse. Erst müssen offene Beträge eingehen.'; end if;
  insert into payments (group_id, member_id, kind, amount, confirmed) values (p_group, p_member, 'out', p_amount, true);
  update members set want_payout = false where id = p_member;
end $$;

create function public.cancel_payment(p_group uuid, p_id uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group);
begin
  delete from payments where id = p_id and group_id = p_group
    and ((select hub from groups where id = p_group) = m or (member_id = m and not confirmed));
  if not found then raise exception 'Diese Zahlung lässt sich nicht mehr zurücknehmen.'; end if;
end $$;

create function public.want_payout(p_group uuid, p_member uuid) returns void
language plpgsql security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group);
begin
  if m <> p_member and not exists (select 1 from groups where id = p_group and hub = m) then
    raise exception 'Das kann nur die Person selbst oder wer das Geld sammelt.';
  end if;
  update members set want_payout = true where id = p_member and group_id = p_group;
end $$;

-- Die IBAN sieht nur, wer dieser Person gerade etwas überweist: zahlende Mitglieder
-- die der Sammelstelle, und die Sammelstelle die von Leuten mit Guthaben.
create function public.payment_details(p_group uuid, p_member uuid) returns jsonb
language plpgsql stable security definer set search_path = private, pg_temp as $$
declare m uuid := me(p_group, false); g groups; r jsonb;
begin
  select * into g from groups where id = p_group;
  if not coalesce(
       (p_member = g.hub and m <> g.hub and (g.mode = 'kasse' or balance(m) < 0))
    or (m = g.hub and p_member <> m and balance(p_member) > 0), false) then
    raise exception 'Du musst dieser Person gerade nichts überweisen.';
  end if;
  select jsonb_build_object('name', p.name, 'iban', p.iban, 'paypal', p.paypal) into r
    from members mm join profiles p on p.user_id = mm.user_id
    where mm.id = p_member and mm.group_id = p_group;
  if r is null then raise exception 'Diese Person ist noch nicht beigetreten, darum fehlt ihre IBAN.'; end if;
  return r;
end $$;

---------------------------------------------------------------- Rechte

-- Postgres erlaubt neue Funktionen von Haus aus allen. Hier gilt: nur Angemeldete,
-- und die Hilfsfunktionen gar niemand außer den zwei Prüfungen für Fotos.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = 'private'::regnamespace
              or (p.pronamespace = 'public'::regnamespace and p.prosecdef
                  and pg_get_userbyid(p.proowner) = current_user
                  and 'search_path=private, pg_temp' = any (p.proconfig)) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f::text !~ '^private\.' then
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
end $$;
grant execute on function private.is_member(text), private.is_creator(text) to authenticated;

---------------------------------------------------------------- Rechnungsfotos

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('rechnungen', 'rechnungen', false, 2097152, '{image/jpeg}');

-- Ablage: <Gruppe>/<Zufallsname>.jpg
create policy "Fotos der eigenen Gruppen ansehen" on storage.objects for select to authenticated
  using (bucket_id = 'rechnungen' and private.is_member((storage.foldername(name))[1]));
create policy "Fotos in eigene Gruppen legen" on storage.objects for insert to authenticated
  with check (bucket_id = 'rechnungen' and private.is_member((storage.foldername(name))[1]));
create policy "Eigene Fotos oder die der eigenen Gruppe löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'rechnungen' and private.is_member((storage.foldername(name))[1])
    and (owner_id = auth.uid()::text or private.is_creator((storage.foldername(name))[1])));
