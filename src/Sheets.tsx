import { useEffect, useMemo, useState } from 'react'
import { call, removePhotos, uploadPhoto } from './api'
import { eur, inviteToken, parseEuro, plain, shrink, type Expense, type Group } from './lib'
import { canShare, share, webUrl } from './native'
import { Ask, Av, Copy, Field, Form, Photo, Sheet } from './ui'

export type Act = (fn: string, args: object, done: string) => Promise<void>

export function NewGroupSheet({ myName, onClose, done, join }: { myName: string; onClose: () => void; done: (id: string) => Promise<void>; join?: () => void }) {
  const [title, setTitle] = useState('')
  const [mode, setMode] = useState<'ende' | 'kasse'>('ende')
  const [me, setMe] = useState(myName)
  const [names, setNames] = useState('')
  const submit = async () =>
    done(await call<string>('create_group', { p_title: title, p_mode: mode, p_my_name: me, p_names: names.split(/[,\n]/) }))
  return (
    <Sheet title="Neue Gruppe" onClose={onClose}>
      <Form submit={submit} label="Gruppe anlegen" more={join && <button type="button" className="sec" onClick={join}>Einer Gruppe beitreten</button>}>
        <Field label="Name der Gruppe" value={title} set={setTitle} maxLength={40} autoComplete="off" placeholder="z. B. Urlaub Kroatien" data-first />
        <fieldset className="kind"><legend>Wie wird abgerechnet?</legend>
          <label><input type="radio" name="mode" checked={mode === 'ende'} onChange={() => setMode('ende')} /><span><b>Am Ende abrechnen</b>Niemand zahlt im Voraus. Wer etwas kauft, trägt es ein.</span></label>
          <label><input type="radio" name="mode" checked={mode === 'kasse'} onChange={() => setMode('kasse')} /><span><b>Mit Kasse</b>Alle zahlen im Voraus ein, bezahlt wird aus dem Topf.</span></label>
        </fieldset>
        <Field label="Dein Name in der Gruppe" value={me} set={setMe} maxLength={30} autoComplete="off" />
        <Field label="Wer ist noch dabei? (freiwillig)" hint="Namen mit Komma trennen. Beitreten können alle danach per Link." value={names} set={setNames} maxLength={1500} autoComplete="off" placeholder="Lisa, Max, Eva" />
      </Form>
    </Sheet>
  )
}

/** In der Store-App öffnen Einladungslinks den Browser, darum lassen sie sich hier einfügen */
export function JoinSheet({ onClose, join }: { onClose: () => void; join: (token: string) => void }) {
  const [link, setLink] = useState('')
  const submit = async () => {
    const token = inviteToken(link)
    if (!token) throw new Error('Das ist kein Einladungslink. Bitte kopiere den ganzen Link.')
    join(token)
  }
  return (
    <Sheet title="Gruppe beitreten" onClose={onClose}>
      <Form submit={submit} label="Weiter">
        <Field label="Einladungslink" hint="Kopiere den Link, den du bekommen hast, und füge ihn hier ein" value={link} set={setLink} autoComplete="off" autoCapitalize="none" data-first />
      </Form>
    </Sheet>
  )
}

export function InviteSheet({ g, act, onClose }: { g: Group; act: Act; onClose: () => void }) {
  const url = `${webUrl}#/einladung/${g.invite_token}`
  const [sure, setSure] = useState(false)
  const send = () => share(g.title, `Komm in die Gruppe „${g.title}“ in der Gruppenkasse:`, url)
  return (
    <Sheet title="Leute einladen" onClose={onClose}>
      <p>Schick diesen Link in eure Chatgruppe. Wer ihn öffnet, erstellt ein Konto und tritt „{g.title}“ bei.</p>
      <p className="note link">{url}</p>
      <div className="act">
        {canShare && <button className="pri" onClick={send}>Link teilen</button>}
        <Copy text={url} main={!canShare}>Link kopieren</Copy>
        {g.created_by === g.me && <button className="sec" onClick={() => setSure(true)}>Neuen Link erstellen</button>}
      </div>
      <p className="note">Jeder mit diesem Link kann beitreten und sieht die Einträge der Gruppe.{g.created_by === g.me && ' Ein neuer Link macht den alten ungültig.'}</p>
      {sure && <Ask title="Neuen Link erstellen?" text="Der bisherige Link gilt dann nicht mehr." yes="Neuen Link erstellen" onNo={() => setSure(false)}
        onYes={() => { setSure(false); act('reset_invite', {}, 'Neuer Link erstellt, der alte gilt nicht mehr') }} />}
    </Sheet>
  )
}

const PickPhoto = ({ label, pick }: { label: string; pick: (f: File) => void }) => (
  <label className="scan"><input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f) }} /><span>{label}</span></label>
)

