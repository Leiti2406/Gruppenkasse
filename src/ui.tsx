import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import qrcode from 'qrcode-generator'
import { loadPhoto, call } from './api'
import { epcText, eur, paypalUrl, plain, showIban, type Profile } from './lib'

export const Amt = ({ c }: { c: number }) => <span className={'amt' + (c < 0 ? ' neg' : '')}>{eur(c)}</span>

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onClick={(e) => e.target === ref.current && e.detail > 0 && ref.current.close()}>
      <div className="sheet">
        <div className="bar"><h2>{title}</h2><button type="button" className="x" aria-label="Schließen" onClick={() => ref.current?.close()}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 3l14 14M17 3 3 17" /></svg></button></div>
        {children}
      </div>
    </dialog>
  )
}

/** Formular, das Fehler anzeigt und doppeltes Abschicken verhindert */
export function Form({ submit, label, children, more }: { submit: () => Promise<unknown>; label: string; children?: ReactNode; more?: ReactNode }) {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const go = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setErr('')
    try { await submit() } catch (x) { if (alive.current) setErr((x as Error).message) }
    if (alive.current) setBusy(false)
  }
  return (
    <form onSubmit={go} noValidate>
      {children}
      <p className="err" role="alert">{err}</p>
      <div className="act"><button className="pri" disabled={busy}>{busy ? 'Moment …' : label}</button>{more}</div>
    </form>
  )
}

type FieldProps = { label: string; value: string; set: (v: string) => void; hint?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>
export const Field = ({ label, value, set, hint, ...rest }: FieldProps) => (
  <label className="f">{label}{hint && <small>{hint}</small>}
    <input value={value} onChange={(e) => set(e.target.value)} {...rest} />
  </label>
)

export function Copy({ text, children }: { text: string; children: string }) {
  const [state, setState] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setState('Kopiert') } catch { setState('Bitte oben markieren') }
    setTimeout(() => setState(''), 2500)
  }
  return <button type="button" className="sec" onClick={copy}>{state || children}</button>
}

export function Photo({ path }: { path: string }) {
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    let gone = false
    let made = ''
    setUrl(''); setErr('')
    loadPhoto(path).then((b) => { if (!gone) setUrl((made = URL.createObjectURL(b))) }, (e) => !gone && setErr(e.message))
    return () => { gone = true; if (made) URL.revokeObjectURL(made) }
  }, [path])
  if (err) return <p className="note">{err}</p>
  return url ? <img className="foto" src={url} alt="Foto der Rechnung" /> : <p className="note">Foto wird geladen …</p>
}

function drawQr(text: string): HTMLCanvasElement {
  qrcode.stringToBytes = (s: string) => [...new TextEncoder().encode(s)]
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  const n = q.getModuleCount(), cell = 10, pad = 4
  const c = document.createElement('canvas')
  c.width = c.height = (n + 2 * pad) * cell
  const x = c.getContext('2d')!
  x.fillStyle = '#fff'
  x.fillRect(0, 0, c.width, c.height)
  x.fillStyle = '#000'
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect((k + pad) * cell, (r + pad) * cell, cell, cell)
  return c
}

/** Empfängerdaten mit QR-Code. Die IBAN kommt erst hier vom Server, wenn sie wirklich gebraucht wird. */
export function PayTo({ group, member, cents, reference }: { group: string; member: string; cents: number; reference: string }) {
  const [p, setP] = useState<Profile | null>(null)
  const [err, setErr] = useState('')
  const [img, setImg] = useState('')
  useEffect(() => {
    setP(null); setErr('')
    let gone = false
    call<Profile>('payment_details', { p_group: group, p_member: member }).then(
      (d) => {
        if (gone) return
        setP(d)
        setImg(drawQr(epcText(d.name, d.iban, cents, reference)).toDataURL('image/png'))
      },
      (e) => !gone && setErr(e.message))
    return () => { gone = true }
  }, [group, member, cents, reference])
  if (err) return <p className="note">{err}</p>
  if (!p) return <p className="note">Zahlungsdaten werden geladen …</p>
  const save = async () => {
    const bytes = Uint8Array.from(atob(img.split(',')[1]), (c) => c.charCodeAt(0))
    const file = new File([bytes], 'ueberweisung.png', { type: 'image/png' })
    if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {})
    const a = document.createElement('a')
    a.href = img
    a.download = file.name
    a.click()
  }
  return (
    <>
      <img className="qr" src={img} alt={`QR-Code für eine Überweisung von ${eur(cents)} an ${p.name}`} />
      <p className="to">{p.name}<br /><span className="iban">{showIban(p.iban)}</span><br /><b>{eur(cents)}</b></p>
      <p>Speichere den QR-Code oder scanne ihn von einem anderen Gerät. In deiner Banking-App sind dann Empfänger, IBAN und Betrag ausgefüllt. In George kannst du auch das gespeicherte Bild einlesen.</p>
      <div className="act">
        <button type="button" className="sec" onClick={save}>QR-Code speichern</button>
        <div className="two"><Copy text={p.iban}>IBAN kopieren</Copy><Copy text={plain(cents)}>Betrag kopieren</Copy></div>
        {p.paypal && <a className="sec btn" href={paypalUrl(p.paypal, cents)} target="_blank" rel="noopener noreferrer">Mit PayPal zahlen, {eur(cents)}</a>}
      </div>
    </>
  )
}

