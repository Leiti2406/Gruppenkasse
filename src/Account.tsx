import { useEffect, useState } from 'react'
import { call, check, removeGroupPhotos, supabase } from './api'
import { cleanIban, hasOpen, showIban, validIban, type Group, type GroupRef, type Profile } from './lib'
import { isNative, lockName, lockOn, remindOn, setLock, setRemind, webUrl } from './native'
import { Field, Form, Mark, Password, Sheet } from './ui'

/** Zahlungsdaten aus der Registrierung. Sie werden gespeichert, sobald die Anmeldung steht. */
export const pending: { profile: Profile | null } = { profile: null }
export const saveProfile = (p: Profile) => call('save_profile', { p_name: p.name, p_iban: p.iban, p_paypal: p.paypal })

const emptyProfile: Profile = { name: '', iban: '', paypal: '' }
function ProfileFields({ v, set }: { v: Profile; set: (p: Profile) => void }) {
  return (
    <>
      <Field label="Vor- und Nachname" hint="So, wie er auf deinem Konto steht" value={v.name} set={(name) => set({ ...v, name })} autoComplete="name" maxLength={70} />
      <Field label="IBAN" hint="Sichtbar nur für die Person, die dir gerade etwas überweist" value={v.iban} set={(iban) => set({ ...v, iban })} onBlur={() => set({ ...v, iban: showIban(cleanIban(v.iban)) })} autoComplete="off" autoCapitalize="characters" placeholder="AT…" maxLength={42} />
      <Field label="PayPal.Me-Name (freiwillig)" hint="Der Teil nach paypal.me/" value={v.paypal ?? ''} set={(paypal) => set({ ...v, paypal })} autoComplete="off" autoCapitalize="none" maxLength={20} />
    </>
  )
}
const checkProfile = (p: Profile) => {
  if (p.name.trim().length < 2) throw new Error('Bitte gib deinen Vor- und Nachnamen ein.')
  if (!validIban(p.iban)) throw new Error('Diese IBAN stimmt nicht. Bitte prüfe sie noch einmal.')
  if (!/^[A-Za-z0-9]{0,20}$/.test((p.paypal ?? '').trim())) throw new Error('Der PayPal.Me-Name darf nur Buchstaben und Ziffern enthalten.')
}

export function SignIn({ invited }: { invited: boolean }) {
  const [view, setView] = useState<'in' | 'up' | 'forgot' | 'mail'>(invited ? 'up' : 'in')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [p, setP] = useState(emptyProfile)
  const mail = <Field label="E-Mail" type="email" inputMode="email" autoComplete="email" value={email} set={setEmail} />
  const to = (v: typeof view, text: string) => <button type="button" className="sec" onClick={() => setView(v)}>{text}</button>

  const signIn = async () => { check(await supabase.auth.signInWithPassword({ email: email.trim(), password: pw })) }
  const signUp = async () => {
    checkProfile(p)
    if (!email.includes('@')) throw new Error('Diese E-Mail-Adresse stimmt nicht.')
    if (pw.length < 8) throw new Error('Bitte nimm ein Passwort mit mindestens 8 Zeichen.')
    pending.profile = p
    try {
      const d = check(await supabase.auth.signUp({ email: email.trim(), password: pw, options: { emailRedirectTo: webUrl + location.hash } }))
      if (!d.session) setView('mail')
    } catch (e) { pending.profile = null; throw e }
  }
  const forgot = async () => {
    check(await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: webUrl }))
    setView('mail')
  }

  return (
    <main className="page">
      <header className="top"><Mark /><h1>Gruppenkasse</h1><p>{invited ? 'Du wurdest in eine Gruppe eingeladen. Erstelle ein Konto oder melde dich an, um beizutreten.' : 'Gemeinsam zahlen, einmal abrechnen.'}</p></header>
      <div className="pad">
        {view === 'in' && <><h2>Anmelden</h2>
          <Form key="in" submit={signIn} label="Anmelden" more={<>{to('up', 'Neues Konto erstellen')}{to('forgot', 'Passwort vergessen')}</>}>
            {mail}<Password autoComplete="current-password" value={pw} set={setPw} />
          </Form></>}
        {view === 'up' && <><h2>Konto erstellen</h2>
          <Form key="up" submit={signUp} label="Konto erstellen" more={to('in', 'Ich habe schon ein Konto')}>
            {mail}<Password hint="Mindestens 8 Zeichen" autoComplete="new-password" value={pw} set={setPw} />
            <h2>Für Überweisungen</h2>
            <ProfileFields v={p} set={setP} />
            <p className="note">Die App rechnet nur mit. Überweisungen gibst du immer selbst in deiner Bank frei.</p>
          </Form></>}
        {view === 'forgot' && <><h2>Passwort vergessen</h2><p>Du bekommst einen Link, mit dem du ein neues Passwort wählst.</p>
          <Form key="fo" submit={forgot} label="Link schicken" more={to('in', 'Zurück')}>{mail}</Form></>}
        {view === 'mail' && <><h2>Sieh in deine E-Mails</h2><p>Wir haben einen Link an {email} geschickt. Schau auch im Spam-Ordner nach.</p><div className="act">{to('in', 'Zur Anmeldung')}</div></>}
      </div>
    </main>
  )
}

