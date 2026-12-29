export type Member = { id: string; name: string; joined: boolean; declined_hub: boolean; want_payout: boolean; balance: number }
export type Expense = {
  id: string; title: string; descr: string; amount: number; paid_by: string | null; photo: string | null
  created_by: string | null; created_at: string; deleted: boolean; deleted_by: string | null
  shares: { member: string; amount: number }[]
}
export type Payment = { id: string; member: string; kind: 'in' | 'out'; amount: number; confirmed: boolean; created_at: string }
export type Group = {
  id: string; title: string; mode: 'ende' | 'kasse'; min_payout: number; invite_token: string
  created_by: string | null; hub: string | null; asked: string | null; me: string; cash: number
  members: Member[]; expenses: Expense[]; payments: Payment[]
}
export type GroupRef = { id: string; title: string; mode: 'ende' | 'kasse' }
export type Profile = { name: string; iban: string; paypal: string | null }

export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

export const plain = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
export const eur = (cents: number) =>
  (cents / 100).toLocaleString('de-AT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions)
    .replace('-', '−') + '\u00a0€'

/** "1.234,50" oder "84.5" in Cent, sonst NaN */
export function parseEuro(input: string): number {
  let s = input.trim().replace(/[€\s]/g, '')
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  return /^\d{1,6}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN
}

/** Findet den Einladungscode in einem eingefügten Link oder Text */
export const inviteToken = (text: string) => text.match(/#\/einladung\/([0-9a-f]{20,})/)?.[1] ?? null

export const cleanIban = (s: string) => s.replace(/\s/g, '').toUpperCase()
export const showIban = (s: string) => s.replace(/(.{4})(?=.)/g, '$1 ')
export function validIban(input: string): boolean {
  const s = cleanIban(input)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false
  if ((s.startsWith('AT') && s.length !== 20) || (s.startsWith('DE') && s.length !== 22)) return false
  if (['00', '01', '99'].includes(s.slice(2, 4))) return false
  let n = 0
  for (const c of s.slice(4) + s.slice(0, 4)) {
    const v = parseInt(c, 36)
    n = (n * (v > 9 ? 100 : 10) + v) % 97
  }
  return n === 1
}

/** Inhalt eines SEPA-QR-Codes (EPC069-12), den Banking-Apps als Überweisung öffnen */
export function epcText(name: string, iban: string, cents: number, reference: string): string {
  const text = (s: string, max: number) => [...s.replace(/[^\p{L}\p{N} .,:;'()+/?-]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('')
  return ['BCD', '002', '1', 'SCT', '', text(name, 70), cleanIban(iban), 'EUR' + (cents / 100).toFixed(2), '', '', text(reference, 140)].join('\n')
}

export const paypalUrl = (name: string, cents: number) =>
  `https://paypal.me/${encodeURIComponent(name)}/${(cents / 100).toFixed(2)}EUR`

/** Wer das Geld sammelt oder nach jetzigem Stand sammeln würde */
export const hubOf = (g: Group) =>
  g.members.find((m) => m.id === g.hub) ??
  g.members.filter((m) => m.joined).reduce((a, b) => (b.balance > a.balance ? b : a))

/** Teilt alle außer der Sammelstelle auf: muss zahlen, bekommt Geld, Kleinbetrag */
export function plan(g: Group) {
  const hub = hubOf(g)
  const others = g.members.filter((m) => m.id !== hub.id && m.balance !== 0)
  const limit = Math.max(1, g.min_payout)
  const debt = others.filter((m) => m.balance <= -limit)
  const credit = others.filter((m) => m.balance >= limit || (m.want_payout && m.balance > 0))
  return { hub, debt, credit, rest: others.filter((m) => !debt.includes(m) && !credit.includes(m)) }
}

export type Due = {
  dir: 'owe' | 'get' | 'have'; who: string; cents: number; note: string
  sent?: boolean // schon überwiesen, Bestätigung fehlt noch
  draft?: boolean // noch nicht abgerechnet, der Betrag kann sich ändern
  payable?: boolean
}

/** Wem ich in dieser Gruppe wie viel schulde und wer mir, höchstens eine Zeile pro Person */
export function dues(g: Group): Due[] {
  const me = g.members.find((m) => m.id === g.me)!
  const ende = g.mode === 'ende'
  const { hub, debt, credit } = plan(g)
  const limit = ende ? Math.max(1, g.min_payout) : 1
  const draft = ende && !g.hub
  const out: Due[] = []

  if (!ende && !g.hub) {
    if (me.balance < 0) out.push({ dir: 'owe', who: 'Kasse', cents: -me.balance, note: 'noch führt sie niemand' })
  } else if (hub.id !== me.id) {
    // Am Ende abrechnen: Erst wenn die gemeldete Zahlung bestätigt ist, geht die nächste
    const way = sum(g.payments.filter((p) => !p.confirmed && p.member === me.id).map((p) => p.amount))
    const need = Math.max(0, -me.balance - way)
    const note = ende ? '' : 'für die Kasse'
    if (need >= limit) out.push({ dir: 'owe', who: hub.name, cents: need, draft, ...(ende && way ? { note: 'nach der Bestätigung' } : { note, payable: !draft }) })
    if (way > 0) out.push({ dir: 'owe', who: hub.name, cents: way, note: 'wird noch bestätigt', sent: true })
    if (ende && credit.includes(me)) out.push({ dir: 'get', who: hub.name, cents: me.balance, note: '', draft })
  } else {
    if (!ende && me.balance < 0) out.push({ dir: 'owe', who: 'Kasse', cents: -me.balance, note: 'dein eigener Anteil' })
    // Gemeldete Zahlungen warten auf Bestätigung und zählen hier nicht noch einmal
    const told = (id: string) => sum(g.payments.filter((p) => !p.confirmed && p.member === id).map((p) => p.amount))
    out.push(...fold(debt.map((m) => ({ dir: 'get' as const, who: m.name, cents: -m.balance - told(m.id), note: ende ? '' : 'für die Kasse', draft })).filter((d) => d.cents >= limit)))
    if (ende) out.push(...fold(credit.map((m) => ({ dir: 'owe', who: m.name, cents: m.balance, note: 'zahlst du aus', draft }))))
  }
  if (!ende && me.balance > 0) out.push({ dir: 'have', who: g.title, cents: me.balance, note: '' })
  return out
}
/** Bei großen Gruppen eine Zeile statt zwanzig, die Namen stehen in der Gruppe */
const fold = (d: Due[]): Due[] =>
  d.length > 3 ? [{ ...d[0], who: `${d.length} Leute`, cents: sum(d.map((x) => x.cents)), note: d.every((x) => x.note === d[0].note) ? d[0].note : '' }] : d

/** Entspricht private.has_open() in der Datenbank */
export const hasOpen = (g: Group) =>
  g.payments.some((p) => !p.confirmed) || g.members.some((m) => m.id !== g.hub && Math.abs(m.balance) >= Math.max(1, g.min_payout))

/** Verkleinert ein Foto auf höchstens 1600 Pixel. Standortdaten gehen dabei verloren. */
export async function shrink(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    for (const [size, quality] of [[1600, 0.75], [1100, 0.6]]) {
      const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight))
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.naturalWidth * k))
      c.height = Math.max(1, Math.round(img.naturalHeight * k))
      const x = c.getContext('2d')!
      x.fillStyle = '#fff'
      x.fillRect(0, 0, c.width, c.height)
      x.drawImage(img, 0, 0, c.width, c.height)
      const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', quality))
      if (blob && blob.size < 2_000_000) return blob
    }
    throw new Error()
  } catch {
    throw new Error('Dieses Bild lässt sich nicht öffnen. Bitte ein anderes Foto nehmen.')
  } finally {
    URL.revokeObjectURL(url)
  }
}