/** Striche in Fünfergruppen, wie sie Kellner auf den Bierdeckel machen */
function Tally({ count, from, pause }: { count: number; from: number; pause: number }) {
  if (count > 50) return null
  return (
    <div className={'tally' + (count > 20 ? ' many' : '')} aria-hidden="true">
      {Array.from({ length: Math.ceil(count / 5) }, (_, k) => (
        <svg key={k} viewBox="0 0 34 28">
          {['M5 3 4 25', 'M13 2 12.5 26', 'M21 3 20.5 25', 'M29 2 28.5 26', 'M0 21 34 6'].slice(0, count - k * 5).map((d, j) => {
            const i = k * 5 + j
            return <path key={j} d={d} pathLength={1} className={i >= from ? 'fresh' : undefined} style={{ animationDelay: `${pause + Math.max(0, i - from) * 45}ms` }} />
          })}
        </svg>
      ))}
    </div>
  )
}

const drawn = new Map<string, number>()
/** Der eigene Stand als Bierdeckel, ein Strich pro Eintrag. Mit fill zeigt der Rand, wie voll die Kasse ist. */
export function Mat({ id, label, cents, owes, count, fill, children }: { id: string; label: string; cents: number; owes: boolean; count: number; fill?: number; children: ReactNode }) {
  // Nur beim ersten Öffnen landet der Deckel auf dem Tisch, danach kommen bloß neue Striche dazu
  const before = useRef(drawn.get(id)).current
  useEffect(() => { drawn.set(id, count) }, [id, count])
  const text = eur(cents)
  return (
    <div className={'mat' + (owes ? ' owes' : '') + (before === undefined ? ' lands' : '')}>
      <svg className="rim" viewBox="0 0 256 256" aria-hidden="true" fill="none" stroke="#0f3a28">
        {fill === undefined
          ? <><circle cx="128" cy="128" r="118" strokeWidth="5" /><circle cx="128" cy="128" r="111" strokeWidth="1.5" /></>
          : <><circle cx="128" cy="128" r="115" strokeWidth="11" opacity=".16" />
              {fill > 0 && <circle cx="128" cy="128" r="115" strokeWidth="11" pathLength={1} strokeDasharray={`${Math.min(1, fill)} 1`} transform="rotate(-90 128 128)" />}</>}
      </svg>
      <p>{label}</p>
      <strong style={{ fontSize: Math.min(72, 490 / text.length) }}>{text}</strong>
      <Tally count={count} from={before ?? 0} pause={before === undefined ? 350 : 0} />
      <p>{children}</p>
    </div>
  )
}

/** Das Zeichen der App: ein Deckel mit fünf Strichen */
export const Mark = () => (
  <svg className="mark" viewBox="0 0 256 256" aria-hidden="true" fill="none">
    <circle cx="128" cy="128" r="126" fill="#fffef8" /><circle cx="128" cy="128" r="113" stroke="#0f3a28" strokeWidth="6" />
    <path d="M83 82l-3 92M113 80l-1 96M143 82l-1 92M173 80l-2 96M62 156 194 100" stroke="#0f3a28" strokeWidth="11" strokeLinecap="round" />
  </svg>
)
