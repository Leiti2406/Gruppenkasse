import { expect, test } from 'vitest'
import { epcText, eur, parseEuro, paypalUrl, plan, validIban, type Group } from '../src/lib'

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
