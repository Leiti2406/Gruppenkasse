import { expect, test } from 'vitest'
import { dues, epcText, eur, inviteToken, parseEuro, paypalUrl, plan, validIban, type Group } from '../src/lib'

test('Beträge lesen und anzeigen', () => {
  expect(['84,50', '84.5', '1.234,50', '1.234', '12 €', '0,07'].map(parseEuro)).toEqual([8450, 8450, 123450, 123400, 1200, 7])
  for (const bad of ['', '-5', 'abc', '1,234', '1e3', '12345678']) expect(parseEuro(bad), bad).toBeNaN()
  expect(eur(-123450)).toBe('−1.234,50\u00a0€'.replace('1.234', (1234).toLocaleString('de-AT', { useGrouping: 'always' } as object)))
})

test('IBAN prüfen', () => {
  expect(validIban('AT61 1904 3002 3457 3201')).toBe(true)
  expect(validIban('de89370400440532013000')).toBe(true)
  for (const bad of ['', 'AT611904300234573202', 'AT61190430023457320']) expect(validIban(bad)).toBe(false)
})

test('QR-Inhalt nach EPC-Standard', () => {
  expect(epcText('Anna Müller', 'AT61 1904 3002 3457 3201', 3050, 'Grillerei 🍖\nLea').split('\n')).toEqual(
    ['BCD', '002', '1', 'SCT', '', 'Anna Müller', 'AT611904300234573201', 'EUR30.50', '', '', 'Grillerei Lea'])
  expect(paypalUrl('anna', 3050)).toBe('https://paypal.me/anna/30.50EUR')
})

test('Abrechnungsplan: nur Leute mit Konto sammeln, Kleinbeträge bleiben', () => {
  const m = (id: string, balance: number, joined = true) => ({ id, name: id, joined, declined_hub: false, want_payout: false, balance })
  const g = { min_payout: 100, hub: null, members: [m('a', 5000, false), m('b', 3000), m('c', -7950), m('d', -50)] } as unknown as Group
  const p = plan(g)
  expect([p.hub.id, p.debt.map((x) => x.id), p.credit.map((x) => x.id), p.rest.map((x) => x.id)]).toEqual(['b', ['c'], ['a'], ['d']])
})

test('Startseite: wem ich wie viel schulde', () => {
  const m = (id: string, balance: number) => ({ id, name: id, joined: true, declined_hub: false, want_payout: false, balance })
  const show = (x: object) => dues({ mode: 'ende', min_payout: 500, hub: null, me: 'a', title: 'G', payments: [], ...x } as unknown as Group)
    .map((d) => [d.dir, d.who, d.cents, !!d.draft, !!d.payable, !!d.sent])
  const debt = [m('a', -3000), m('b', 5000), m('c', -2000)]
  const pay = (member: string, amount: number) => ({ id: 'p', member, amount, kind: 'in', confirmed: false, created_at: '' })

  // vor dem Abrechnen vorläufig, danach zahlbar
  expect(show({ members: debt })).toEqual([['owe', 'b', 3000, true, false, false]])
  expect(show({ members: debt, hub: 'b' })).toEqual([['owe', 'b', 3000, false, true, false]])
  // schon überwiesen: nicht noch einmal zum Bezahlen anbieten
  expect(show({ members: debt, hub: 'b', payments: [pay('a', 3000)] })).toEqual([['owe', 'b', 3000, false, false, true]])
  // nach der Meldung kam noch etwas dazu: erst zahlbar, wenn die erste Zahlung bestätigt ist
  expect(show({ members: debt, hub: 'b', payments: [pay('a', 1000)] })).toEqual([['owe', 'b', 2000, false, false, false], ['owe', 'b', 1000, false, false, true]])
  // Sammelstelle: gemeldete Zahlungen zählen nicht noch einmal als offen
  expect(show({ me: 'b', hub: 'b', members: debt, payments: [pay('a', 3000)] })).toEqual([['get', 'c', 2000, false, false, false]])
  // Sammelstelle: bekommt von den einen, gibt an die anderen weiter
  expect(show({ hub: 'a', members: [m('a', 1000), m('b', 2000), m('c', -3000)] })).toEqual([['get', 'c', 3000, false, false, false], ['owe', 'b', 2000, false, false, false]])
  // viele Leute in einer Zeile, Kleinbeträge gar nicht
  expect(show({ hub: 'a', members: [m('a', 4100), ...['b', 'c', 'd', 'e'].map((x) => m(x, -1000)), m('f', -100)] })).toEqual([['get', '4 Leute', 4000, false, false, false]])
  expect(show({ members: [m('a', -100), m('b', 100)] })).toEqual([])
  // mit Kasse
  const kasse = { mode: 'kasse', hub: 'b', members: [m('a', -120), m('b', 900)] }
  expect(show(kasse)).toEqual([['owe', 'b', 120, false, true, false]])
  expect(show({ ...kasse, hub: null })).toEqual([['owe', 'Kasse', 120, false, false, false]])
  expect(show({ ...kasse, me: 'b' })).toEqual([['have', 'G', 900, false, false, false]])
})

test('Einladungslink aus eingefügtem Text lesen', () => {
  const token = 'a1'.repeat(32)
  expect(inviteToken(`Komm in die Gruppe: https://example.org/Gruppenkasse/#/einladung/${token} bis dann`)).toBe(token)
  for (const bad of ['', token, 'https://example.org/#/gruppe/abc']) expect(inviteToken(bad)).toBeNull()
})
