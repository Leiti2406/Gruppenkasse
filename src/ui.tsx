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
        <div className="bar"><h2>{title}</h2><button type="button" className="x" aria-label="Schließen" onClick={() => ref.current?.close()}>✕</button></div>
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

export const PotPic = ({ fill }: { fill: number }) => {
  const f = Math.max(0, Math.min(1, fill)), y = 118 - f * 68
  return (
    <svg viewBox="0 0 160 140" role="img" aria-label={`Topf, zu ${Math.round(f * 100)} Prozent gefüllt`}>
      <defs><clipPath id="c"><path d="M28 44h104v62a18 18 0 0 1-18 18H46a18 18 0 0 1-18-18z" /></clipPath></defs>
      <path d="M28 62H14a8 8 0 0 0 0 20h14M132 62h14a8 8 0 0 1 0 20h-14" fill="none" stroke="#fff" strokeWidth="8" />
      <g clipPath="url(#c)"><path fill="#f4f2ff" d="M20 40h120v90H20z" /><path fill="#ff6a4d" d={`M20 ${y}q30-9 60 0t60 0v90H20z`} /><path fill="#15172b" opacity=".13" d="M112 40h30v90h-30z" /></g>
      <rect x="22" y="37" width="116" height="10" rx="5" fill="#fff" />
      <g fill="#ffb09f" stroke="#ff6a4d" strokeWidth="3"><circle cx="66" cy="18" r="11" /><circle cx="94" cy="10" r="8" /></g>
    </svg>
  )
}
export const GrillPic = () => (
  <svg viewBox="0 0 160 140" role="img" aria-label="Kugelgrill mit Würsteln">
    <path d="M52 92 34 136M108 92l18 44M80 96v40" stroke="#c9cdf0" strokeWidth="6" strokeLinecap="round" />
    <path d="M20 58h120a60 48 0 0 1-120 0z" fill="#15172b" /><path d="M98 58h42a60 48 0 0 1-60 48q20-20 18-48z" fill="#000" opacity=".4" />
    <rect x="14" y="52" width="132" height="8" rx="4" fill="#fff" />
    <g fill="none" strokeLinecap="round">
      <path d="M34 42q18 8 38 0M84 42q18 8 38 0" stroke="#ff6a4d" strokeWidth="14" />
      <path d="M36 39q17 7 33 1M86 39q17 7 33 1" stroke="#ffb09f" strokeWidth="3" />
      <path d="M56 26q-7-8 0-15M104 26q-7-8 0-15" stroke="#fff" strokeWidth="4" opacity=".7" />
    </g>
  </svg>
)
export const BonPic = () => (
  <svg viewBox="0 0 160 140" role="img" aria-label="Rechnung">
    <path d="M44 8h72v116l-9-8-9 8-9-8-9 8-9-8-9 8-9-8-9 8z" fill="#fff" /><path d="M98 8h18v116l-9-8-9 8z" fill="#15172b" opacity=".12" />
    <path d="M56 30h34M56 46h44M56 62h28" stroke="#15172b" strokeWidth="5" strokeLinecap="round" /><path d="M56 88h48" stroke="#ff6a4d" strokeWidth="10" strokeLinecap="round" />
  </svg>
)
