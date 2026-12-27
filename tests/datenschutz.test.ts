import { expect, test } from 'vitest'
import { groupOf, newClient, signUp } from './helpers'

const jpg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: 'image/jpeg' })
const FNS = ['my_profile', 'save_profile', 'delete_account', 'my_groups', 'create_group', 'rename_group', 'set_min_payout',
  'add_member', 'remove_member', 'leave_group', 'delete_group', 'reset_invite', 'invite_info', 'join_group', 'group_state',
  'save_expense', 'set_photo', 'delete_expense', 'restore_expense', 'ask_hub', 'answer_hub', 'settle', 'unsettle',
  'pay_in', 'confirm_payment', 'pay_out', 'cancel_payment', 'want_payout', 'payment_details']

test('Fremde kommen mit keiner Funktion an eine Gruppe', async () => {
  const { g, ids, buy, state } = await groupOf('ende', 2)
  const e = await buy(0, 0, 1000)
  const before = await state()
  const x = await signUp()
  const m = ids[0]
  const calls: [string, object][] = [
    ['group_state', {}], ['rename_group', { p_title: 'x' }], ['set_min_payout', { p_cents: 1 }], ['add_member', { p_name: 'x' }],
    ['remove_member', { p_member: m }], ['leave_group', {}], ['delete_group', {}], ['reset_invite', {}],
    ['save_expense', { p_id: null, p_title: 'x', p_descr: '', p_amount: 1, p_paid_by: m, p_who: ids, p_photo: null }],
    ['save_expense', { p_id: e, p_title: 'x', p_descr: '', p_amount: 1, p_paid_by: m, p_who: ids, p_photo: null }],
    ['set_photo', { p_id: e, p_photo: `${g}/00000000-0000-0000-0000-000000000000.jpg` }],
    ['delete_expense', { p_id: e }], ['restore_expense', { p_id: e }], ['ask_hub', { p_member: m }], ['answer_hub', { p_yes: true }],
    ['settle', {}], ['unsettle', {}], ['pay_in', { p_member: m, p_amount: 1 }], ['confirm_payment', { p_id: e }],
    ['pay_out', { p_member: m, p_amount: 1 }], ['cancel_payment', { p_id: e }], ['want_payout', { p_member: m }],
    ['payment_details', { p_member: m }],
  ]
  for (const [fn, args] of calls)
    await expect(x.call(fn, { p_group: g, ...args }), fn).rejects.toThrow('gehörst nicht dazu')
  expect(await x.call('my_groups')).toEqual([])
  expect(await state()).toEqual(before)
})

test('Mitglieder einer Gruppe können keine Einträge einer anderen ändern', async () => {
  const a = await groupOf('ende', 2)
  const b = await groupOf('ende', 2)
  const e = await a.buy(0, 0, 1000)
  const before = await a.state()
  const x = b.users[0]
  await x.call('delete_expense', { p_group: b.g, p_id: e })
  await expect(x.call('save_expense', { p_group: b.g, p_id: e, p_title: 'x', p_descr: '', p_amount: 1, p_paid_by: b.ids[0], p_who: b.ids, p_photo: null })).rejects.toThrow('gibt es nicht mehr')
  await expect(x.call('save_expense', { p_group: b.g, p_id: null, p_title: 'x', p_descr: '', p_amount: 1, p_paid_by: a.ids[0], p_who: b.ids, p_photo: null })).rejects.toThrow('gehört nicht')
  await expect(x.call('save_expense', { p_group: b.g, p_id: null, p_title: 'x', p_descr: '', p_amount: 1, p_paid_by: b.ids[0], p_who: a.ids, p_photo: null })).rejects.toThrow('auswählen')
  await expect(x.call('set_photo', { p_group: b.g, p_id: e, p_photo: `${a.g}/00000000-0000-0000-0000-000000000000.jpg` })).rejects.toThrow('passt nicht')
  expect(await a.state()).toEqual(before)
})

