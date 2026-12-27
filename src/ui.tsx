import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import qrcode from 'qrcode-generator'
import { loadPhoto, call } from './api'
import { epcText, eur, paypalUrl, plain, showIban, type Profile } from './lib'

export const Amt = ({ c }: { c: number }) => <span className={'amt' + (c < 0 ? ' neg' : '')}>{eur(c)}</span>

export const Av = ({ name }: { name: string }) => <i className="av" aria-hidden="true">{name.match(/^\d+/)?.[0] ?? [...name][0]?.toUpperCase()}</i>

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  // Nach der ersten Eingabe schließt ein Tippen daneben nicht mehr, sonst ist alles weg
  const typed = useRef(false)
  useEffect(() => {
    ref.current?.showModal()
    ref.current?.querySelector<HTMLElement>('[data-first]')?.focus()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onInput={() => { typed.current = true }}
      onClick={(e) => e.target === ref.current && e.detail > 0 && !typed.current && ref.current.close()}>
      <div className="sheet">
        <div className="bar"><h2>{title}</h2><button type="button" className="x" aria-label="Schließen" onClick={() => ref.current?.close()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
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

export function Password({ label = 'Passwort', type: _, ...rest }: Partial<FieldProps> & Pick<FieldProps, 'value' | 'set'>) {
  const [seen, setSeen] = useState(false)
  return (
    <div className="pw">
      <Field label={label} type={seen ? 'text' : 'password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} {...rest} />
      <button type="button" aria-label={seen ? 'Passwort verbergen' : 'Passwort zeigen'} onClick={() => setSeen(!seen)}>{seen ? 'Verbergen' : 'Zeigen'}</button>
    </div>
  )
}

export function Copy({ text, children, main }: { text: string; children: string; main?: boolean }) {
  const [state, setState] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setState('Kopiert') } catch { setState('Bitte oben markieren') }
    setTimeout(() => setState(''), 2500)
  }
  return <button type="button" className={main ? 'pri' : 'sec'} onClick={copy}>{state || children}</button>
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
      <p className="note">Lies den QR-Code in deiner Banking-App ein, dann ist alles ausgefüllt. In George geht das auch mit dem gespeicherten Bild.</p>
      <div className="act">
        <button type="button" className="sec" onClick={save}>QR-Code speichern</button>
        <div className="two"><Copy text={p.iban}>IBAN kopieren</Copy><Copy text={plain(cents)}>Betrag kopieren</Copy></div>
        {p.paypal && <a className="sec btn" href={paypalUrl(p.paypal, cents)} target="_blank" rel="noopener noreferrer">Mit PayPal zahlen, {eur(cents)}</a>}
      </div>
    </>
  )
}

/** Der eigene Stand. Mit fill zeigt ein Balken, wie voll die Kasse ist. */
export function Stand({ label, cents, owes, fill, children }: { label: string; cents: number; owes: boolean; fill?: number; children: ReactNode }) {
  const text = eur(cents)
  return (
    <div className={'stand' + (owes ? ' owes' : '')}>
      <p>{label}</p>
      <strong style={{ fontSize: Math.min(56, 520 / text.length) }}>{text}</strong>
      <p>{children}</p>
      {fill !== undefined && <div className="level" aria-hidden="true"><i style={{ width: `${Math.min(1, fill) * 100}%` }} /></div>}
    </div>
  )
}

/** Das Zeichen der App: eine Strichliste mit fünf Strichen */
export const Mark = () => (
  <svg className="mark" viewBox="0 0 60 60" aria-hidden="true" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round">
    <rect width="60" height="60" rx="14" fill="#0b7a4b" stroke="none" />
    <path d="M18 17v26M26 17v26M34 17v26M42 17v26M12 37 48 23" />
  </svg>
)

const ICONS: Record<string, string> = {
  start: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM10 20v-6h4v6',
  rechnungen: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9.5 8h5M9.5 12h5',
  leute: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.5 2.7-6 6.5-6s6.5 2.5 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.200M18 14.5c2.200.8 3.5 2.800 3.5 5.5',
  neu: 'M12 5v14M5 12h14',
  konto: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 18.5c1-2 3.2-3 6-3s5 1 6 3',
  ende: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.3l2.800 2.7L16 9.5',
}
export const Icon = ({ name }: { name: string }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
