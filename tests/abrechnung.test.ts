import { expect, test } from 'vitest'
import { groupOf, signUp, IBANS } from './helpers'

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

test('am Ende abrechnen: jeder zahlt oder bekommt genau einen Betrag', async () => {
  const { g, users, ids, bal, buy, state } = await groupOf('ende', 4)
  await buy(0, 0, 8000)
  await buy(1, 1, 4000)
  expect(await bal()).toEqual([5000, 1000, -3000, -3000])
  await expect(users[2].call('pay_in', { p_group: g, p_member: ids[2], p_amount: 3000 })).rejects.toThrow('Noch sammelt')
  await users[3].call('settle', { p_group: g })
  expect((await state()).hub).toBe(ids[0])

  await users[2].call('pay_in', { p_group: g, p_member: ids[2], p_amount: 3000 })
  expect((await bal())[2]).toBe(-3000) // zählt erst nach Bestätigung
  await expect(users[2].call('pay_in', { p_group: g, p_member: ids[2], p_amount: 3000 })).rejects.toThrow('schon gemeldet')
  const p = (await state()).payments[0].id
  await expect(users[2].call('confirm_payment', { p_group: g, p_id: p })).rejects.toThrow('wer das Geld sammelt')
  await users[0].call('confirm_payment', { p_group: g, p_id: p })
  await users[0].call('pay_in', { p_group: g, p_member: ids[3], p_amount: 3000 })
  await expect(users[1].call('pay_out', { p_group: g, p_member: ids[1], p_amount: 1000 })).rejects.toThrow('wer das Geld sammelt')
  await expect(users[0].call('pay_out', { p_group: g, p_member: ids[1], p_amount: 1001 })).rejects.toThrow('geändert')
  await users[0].call('pay_out', { p_group: g, p_member: ids[1], p_amount: 1000 })
  expect(await bal()).toEqual([0, 0, 0, 0])
  await expect(users[0].call('unsettle', { p_group: g })).rejects.toThrow('schon Geld')
})

test('Restcent gehen genau auf und wandern weiter', async () => {
  const { bal, buy, state } = await groupOf('ende', 3)
  for (let i = 0; i < 3; i++) await buy(0, 0, 1000)
  const s = await state()
  for (const e of s.expenses) expect(sum(e.shares.map((x: any) => x.amount))).toBe(1000)
  expect(await bal()).toEqual([2000, -1000, -1000])
})

test('Ändern, Löschen und Wiederherstellen', async () => {
  const { g, users, bal, buy, state } = await groupOf('ende', 3)
  const id = await buy(0, 0, 900)
  await buy(1, 1, 300, [0, 1], id)
  expect(await bal()).toEqual([-150, 150, 0])
  await users[2].call('delete_expense', { p_group: g, p_id: id })
  expect(await bal()).toEqual([0, 0, 0])
  expect((await state()).expenses[0].deleted).toBe(true)
  await users[2].call('restore_expense', { p_group: g, p_id: id })
  expect(await bal()).toEqual([-150, 150, 0])
})

test('mit Kasse: zuweisen, ablehnen, annehmen, einzahlen, auszahlen', async () => {
  const { g, users, ids, bal, buy, state } = await groupOf('kasse', 3)
  await expect(buy(0, null, 100)).rejects.toThrow('keine Kasse')
  await expect(users[1].call('ask_hub', { p_group: g, p_member: ids[1] })).rejects.toThrow('erstellt hat')
  await users[0].call('ask_hub', { p_group: g, p_member: ids[1] })
  await expect(users[2].call('answer_hub', { p_group: g, p_yes: true })).rejects.toThrow('gilt nicht')
  await users[1].call('answer_hub', { p_group: g, p_yes: false })
  expect((await state()).hub).toBeNull()
  await users[0].call('ask_hub', { p_group: g, p_member: ids[2] })
  await users[2].call('answer_hub', { p_group: g, p_yes: true })
  expect((await state()).hub).toBe(ids[2])

  for (let i = 0; i < 3; i++) await users[i].call('pay_in', { p_group: g, p_member: ids[i], p_amount: 5000 })
  for (const p of (await state()).payments) await users[2].call('confirm_payment', { p_group: g, p_id: p.id })
  await expect(buy(0, null, 15001)).rejects.toThrow('So viel Geld')
  await buy(0, null, 9000)
  await buy(1, 1, 600)
  const s = await state()
  expect(s.cash).toBe(6000)
  expect(sum(await bal())).toBe(6000)
  expect(await bal()).toEqual([1800, 2400, 1800])
  await users[2].call('pay_out', { p_group: g, p_member: ids[1], p_amount: 2400 })
  await users[2].call('pay_out', { p_group: g, p_member: ids[0], p_amount: 1800 })
  expect(await bal()).toEqual([0, 0, 1800])
  expect((await state()).cash).toBe(1800)
})

test('gleichzeitige Rechnungen überziehen die Kasse nicht', async () => {
  const { g, users, ids, buy, state } = await groupOf('kasse', 2)
  await users[0].call('ask_hub', { p_group: g, p_member: ids[0] })
  await users[0].call('pay_in', { p_group: g, p_member: ids[0], p_amount: 1000 })
  const r = await Promise.allSettled([buy(0, null, 700), buy(1, null, 700), buy(0, null, 700)])
  expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  expect((await state()).cash).toBe(300)
})

test('nur gültige IBANs werden angenommen', async () => {
  const u = await signUp(false)
  const save = (iban: string) => u.call('save_profile', { p_name: 'Eva Test', p_iban: iban, p_paypal: '' })
  for (const bad of ['', 'AT611904300234573202', 'AT61190430023457320', 'AT0099999100000000', 'hallo']) await expect(save(bad)).rejects.toThrow('IBAN')
  await save('at61 1904 3002 3457 3201')
  expect((await u.call('my_profile')).iban).toBe(IBANS[0])
})