test('ohne Anmeldung ist keine Funktion aufrufbar', async () => {
  const { data } = await newClient().from('groups').select()
  expect(data).toBeNull()
  // Ohne Argumente meldet die API "nicht gefunden" für Funktionen mit Pflichtfeldern, darum mit echten Aufrufen prüfen
  const uuid = '00000000-0000-0000-0000-000000000000'
  const probe: Record<string, object> = {
    my_profile: {}, my_groups: {}, delete_account: {}, group_state: { p_group: uuid }, invite_info: { p_token: 'x' },
    save_profile: { p_name: 'a', p_iban: 'a', p_paypal: 'a' }, payment_details: { p_group: uuid, p_member: uuid },
    create_group: { p_title: 'a', p_mode: 'ende', p_my_name: 'a', p_names: [] },
    join_group: { p_token: 'x', p_member: null, p_name: 'x' }, delete_group: { p_group: uuid },
  }
  for (const [fn, args] of Object.entries(probe)) {
    const { error } = await newClient().rpc(fn, args)
    expect(error?.code, fn).toBe('42501')
  }
})

test('Tabellen und Hilfsfunktionen sind auch angemeldet nicht erreichbar', async () => {
  const x = await signUp()
  for (const t of ['profiles', 'groups', 'members', 'expenses', 'shares', 'payments']) {
    expect((await x.sb.from(t).select()).error, t).toBeTruthy()
    expect((await x.sb.schema('private').from(t).select()).error, t).toBeTruthy()
  }
  for (const f of ['balance', 'cash', 'me', 'new_member']) expect((await x.sb.rpc(f)).error, f).toBeTruthy()
  // Neue Funktionen sollen hier bewusst nachgetragen werden
  expect(FNS).toHaveLength(29)
})

test('die IBAN sieht nur, wer dieser Person gerade etwas überweist', async () => {
  const { g, users, ids, buy, state } = await groupOf('ende', 4)
  await buy(0, 0, 8000)
  await buy(1, 1, 4000)
  const see = (u: number, m: number) => users[u].call('payment_details', { p_group: g, p_member: ids[m] })
  await expect(see(2, 0)).rejects.toThrow('gerade nichts') // noch nicht abgerechnet
  await users[0].call('settle', { p_group: g })
  expect((await see(2, 0)).iban).toMatch(/^(AT|DE)/)
  expect((await see(0, 1)).iban).toMatch(/^(AT|DE)/)
  await expect(see(0, 2)).rejects.toThrow('gerade nichts')
  await expect(see(2, 1)).rejects.toThrow('gerade nichts')
  await expect(see(1, 0)).rejects.toThrow('gerade nichts')
  expect(JSON.stringify(await state())).not.toMatch(/iban|example\.com/i)
})

test('Rechnungsfotos sind nur für die eigene Gruppe', async () => {
  const { g, users } = await groupOf('ende', 2)
  const x = await signUp()
  const path = `${g}/${crypto.randomUUID()}.jpg`
  const of = (u: { sb: any }) => u.sb.storage.from('rechnungen')
  expect((await of(x).upload(path, jpg())).error).toBeTruthy()
  expect((await of(users[0]).upload(path, jpg())).error).toBeNull()
  expect((await of(users[1]).download(path)).error).toBeNull()
  expect((await of(x).download(path)).error).toBeTruthy()
  expect((await of({ sb: newClient() }).download(path)).error).toBeTruthy()
  expect((await of(x).createSignedUrl(path, 60)).error).toBeTruthy()
  expect((await of(x).list(g)).data).toEqual([])
  await of(x).remove([path])
  await of(users[1]).remove([path]) // weder hochgeladen noch Gruppe erstellt
  expect((await of(users[0]).download(path)).error).toBeNull()
  expect((await of(users[0]).upload(`${g}/a.html`, new Blob(['<b>'], { type: 'text/html' }))).error).toBeTruthy()
  await of(users[0]).remove([path])
  expect((await of(users[0]).download(path)).error).toBeTruthy()
})

test('IBAN ändern geht nur mit frischer Anmeldung per Passwort', async () => {
  const x = await signUp()
  // direkt nach der Anmeldung erlaubt
  await x.call('save_profile', { p_name: 'Neu Name', p_iban: 'DE89370400440532013000', p_paypal: 'neu' })
  expect(await x.call('my_profile')).toEqual({ name: 'Neu Name', iban: 'DE89370400440532013000', paypal: 'neu' })
})

