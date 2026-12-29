import type { Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AccountSheet, CompleteProfile, NewPassword, pending, saveProfile, SignIn } from './Account'
import { call, supabase } from './api'
import { GroupView } from './Group'
import { dues, type Group, type GroupRef, type Profile } from './lib'
import { Lock } from './Lock'
import { forgetDevice, isNative, planReminder } from './native'
import { Overview, type Jump } from './Overview'
import { InviteSheet, JoinSheet, NewGroupSheet } from './Sheets'
import { Field, Form, Icon, Mark } from './ui'

const inviteInUrl = () => location.hash.match(/^#\/einladung\/([0-9a-f]{20,})$/)?.[1] ?? null
const groupInUrl = () => location.hash.match(/^#\/gruppe\/([0-9a-f-]{36})$/)?.[1] ?? null
/** Von der Startseite in eine Gruppe führt ein Schritt, den die Zurück-Taste wieder zurückgeht */
const goTo = (id: string | null) => {
  if (id === groupInUrl() && !inviteInUrl()) return
  const to = id ? `#/gruppe/${id}` : location.pathname
  if (id && !groupInUrl() && !inviteInUrl()) history.pushState('vonStart', '', to)
  else if (!id && history.state === 'vonStart') history.back()
  else history.replaceState(history.state, '', to)
}

export function App() {
  const [session, setSession] = useState<Session | null | undefined>()
  const [reset, setReset] = useState(false)
  const [invite, setInvite] = useState(inviteInUrl)
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_OUT') forgetDevice().catch(() => {})
      if (event === 'PASSWORD_RECOVERY') setReset(true)
    })
    const hash = () => setInvite(inviteInUrl())
    addEventListener('hashchange', hash)
    return () => { data.subscription.unsubscribe(); removeEventListener('hashchange', hash) }
  }, [])
  if (session === undefined) return <main className="page"><header className="top"><Mark /><h1>Gruppenkasse</h1></header></main>
  if (reset) return <NewPassword done={() => setReset(false)} />
  if (!session) return <SignIn invited={!!invite} />
  return <Lock key={session.user.id}><Home email={session.user.email ?? ''} invite={invite} inviteDone={(g) => { goTo(g); setInvite(null) }} /></Lock>
}