export function ExpenseForm({ g, old, onClose, done }: { g: Group; old?: Expense; onClose: () => void; done: (msg: string) => Promise<void> }) {
  const [title, setTitle] = useState(old?.title ?? '')
  const [descr, setDescr] = useState(old?.descr ?? '')
  const [amount, setAmount] = useState(old ? plain(old.amount) : '')
  const [by, setBy] = useState(old ? old.paid_by ?? '' : g.mode === 'kasse' && g.hub === g.me ? '' : g.me)
  const [who, setWho] = useState(() => new Set(old ? old.shares.map((s) => s.member) : g.members.map((m) => m.id)))
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [photoErr, setPhotoErr] = useState('')
  const preview = useMemo(() => photo && URL.createObjectURL(photo), [photo])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const pick = (f: File) => { setPhotoErr(''); shrink(f).then(setPhoto, (e) => setPhotoErr(e.message)) }
  const cents = parseEuro(amount)
  const word = g.mode === 'ende' ? 'Einkauf' : 'Rechnung'
  const hub = g.members.find((m) => m.id === g.hub)

  const submit = async () => {
    if (!title.trim()) throw new Error('Bitte angeben, was es ist.')
    if (!(cents > 0)) throw new Error('Bitte einen Betrag wie 84,50 eingeben.')
    if (!who.size) throw new Error('Bitte mindestens eine Person auswählen.')
    const path = photo ? await uploadPhoto(g.id, photo) : old?.photo ?? null
    try {
      await call('save_expense', { p_group: g.id, p_id: old?.id ?? null, p_title: title, p_descr: descr, p_amount: cents, p_paid_by: by || null, p_who: [...who], p_photo: path })
    } catch (e) {
      if (photo && path) await removePhotos([path])
      throw e
    }
    if (photo && old?.photo) await removePhotos([old.photo])
    await done(old ? 'Änderung gespeichert' : `${title.trim()} eingetragen`)
  }
  const toggle = (id: string) => setWho((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n })
  return (
    <Sheet title={old ? `${word} ändern` : `${word} eintragen`} onClose={onClose}>
      <Form submit={submit} label={old ? 'Speichern' : 'Eintragen'}>
        <Field label="Betrag in Euro" className="sum" data-first={old ? undefined : true} value={amount} set={setAmount} inputMode="decimal" autoComplete="off" placeholder="0,00" />
        <Field label="Was ist es?" value={title} set={setTitle} maxLength={40} autoComplete="off" placeholder={g.mode === 'ende' ? 'z. B. Salat und Brot' : 'z. B. Abendessen'} />
        <Field label="Beschreibung (freiwillig)" value={descr} set={setDescr} maxLength={120} autoComplete="off" placeholder="z. B. Pizza für alle, inkl. Trinkgeld" />
        {preview ? <img className="foto" data-unsaved src={preview} alt="Foto der Rechnung" /> : old?.photo && <Photo path={old.photo} />}
        <PickPhoto label={photo || old?.photo ? 'Anderes Foto nehmen' : 'Rechnung fotografieren'} pick={pick} />
        {photoErr && <p className="err" role="alert">{photoErr}</p>}
        <label className="f">Wer hat bezahlt?
          <select value={by} onChange={(e) => setBy(e.target.value)}>
            {g.mode === 'kasse' && hub && <option value="">Aus der Kasse ({hub.name})</option>}
            {g.members.map((m) => <option key={m.id} value={m.id}>{m.name} hat ausgelegt</option>)}
          </select>
        </label>
        <div className="bar"><b>Wer war dabei?</b><span className="lk"><button type="button" onClick={() => setWho(new Set(g.members.map((m) => m.id)))}>Alle</button><button type="button" onClick={() => setWho(new Set())}>Keine</button></span></div>
        <div className="chips">{g.members.map((m) => <label key={m.id}><input type="checkbox" checked={who.has(m.id)} onChange={() => toggle(m.id)} /><span>{m.name}</span></label>)}</div>
        <p>{!who.size ? 'Niemand ausgewählt' : cents > 0 ? `${who.size} Personen, je etwa ${eur(Math.round(cents / who.size))}` : `${who.size} Personen dabei`}</p>
      </Form>
    </Sheet>
  )
}

export function ExpenseSheet({ g, e, act, onClose, edit, reload }: { g: Group; e: Expense; act: Act; onClose: () => void; edit: () => void; reload: () => Promise<void> }) {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const name = (id: string | null) => g.members.find((m) => m.id === id)?.name ?? 'Jemand'
  const word = g.mode === 'ende' ? 'Einkauf' : 'Rechnung'
  const pick = async (f: File) => {
    setErr(''); setBusy(true)
    try {
      const path = await uploadPhoto(g.id, await shrink(f))
      try { await call('set_photo', { p_group: g.id, p_id: e.id, p_photo: path }) } catch (x) { await removePhotos([path]); throw x }
      if (e.photo) await removePhotos([e.photo])
      await reload()
    } catch (x) { setErr((x as Error).message) }
    setBusy(false)
  }
  return (
    <Sheet title={e.title} onClose={onClose}>
      {e.descr && <p style={{ overflowWrap: 'anywhere' }}>{e.descr}</p>}
      <p className="price">{eur(e.amount)}</p>
      <p className="note">{e.paid_by ? `${name(e.paid_by)} hat ausgelegt` : 'Aus der Kasse bezahlt'}, {new Date(e.created_at).toLocaleDateString('de-AT', { day: 'numeric', month: 'long', year: 'numeric' })}{e.created_by !== e.paid_by && `, eingetragen von ${name(e.created_by)}`}</p>
      {e.photo ? <Photo path={e.photo} /> : null}
      {!e.deleted && <PickPhoto label={busy ? 'Foto wird gespeichert …' : e.photo ? 'Foto ersetzen' : 'Rechnung fotografieren'} pick={pick} />}
      {err && <p className="err" role="alert">{err}</p>}
      <h2>Anteile</h2>
      {e.shares.map((s) => <div className="row" key={s.member}><Av name={name(s.member)} /><span>{name(s.member)}</span><span className="amt">{eur(s.amount)}</span></div>)}
      <div className="act">
        {e.deleted
          ? <button className="pri" onClick={async () => { await act('restore_expense', { p_id: e.id }, 'Eintrag wiederhergestellt'); onClose() }}>Wiederherstellen</button>
          : <><button className="sec" onClick={edit}>{word} ändern</button>
            <button className="sec danger" onClick={async () => { await act('delete_expense', { p_id: e.id }, 'Gelöscht. Unten in der Liste lässt sich der Eintrag wiederherstellen.'); onClose() }}>{word} löschen</button></>}
      </div>
    </Sheet>
  )
}