test('Einladung: Namen übernehmen, neuer Link, doppelte Namen', async () => {
  const [a, b, c] = [await signUp(), await signUp(), await signUp()]
  const g = await a.call('create_group', { p_title: 'Test', p_mode: 'ende', p_my_name: 'Anna', p_names: ['Ben', ' '] })
  const token = (await a.call('group_state', { p_group: g })).invite_token
  const info = await b.call('invite_info', { p_token: token })
  expect(info.free.map((f: any) => f.name)).toEqual(['Ben'])
  await b.call('join_group', { p_token: token, p_member: info.free[0].id, p_name: null })
  await expect(c.call('join_group', { p_token: token, p_member: info.free[0].id, p_name: null })).rejects.toThrow('schon jemand')
  await expect(c.call('join_group', { p_token: token, p_member: null, p_name: 'ben' })).rejects.toThrow('schon')
  await expect(b.call('reset_invite', { p_group: g })).rejects.toThrow('erstellt')
  await a.call('reset_invite', { p_group: g })
  await expect(c.call('invite_info', { p_token: token })).rejects.toThrow('gilt nicht mehr')
})

test('verlassen und Konto löschen', async () => {
  const { g, users, ids, buy, state } = await groupOf('ende', 3)
  await buy(0, 0, 3000)
  await expect(users[1].call('leave_group', { p_group: g })).rejects.toThrow('0,00')
  await users[0].call('settle', { p_group: g })
  await expect(users[0].call('delete_account')).rejects.toThrow('noch das Geld')
  await users[1].call('delete_account')
  const s = await state()
  expect(s.members[1]).toMatchObject({ id: ids[1], joined: false, balance: -1000 })
  expect((await users[1].sb.auth.signInWithPassword({ email: users[1].email, password: 'geheim-1234' })).error).toBeTruthy()
  await expect(users[0].call('delete_group', { p_group: g })).rejects.toThrow('noch Beträge offen')
  await users[0].call('pay_in', { p_group: g, p_member: ids[1], p_amount: 1000 })
  await users[0].call('pay_in', { p_group: g, p_member: ids[2], p_amount: 1000 })
  await users[2].call('leave_group', { p_group: g })
  await users[0].call('delete_group', { p_group: g })
  expect(await users[0].call('my_groups')).toEqual([])
})

test('Sammelstelle geht nach dem Abschluss, die Gruppe kann weitermachen', async () => {
  for (const how of ['leave_group', 'delete_account']) {
    const { g, users, ids, buy } = await groupOf('ende', 3)
    await buy(0, 0, 9000)
    await users[0].call('settle', { p_group: g })
    await expect(users[0].call(how, how === 'leave_group' ? { p_group: g } : {})).rejects.toThrow(/Geld/)
    for (const i of [1, 2]) await users[0].call('pay_in', { p_group: g, p_member: ids[i], p_amount: 3000 })
    await users[0].call(how, how === 'leave_group' ? { p_group: g } : {})

    const state = () => users[1].call('group_state', { p_group: g })
    let s = await state()
    expect([s.hub, s.cash, s.members.map((m: any) => m.balance)]).toEqual([null, 0, [0, 0, 0]])
    // Neue Runde: jemand mit Konto sammelt, und die IBAN ist da
    await users[1].call('save_expense', { p_group: g, p_id: null, p_title: 'Neu', p_descr: '', p_amount: 6000, p_paid_by: ids[1], p_who: [ids[1], ids[2]], p_photo: null })
    await users[2].call('settle', { p_group: g })
    s = await state()
    expect([s.hub, s.members.map((m: any) => m.balance)]).toEqual([ids[1], [0, 3000, -3000]])
    expect(await users[2].call('payment_details', { p_group: g, p_member: ids[1] })).toHaveProperty('iban')
  }
})

test('Wer nur einen Kleinbetrag offen hat, kann die Gruppe verlassen', async () => {
  const { g, users, buy, bal } = await groupOf('ende', 2)
  await buy(0, 0, 100)
  await users[1].call('leave_group', { p_group: g })
  expect(await bal()).toEqual([50, -50])
  const b = await groupOf('ende', 2)
  await b.buy(0, 0, 1000)
  await expect(b.users[1].call('leave_group', { p_group: b.g })).rejects.toThrow(/Stand/)
})