export function CompleteProfile({ done }: { done: () => Promise<unknown> }) {
  const [p, setP] = useState(pending.profile ?? emptyProfile)
  return (
    <main className="page">
      <header className="top"><Mark /><h1>Fast fertig</h1><p>Damit andere dir Geld überweisen können, fehlen noch deine Zahlungsdaten.</p></header>
      <div className="pad"><Form submit={async () => { checkProfile(p); await saveProfile(p); pending.profile = null; await done() }} label="Speichern"
        more={<button type="button" className="sec" onClick={() => supabase.auth.signOut()}>Abmelden</button>}><ProfileFields v={p} set={setP} /></Form></div>
    </main>
  )
}

export function NewPassword({ done }: { done: () => void }) {
  const [pw, setPw] = useState('')
  return (
    <main className="page"><header className="top"><Mark /><h1>Neues Passwort</h1></header>
      <div className="pad"><Form label="Speichern" submit={async () => { check(await supabase.auth.updateUser({ password: pw })); done() }}>
        <Password label="Neues Passwort" hint="Mindestens 8 Zeichen" autoComplete="new-password" value={pw} set={setPw} />
      </Form></div></main>
  )
}

/** Nur in der Store-App: Sperre und Erinnerung für dieses Handy */
function PhoneSettings() {
  const [how, setHow] = useState<string | null>(null)
  const [lock, setLockOn] = useState(lockOn)
  const [remind, setRemindOn] = useState(remindOn)
  const [err, setErr] = useState('')
  useEffect(() => { lockName().then(setHow, () => {}) }, [])
  const turn = async (set: (on: boolean) => Promise<boolean>, on: boolean, show: (on: boolean) => void, no: string) => {
    setErr('')
    if (await set(on).catch(() => false)) show(on)
    else setErr(no)
  }
  const item = (text: string, hint: string, on: boolean, flip: () => void) => (
    <button type="button" className="row" role="switch" aria-checked={on} onClick={flip}><span>{text}<small>{hint}</small></span><i className="switch" aria-hidden="true" /></button>
  )
  return <>
    <h2>Dieses Handy</h2>
    {(how || lock) && item('App-Sperre', `Öffnen nur mit ${how ?? 'Entsperren'}`, lock, () => turn(setLock, !lock, setLockOn, 'Die App-Sperre wurde nicht eingeschaltet.'))}
    {item('An Überweisungen erinnern', 'Nach 3 und 10 Tagen, solange etwas offen ist', remind, () => turn(setRemind, !remind, setRemindOn, 'Bitte erlaube Mitteilungen zuerst in den Einstellungen deines Handys.'))}
    <p className="err" role="alert">{err}</p>
  </>
}

export function AccountSheet({ email, profile, onClose, saved, groups }: { email: string; profile: Profile; onClose: () => void; saved: () => Promise<unknown>; groups: GroupRef[] }) {
  const [p, setP] = useState<Profile>({ ...profile, iban: showIban(profile.iban) })
  const [pw, setPw] = useState('')
  const [del, setDel] = useState(false)
  const again = async () => { check(await supabase.auth.signInWithPassword({ email, password: pw })) }
  const remove = async () => {
    await again()
    // Erst alles prüfen, dann löschen: Fotos kämen nach einem Abbruch nicht zurück
    const states = await Promise.all(groups.map((g) => call<Group>('group_state', { p_group: g.id })))
    const alone = (s: Group) => s.members.filter((m) => m.joined).length === 1
    const busy = states.find((s) => !alone(s) && s.hub === s.me && hasOpen(s))
    if (busy) throw new Error(`Du sammelst in „${busy.title}“ noch das Geld. Schließ dort zuerst die Abrechnung ab.`)
    for (const s of states.filter(alone)) await removeGroupPhotos(s.id)
    await call('delete_account')
    await supabase.auth.signOut({ scope: 'local' })
  }
  const changed = p.name.trim() !== profile.name || cleanIban(p.iban) !== profile.iban || (p.paypal ?? '').trim() !== (profile.paypal ?? '')
  const password = <Password label="Passwort zur Bestätigung" autoComplete="current-password" value={pw} set={setPw} />
  return (
    <Sheet title={del ? 'Konto löschen' : 'Dein Konto'} onClose={onClose}>
      {del
        ? <Form key="d" danger label="Konto endgültig löschen" submit={remove} more={<button type="button" className="sec" onClick={() => setDel(false)}>Zurück</button>}>
            <p>E-Mail, IBAN und PayPal-Name werden gelöscht. In Gruppen mit anderen bleiben dein Name und deine Einträge stehen, damit deren Abrechnung stimmt. Gruppen, in denen nur du bist, werden ganz gelöscht. Das lässt sich nicht rückgängig machen.</p>{password}
          </Form>
        : <><p className="mail">{email}</p><ProfileFields v={p} set={setP} />
            {changed && <Form key="p" label="Änderungen speichern" submit={async () => { checkProfile(p); await again(); await saveProfile(p); await saved() }}>{password}</Form>}
            {isNative && <PhoneSettings />}
            <div className="act"><button type="button" className="sec" onClick={() => supabase.auth.signOut({ scope: 'local' })}>Abmelden</button><button type="button" className="sec danger" onClick={() => setDel(true)}>Konto löschen</button></div></>}
    </Sheet>
  )
}