function Home({ email, invite, inviteDone }: { email: string; invite: string | null; inviteDone: (g: string | null) => void }) {
  const [profile, setProfile] = useState<Profile | null | undefined>()
  const [groups, setGroups] = useState<GroupRef[] | null>(null)
  const [id, setId] = useState<string | null>(groupInUrl)
  const [g, setG] = useState<Group | null>(null)
  const [all, setAll] = useState<Group[]>([])
  const [jump, setJump] = useState<Jump>()
  const [sheet, setSheet] = useState<'' | 'account' | 'new' | 'invite' | 'join'>('')
  const [toast, setToast] = useState('')
  const [fail, setFail] = useState('')
  const timer = useRef(0)
  const busy = useRef(false)
  const current = useRef<string | null>(null)
  current.current = id

  // Die gewählte Gruppe soll in der Leiste sichtbar sein, auch wenn sie weiter rechts steht
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    strip.current?.scrollTo({ left: el ? el.offsetLeft - 10 : 0 })
  }, [id, g?.id])

  /** Meldungen gehen von selbst, Fehler bleiben, bis man sie bestätigt */
  const say = useCallback((t: string, stay = false) => {
    clearTimeout(timer.current)
    setToast(t)
    if (!stay) timer.current = window.setTimeout(() => setToast(''), 4500)
  }, [])

  const loadProfile = useCallback(async () => {
    if (pending.profile) {
      try { await saveProfile(pending.profile); pending.profile = null } catch { /* Formular zum Ergänzen erscheint */ }
    }
    setProfile(await call<Profile | null>('my_profile'))
  }, [])
  const loadGroups = useCallback(async () => {
    const list = await call<GroupRef[]>('my_groups')
    setGroups(list)
    setId((old) => (list.some((x) => x.id === old) ? old : null))
  }, [])
  /** Lädt die offene Gruppe neu, auf der Startseite alle */
  const loadGroup = useCallback(async () => {
    const want = current.current
    if (!want) return setAll(await Promise.all((groups ?? []).map((x) => call<Group>('group_state', { p_group: x.id }))))
    const s = await call<Group>('group_state', { p_group: want })
    if (current.current === want) setG(s)
  }, [groups])

  const start = useCallback(() => {
    setFail('')
    Promise.all([loadProfile(), loadGroups()]).catch((e) => setFail(e.message))
  }, [loadProfile, loadGroups])
  useEffect(start, [start])
  useEffect(() => {
    setG((old) => (old?.id === id ? old : null))
    if (!groups) return
    if (!invite) goTo(id)
    loadGroup().catch((e) => say(e.message, true))
  }, [id, groups, invite, loadGroup, say])

  useEffect(() => {
    const back = () => { if (!inviteInUrl()) { setSheet(''); setJump(undefined); setId(groupInUrl()) } }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [])

  // Erinnern, solange etwas zu überweisen ist. Der neueste Stand je Gruppe zählt.
  const seen = useRef(new Map<string, boolean>())
  const [open, setOpen] = useState<boolean>()
  useEffect(() => {
    for (const s of g ? [...all, g] : all) seen.current.set(s.id, dues(s).some((d) => d.payable))
    if (groups?.every((x) => seen.current.has(x.id))) setOpen(groups.some((x) => seen.current.get(x.id)))
  }, [all, g, groups])
  useEffect(() => { if (open !== undefined) planReminder(open).catch(() => {}) }, [open])

  // Andere tragen gleichzeitig ein, darum regelmäßig nachsehen, solange die App offen ist
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible' && !busy.current) loadGroup().catch(() => {}) }
    const t = setInterval(look, 20_000)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look) }
  }, [loadGroup])

  /** Führt eine Änderung aus, lädt neu und meldet das Ergebnis */
  const act = useCallback(async (fn: string, args: object, done: string) => {
    if (busy.current) return
    busy.current = true
    try {
      await call(fn, { p_group: current.current, ...args })
      say(done)
    } catch (e) { say((e as Error).message, true) }
    busy.current = false
    await loadGroup().catch(() => {})
  }, [loadGroup, say])

  if (fail) return <main className="page"><header className="top"><Mark /><h1>Gruppenkasse</h1></header><div className="pad"><p>{fail}</p><button className="pri" onClick={start}>Noch einmal versuchen</button></div></main>
  if (profile === undefined || !groups) return <main className="page"><header className="top"><Mark /><h1>Gruppenkasse</h1><p>Wird geladen …</p></header></main>
  if (!profile) return <CompleteProfile done={loadProfile} />

  const first = profile.name.split(' ')[0]
  if (invite)
    return <Join token={invite} myName={first} done={async (gid) => { if (gid) setId(gid); await loadGroups(); inviteDone(gid) }} />

  const show = (to: string | null, how?: Jump) => {
    setJump(how)
    setG(all.find((x) => x.id === to) ?? null)
    setId(to)
  }
  const states = groups.flatMap((x) => all.find((s) => s.id === x.id) ?? [])
  const head = (
    <div className="heads">
      {groups.length > 0 && <button className="grp" aria-pressed={!id} onClick={() => show(null)}>Alle</button>}
      <div className="grps" ref={strip}>
        {groups.map((x) => (
          <button key={x.id} className="grp" aria-pressed={x.id === id} onClick={() => x.id !== id && show(x.id)}>{x.title}</button>
        ))}
      </div>
      {groups.length > 0 && <button className="me" aria-label="Neue Gruppe" onClick={() => setSheet('new')}><Icon name="neu" /></button>}
      <button className="me" aria-label="Konto" onClick={() => setSheet('account')}><Icon name="konto" /></button>
    </div>
  )
  return (
    <>
      {id && g
        ? <GroupView key={g.id} g={g} jump={jump} home={() => show(null)} head={head} act={act} say={say} reload={loadGroup} reloadGroups={loadGroups} invite={() => setSheet('invite')} />
        : !id && groups.length > 0 && states.length === groups.length ? <Overview all={states} head={<header className="top">{head}</header>} open={show} />
        : <main id="main"><header className="top">{head}</header>
            <div className="pad">{id || groups.length ? <p>Wird geladen …</p> : <>
              <h2>Noch keine Gruppe</h2><p>Leg eine an und schick den anderen den Einladungslink. {isNative ? 'Wurdest du eingeladen, füge hier den Link ein.' : 'Wurdest du eingeladen, öffne einfach den Link, den du bekommen hast.'}</p>
              <button className="pri" onClick={() => setSheet('new')}>Gruppe anlegen</button>
              {isNative && <button className="sec" onClick={() => setSheet('join')}>Einladungslink einfügen</button>}</>}
            </div></main>}
      {toast && <div id="toast" role="status"><span>{toast}</span><button onClick={() => setToast('')}>OK</button></div>}
      {sheet === 'account' && <AccountSheet email={email} profile={profile} groups={groups} onClose={() => setSheet('')}
        saved={async () => { await loadProfile(); setSheet(''); say('Gespeichert') }} />}
      {sheet === 'join' && <JoinSheet onClose={() => setSheet('')} join={(token) => { setSheet(''); location.hash = `#/einladung/${token}` }} />}
      {sheet === 'new' && <NewGroupSheet myName={first} onClose={() => setSheet('')} join={isNative ? () => setSheet('join') : undefined}
        done={async (gid) => { setId(gid); await loadGroups(); setSheet('invite') }} />}
      {sheet === 'invite' && g && <InviteSheet g={g} act={act} onClose={() => setSheet('')} />}
    </>
  )
}

function Join({ token, myName, done }: { token: string; myName: string; done: (g: string | null) => Promise<void> }) {
  const [info, setInfo] = useState<{ group: string; title: string; member: boolean; free: { id: string; name: string }[] } | null>(null)
  const [err, setErr] = useState('')
  const [who, setWho] = useState('')
  const [name, setName] = useState(myName)
  const finish = useRef(done)
  useEffect(() => {
    call<NonNullable<typeof info>>('invite_info', { p_token: token }).then((i) => {
      if (i.member) return finish.current(i.group)
      setInfo(i)
      setWho(i.free.find((f) => f.name.toLowerCase() === myName.toLowerCase())?.id ?? (i.free.length ? '' : 'neu'))
    }).catch((e) => setErr(e.message))
  }, [token, myName])
  const join = async () => {
    if (!who) throw new Error('Bitte wähle, wer du bist.')
    const gid = await call<string>('join_group', { p_token: token, p_member: who === 'neu' ? null : who, p_name: name })
    await done(gid)
  }
  const cancel = <button type="button" className="sec" onClick={() => done(null)}>Nicht beitreten</button>
  return (
    <main className="page">
      <header className="top"><Mark /><h1>{info?.title ?? 'Einladung'}</h1><p>{info ? 'Du bist eingeladen, dieser Gruppe beizutreten.' : ''}</p></header>
      <div className="pad">
        {err && <><p>{err}</p>{cancel}</>}
        {info && <Form submit={join} label="Beitreten" more={cancel}>
          {info.free.length > 0 && <fieldset className="kind"><legend>Wer bist du?</legend>
            {info.free.map((f) => <label key={f.id}><input type="radio" name="who" checked={who === f.id} onChange={() => setWho(f.id)} /><span><b>{f.name}</b></span></label>)}
            <label><input type="radio" name="who" checked={who === 'neu'} onChange={() => setWho('neu')} /><span><b>Ich stehe nicht auf der Liste</b></span></label>
          </fieldset>}
          {who === 'neu' && <Field label="Dein Name in der Gruppe" value={name} set={setName} maxLength={30} />}
        </Form>}
      </div>
    </main>
  )
}
