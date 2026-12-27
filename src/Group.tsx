import { useRef, useState, type ReactNode } from 'react'
import { call, removeGroupPhotos } from './api'
import { eur, hasOpen, parseEuro, plain, plan, sum, type Expense, type Group, type Member } from './lib'
import type { Jump } from './Overview'
import { ExpenseForm, ExpenseSheet, type Act } from './Sheets'
import { Amt, Av, Field, Form, PayTo, Sheet, Stand, TabIcon } from './ui'

type Open =
  | { k: 'new' } | { k: 'edit' | 'show'; id: string } | { k: 'deposit' | 'hub' | 'add' | 'more' }
  | { k: 'pay'; cents: number } | { k: 'out'; id: string }

type Props = {
  g: Group; jump?: Jump; home: () => void; head: ReactNode; act: Act; say: (t: string) => void; reload: () => Promise<void>
  reloadGroups: () => Promise<void>; invite: () => void
}

export function GroupView({ g, jump, home, head, act, say, reload, reloadGroups, invite }: Props) {
  const [tab, setTab] = useState(jump?.tab ?? 'start')
  const [open, setOpen] = useState<Open | null>(jump?.pay ? { k: 'pay', cents: jump.pay } : jump?.add ? { k: 'new' } : null)
  // Wer von der Startseite direkt hierher kam, landet danach wieder dort
  const quick = useRef(!!(jump?.pay || jump?.add))
  const close = () => { setOpen(null); if (quick.current) home() }

  const ende = g.mode === 'ende'
  const by = (id: string | null) => g.members.find((m) => m.id === id)
  const name = (id: string | null) => by(id)?.name ?? 'Jemand'
  const me = by(g.me)!
  const isHub = g.hub === g.me
  const { hub, debt, credit, rest } = plan(g)
  const limit = Math.max(1, g.min_payout)
  const pendings = g.payments.filter((p) => !p.confirmed)
  const mine = pendings.filter((p) => p.member === g.me)
  const way = sum(mine.map((p) => p.amount))
  const need = Math.max(0, -me.balance - way)
  const live = g.expenses.filter((e) => !e.deleted)
  const gone = g.expenses.filter((e) => e.deleted)
  const lowest = g.members.reduce((a, b) => (b.balance < a.balance ? b : a))
  const word = ende ? 'Einkauf' : 'Rechnung'
  const words = ende ? 'Einkäufe' : 'Rechnungen'
  const ref = (m: Member) => `${g.title} ${m.name}`
  const finished = async (msg: string) => { await reload(); close(); say(msg) }

  const row = (e: Expense) => (
    <button key={e.id} className={'row' + (e.deleted ? ' gone' : '')} onClick={() => setOpen({ k: 'show', id: e.id })}>
      <span>{e.title}{e.descr && <small className="d">{e.descr}</small>}
        <small>{e.deleted ? `Gelöscht von ${name(e.deleted_by)}` : [e.paid_by ? `${name(e.paid_by)} hat ausgelegt` : 'Aus der Kasse', e.shares.length < g.members.length && `für ${e.shares.length} von ${g.members.length}`, e.photo && 'mit Foto'].filter(Boolean).join(', ')}</small></span>
      <b>{eur(e.amount)}</b>
    </button>
  )
  const list = (es: Expense[]) => es.length ? es.map(row) : <p>Noch keine {words}.</p>
  const bin = gone.length > 0 && <><h2>Gelöscht</h2>{gone.map(row)}</>
  const add = (cls = 'pri') => <button className={cls} onClick={() => setOpen({ k: 'new' })}>{word} eintragen</button>
  const onTheWay = way > 0 && (
    <div className="note">{eur(way)} sind unterwegs. {hub.name} bestätigt, sobald das Geld da ist.
      <div className="act">{mine.map((p) => <button key={p.id} className="sec" onClick={() => act('cancel_payment', { p_id: p.id }, 'Meldung zurückgenommen')}>Doch nicht überwiesen ({eur(p.amount)})</button>)}</div></div>
  )
  const owe = (who: string) => need >= (ende ? limit : 1) && (
    <><h2>Das schuldest du noch</h2><button className="row" onClick={() => setOpen({ k: 'pay', cents: need })}><span>{who}<small>Antippen zum Bezahlen</small></span><b className="neg">{eur(need)}</b></button></>
  )
  const arrivals = isHub && pendings.length > 0 && (
    <><h2>Ist das Geld angekommen?</h2>{pendings.map((p) => (
      <div className="row" key={p.id}><span>{name(p.member)}<small>{eur(p.amount)} überwiesen</small></span><span className="btns">
        <button className="sec" aria-label={`Zahlung von ${name(p.member)} nicht angekommen`} onClick={() => act('cancel_payment', { p_id: p.id }, 'Meldung entfernt')}>Nein</button>
        <button className="sec" aria-label={`Zahlung von ${name(p.member)} angekommen`} onClick={() => act('confirm_payment', { p_id: p.id }, `${eur(p.amount)} von ${name(p.member)} gutgeschrieben`)}>Angekommen</button></span></div>))}</>
  )
  // Wer die Kasse führt, muss den eigenen Anteil auch hineinlegen, sonst fehlt er beim Auszahlen
  const ownShare = !ende && isHub && me.balance < 0 && (
    <div className="note">Dein eigener Anteil von {eur(-me.balance)} fehlt noch in der Kasse.
      <div className="act"><button className="sec out" onClick={() => act('pay_in', { p_member: g.me, p_amount: -me.balance }, `${eur(-me.balance)} gutgeschrieben`)}>Ist eingezahlt</button></div></div>
  )
  const tip = g.members.length > 1 && live.length > 0 && <p className="note">{ende ? 'Fehlt noch etwas? Am besten kauft es' : 'Legt als Nächstes jemand aus? Dann am besten'} <b>{lowest.name}</b>, dort ist der Stand am niedrigsten.</p>
  const alone = g.members.filter((m) => m.joined).length === 1 && <button className="sec" onClick={invite}>Leute einladen</button>

  const hubBox = () => {
    if (g.asked === g.me) return (
      <div className="note"><b>Willst du die Kasse führen?</b><p>{name(g.created_by)} hat dich vorgeschlagen. Alle zahlen dann auf dein Konto ein, du bestätigst den Eingang und zahlst am Ende die Reste aus.</p>
        <div className="two" style={{ marginTop: 12 }}><button className="pri" onClick={() => act('answer_hub', { p_yes: true }, 'Du führst jetzt die Kasse')}>Annehmen</button><button className="sec out" onClick={() => act('answer_hub', { p_yes: false }, 'Abgelehnt')}>Ablehnen</button></div></div>)
    const no = g.members.filter((m) => m.declined_hub).map((m) => m.name)
    const maker = g.created_by === g.me
    return (
      <><div className="note"><b>{g.asked ? `${name(g.asked)} muss die Kasse noch annehmen` : 'Noch niemand führt die Kasse'}</b>
        <p>{no.length > 0 && `${no.join(' und ')} ${no.length > 1 ? 'haben' : 'hat'} abgelehnt. `}Einzahlen geht erst, wenn jemand angenommen hat.</p>
        {g.asked && !by(g.asked)?.joined && <p>{name(g.asked)} ist noch nicht beigetreten. Schick den Einladungslink.</p>}
        {!g.asked && !maker && <p>{name(g.created_by)} hat die Gruppe erstellt und kann jemanden fragen.</p>}</div>
        {maker && <button className={g.asked ? 'sec' : 'pri'} style={{ marginBottom: 10 }} onClick={() => setOpen({ k: 'hub' })}>{g.asked ? 'Andere Person fragen' : 'Kasse zuweisen'}</button>}</>)
  }

  const history = g.payments.some((p) => p.confirmed) && (
    <><h2>Bisherige Zahlungen</h2>{g.payments.filter((p) => p.confirmed).map((p) => (
      <div className="row" key={p.id}><span>{p.kind === 'in' ? `Von ${name(p.member)}` : `An ${name(p.member)}`}<small>{eur(p.amount)}, {new Date(p.created_at).toLocaleDateString('de-AT')}</small></span>
        {isHub && <button className="sec" onClick={() => act('cancel_payment', { p_id: p.id }, 'Zahlung zurückgenommen')}>Rückgängig</button>}</div>))}</>
  )
  const outRow = (m: Member) => (
    <div className="row" key={m.id}><Av name={m.name} /><span>{m.name}{(isHub || !m.joined) && <small>{[isHub && eur(m.balance), !m.joined && 'ohne Konto'].filter(Boolean).join(', ')}</small>}</span>
      {!isHub ? <Amt c={m.balance} /> : <button className="sec" aria-label={`${m.name} auszahlen`} onClick={() => setOpen({ k: 'out', id: m.id })}>Auszahlen</button>}</div>
  )
  const small = rest.length > 0 && (
    <><h2>{ende ? `Unter ${eur(limit)}, wird nicht überwiesen` : 'Bleibt fürs nächste Mal'}</h2>{rest.map((m) => (
      <div className="row" key={m.id}><Av name={m.name} /><span>{m.name}</span><span className="btns" style={{ alignItems: 'center' }}><Amt c={m.balance} />
        {!ende && m.balance > 0 && (isHub || m.id === g.me) && <button className="sec" onClick={() => act('want_payout', { p_member: m.id }, `${m.name} bekommt den Rest ausgezahlt`)}>Doch auszahlen</button>}</span></div>))}</>
  )

  const views: Record<string, () => ReactNode> = ende ? {
    start: () => <>{add()}
      {!g.hub ? (!live.length || (me.balance < 0 && hub.id !== g.me)) && <p className="note">{!live.length && 'Jeder kauft ein und trägt es selbst ein. Niemand muss vorab einzahlen.'}{me.balance < 0 && hub.id !== g.me && <>Stand jetzt zahlst du {hub.name} am Ende <b>{eur(-me.balance)}</b>.</>}</p>
        : isHub ? <p className="note">Du hast am meisten ausgelegt, darum zahlen alle an dich. Was noch fehlt, siehst du unter Abrechnen.</p>
        : onTheWay || owe(hub.name) || <p className="note">Für dich ist nichts mehr zu überweisen.</p>}
      {arrivals}{alone}<h2>{words}</h2>{list(live)}{tip}{bin}</>,
    leute: people,
    ende: () => {
      const n = debt.length + credit.length
      if (!n && !rest.length) return <><h2>{live.length ? 'Alles erledigt' : 'Abrechnen'}</h2><p>{live.length ? 'Es ist nichts mehr zu überweisen.' : 'Trag zuerst einen Einkauf ein.'}</p>{history}</>
      return <>
        <h2>{g.hub ? 'Abrechnung läuft' : 'So wird abgerechnet'}</h2>
        <p>{hub.name} hat am meisten ausgelegt und sammelt darum das Geld ein. Offen {n === 1 ? 'ist noch 1 Überweisung' : `sind noch ${n} Überweisungen`}, jeder zahlt oder bekommt nur einen Betrag.</p>
        {!g.hub && n > 0 && <button className="pri" onClick={() => act('settle', {}, `${hub.name} sammelt das Geld ein`)}>Jetzt abrechnen</button>}
        {arrivals}
        {debt.length > 0 && <><h2>Zahlen an {hub.name}</h2>{debt.map((m) => {
          const told = pendings.some((p) => p.member === m.id)
          const button = (isHub || (g.hub && m.id === g.me)) && !told
          return <div className="row" key={m.id}><Av name={m.name} /><span>{m.name}{(button || told) && <small>{[button && eur(-m.balance), told && 'wird noch bestätigt'].filter(Boolean).join(', ')}</small>}</span>
            {!button && <span className="amt">{eur(-m.balance)}</span>}
            {isHub && !told ? <button className="sec" aria-label={`Zahlung von ${m.name} angekommen`} onClick={() => act('pay_in', { p_member: m.id, p_amount: -m.balance }, `${eur(-m.balance)} von ${m.name} angekommen`)}>Angekommen</button>
              : g.hub && m.id === g.me && !told && <button className="sec" onClick={() => setOpen({ k: 'pay', cents: -m.balance })}>Bezahlen</button>}</div>
        })}</>}
        {credit.length > 0 && <><h2>Bekommen von {hub.name}</h2>{credit.map(outRow)}</>}
        {small}{history}
        {g.hub && !g.payments.length && <div className="act"><button className="sec" onClick={() => act('unsettle', {}, 'Abrechnung zurückgenommen')}>Abrechnung zurücknehmen</button></div>}
      </>
    },
  } : {
    start: () => !g.hub ? <>{hubBox()}{add('sec')}{alone && <p>{alone}</p>}<h2>Letzte {words}</h2>{list(live.slice(0, 4))}</> : <>
      <div className="two">{isHub ? <>{add()}<button className="sec" onClick={() => setOpen({ k: 'deposit' })}>Einzahlen</button></> : <><button className="pri" onClick={() => setOpen({ k: 'deposit' })}>Einzahlen</button>{add('sec')}</>}</div>
      {arrivals}{ownShare}{!isHub && <>{onTheWay}{owe(`Kasse, geführt von ${hub.name}`)}</>}{alone && <p>{alone}</p>}
      <h2>Letzte {words}</h2>{list(live.slice(0, 4))}{tip}</>,
    rechnungen: () => <>{add()}<h2>{words}</h2>{list(live)}<div className="row"><span>Summe</span><b>{eur(sum(live.map((e) => e.amount)))}</b></div>{bin}</>,
    leute: people,
    ende: () => !g.hub ? <><h2>Abschluss</h2><p>Abrechnen geht erst, wenn jemand die Kasse angenommen hat.</p></> : <>
      <h2>Abschluss</h2>{!isHub && <p className="note">Auszahlen kann nur {hub.name}. Du siehst hier, was geplant ist.</p>}
      {ownShare}
      {pendings.length > 0 && <p className="note">Noch nicht bestätigte Einzahlungen: {pendings.length}. Am besten zuerst in der Übersicht bestätigen.</p>}
      {debt.length > 0 && <><h2>Müssen noch nachzahlen</h2>{debt.map((m) => <div className="row" key={m.id}><Av name={m.name} /><span>{m.name}</span><span className="amt neg">{eur(-m.balance)}</span></div>)}</>}
      <h2>{credit.length ? `${credit.length} ${credit.length > 1 ? 'Auszahlungen' : 'Auszahlung'}, zusammen ${eur(sum(credit.map((m) => m.balance)))}` : 'Keine Auszahlung offen'}</h2>
      {isHub && credit.length > 1 && <button className="pri" onClick={() => setOpen({ k: 'out', id: credit[0].id })}>Der Reihe nach auszahlen</button>}
      {credit.map(outRow)}{small}
      {hub.balance > 0 && <p className="note">Der eigene Stand von {hub.name} ({eur(hub.balance)}) braucht keine Überweisung, das Geld liegt schon auf dem richtigen Konto.</p>}{history}</>,
  }

  function people() {
    return <><h2>Stand aller {g.members.length} Leute</h2>
      {[...g.members].sort((a, b) => a.balance - b.balance).map((m) => (
        <div className="row" key={m.id}><Av name={m.name} /><span>{m.name}{m.id === g.me && ' (du)'}<small>{[m.id === g.hub && (ende ? 'sammelt das Geld' : 'führt die Kasse'), m.balance < 0 ? (ende ? 'zahlt noch' : 'zahlt noch ein') : m.balance > 0 ? (ende ? 'bekommt' : 'Guthaben') : 'ausgeglichen', !m.joined && 'ohne Konto'].filter(Boolean).join(', ')}</small></span><span className={'amt' + (m.balance < 0 ? ' neg' : '')}>{eur(Math.abs(m.balance))}</span></div>))}
      {!ende && <div className="row"><span>In der Kasse</span><Amt c={g.cash} /></div>}
      <div className="act"><button className="pri" onClick={invite}>Leute einladen</button><button className="sec" onClick={() => setOpen({ k: 'add' })}>Namen hinzufügen oder entfernen</button></div></>
  }

  const total = sum(live.map((e) => e.amount))
  const paidIn = sum(g.payments.filter((p) => p.confirmed && p.kind === 'in').map((p) => p.amount))
  const hero = <>
    <div className="cap"><p>{g.members.length} {g.members.length === 1 ? 'Person' : 'Leute'}, {ende ? 'am Ende abrechnen' : 'mit Kasse'}</p><button className="ren" onClick={() => setOpen({ k: 'more' })}>Einstellungen</button></div>
    {ende
      ? <Stand label={me.balance > 0 ? 'Du bekommst noch' : me.balance < 0 ? 'Du zahlst noch' : live.length ? 'Alles beglichen' : 'Noch nichts offen'} cents={Math.abs(me.balance)} owes={me.balance < 0}>Ausgaben: {eur(total)}</Stand>
      : <Stand label={isHub ? 'In der Kasse' : 'Dein Guthaben'} cents={isHub ? g.cash : me.balance} owes={(isHub ? g.cash : me.balance) < 0} fill={paidIn ? Math.max(0, g.cash / paidIn) : undefined}>{isHub ? `davon deins: ${eur(me.balance)}` : `In der Kasse: ${eur(g.cash)}`}</Stand>}
  </>
  const tabs: [string, string][] = ende
    ? [['start', 'Übersicht'], ['leute', 'Leute'], ['ende', 'Abrechnen']]
    : [['start', 'Übersicht'], ['rechnungen', 'Rechnungen'], ['leute', 'Leute'], ['ende', 'Abschluss']]
  // Was nur diese Person erledigen kann, soll in jedem Bereich auffallen
  const waiting = (isHub ? pendings.length : 0) + (g.asked === g.me ? 1 : 0)
  const shown = open && 'id' in open && open.k !== 'out' ? g.expenses.find((e) => e.id === open.id) : undefined
  const target = open?.k === 'out' ? by(open.id) : undefined

  const paidOut = async (m: Member) => {
    await call('pay_out', { p_group: g.id, p_member: m.id, p_amount: m.balance })
    const next = credit.find((x) => x.id !== m.id)
    await reload()
    say(`${m.name} ausgezahlt`)
    setOpen(next ? { k: 'out', id: next.id } : null)
  }

  return <>
    <main id="main" key={tab}><header className="top">{head}{tab === 'start' && hero}</header><div className="pad">{views[tab]()}</div></main>
    <nav aria-label="Bereiche" style={{ gridTemplateColumns: `repeat(${tabs.length},1fr)` }}>
      {tabs.map(([k, v]) => <button key={k} aria-current={k === tab ? 'page' : undefined} onClick={() => setTab(k)}><TabIcon name={k} />{v}{k === 'start' && waiting > 0 && <span className="badge" aria-label={`${waiting} offen`}>{waiting}</span>}</button>)}</nav>

    {open?.k === 'new' && <ExpenseForm g={g} onClose={close} done={finished} />}
    {open?.k === 'edit' && shown && <ExpenseForm g={g} old={shown} onClose={close} done={finished} />}
    {open?.k === 'show' && shown && <ExpenseSheet g={g} e={shown} act={act} onClose={close} reload={reload} edit={() => setOpen({ k: 'edit', id: shown.id })} />}
    {open?.k === 'deposit' && <Deposit start={Math.max(5000, Math.ceil(-me.balance / 1000) * 1000)} hub={isHub} onClose={close} next={async (cents) => {
      if (!isHub) return setOpen({ k: 'pay', cents })
      await call('pay_in', { p_group: g.id, p_member: g.me, p_amount: cents })
      await finished(`${eur(cents)} gutgeschrieben`)
    }} />}
    {open?.k === 'pay' && <Sheet title={`${eur(open.cents)} an ${hub.name}`} onClose={close}>
      <PayTo group={g.id} member={hub.id} cents={open.cents} reference={ref(me)} />
      <Form label="Ich habe überwiesen" submit={async () => { await call('pay_in', { p_group: g.id, p_member: g.me, p_amount: open.cents }); await finished(`${hub.name} muss den Eingang noch bestätigen`) }} /></Sheet>}
    {target && target.balance > 0 && <Sheet key={target.id} title={`${eur(target.balance)} an ${target.name}`} onClose={close}>
      {g.cash < target.balance && <p className="note">Eingesammelt sind erst {eur(g.cash)}. {ende ? 'Zahlst du jetzt schon aus, streckst du den Rest vor.' : 'Erst müssen offene Beträge eingehen.'}</p>}
      <PayTo group={g.id} member={target.id} cents={target.balance} reference={g.title} />
      {(ende || g.cash >= target.balance) && <Form label={credit.length > 1 ? 'Überwiesen, weiter' : 'Überwiesen'} submit={() => paidOut(target)} />}</Sheet>}
    {open?.k === 'hub' && <AskHub g={g} onClose={close} ask={async (m) => { await act('ask_hub', { p_member: m.id }, m.id === g.me ? 'Du führst jetzt die Kasse' : `${m.name} wurde gefragt`); close() }} />}
    {open?.k === 'add' && <Names g={g} act={act} reload={reload} onClose={close} />}
    {open?.k === 'more' && <Settings g={g} onClose={close} saved={async () => { await reloadGroups(); await finished('Gespeichert') }} left={reloadGroups} />}
  </>
}

function Deposit({ start, hub, onClose, next }: { start: number; hub: boolean; onClose: () => void; next: (cents: number) => Promise<void> }) {
  const [a, setA] = useState(plain(start))
  return <Sheet title="Einzahlen" onClose={onClose}><Form label={hub ? 'Gutschreiben' : 'QR-Code zeigen'} submit={async () => {
    const c = parseEuro(a)
    if (!(c > 0)) throw new Error('Bitte einen Betrag wie 50,00 eingeben.')
    await next(c)
  }}><Field label="Betrag in Euro" className="sum" value={a} set={setA} inputMode="decimal" autoComplete="off" /></Form></Sheet>
}

function AskHub({ g, onClose, ask }: { g: Group; onClose: () => void; ask: (m: Member) => Promise<void> }) {
  const list = g.members.filter((m) => m.id !== g.asked)
  const [id, setId] = useState(list[0]?.id)
  return <Sheet title="Wer soll die Kasse führen?" onClose={onClose}><p>Die Person muss erst annehmen. Das kann auch jemand anderes sein als du.</p>
    <Form label="Fragen" submit={() => ask(list.find((m) => m.id === id)!)}>
      <label className="f">Person<select value={id} onChange={(e) => setId(e.target.value)}>{list.map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === g.me ? ' (du selbst)' : m.declined_hub ? ' (hat abgelehnt)' : ''}</option>)}</select></label></Form></Sheet>
}

function Names({ g, act, reload, onClose }: { g: Group; act: Act; reload: () => Promise<void>; onClose: () => void }) {
  const [n, setN] = useState('')
  return <Sheet title="Namen in der Gruppe" onClose={onClose}>
    <p>Für Leute, die noch kein Konto haben. Beim Beitreten übernehmen sie ihren Namen.</p>
    <Form label="Hinzufügen" submit={async () => { await call('add_member', { p_group: g.id, p_name: n }); setN(''); await reload() }}><Field label="Name" value={n} set={setN} maxLength={30} autoComplete="off" /></Form>
    {g.members.filter((m) => !m.joined).map((m) => <div className="row" key={m.id}><span>{m.name}</span><button className="sec" aria-label={`${m.name} entfernen`} onClick={() => act('remove_member', { p_member: m.id }, `${m.name} entfernt`)}>Entfernen</button></div>)}
  </Sheet>
}

function Settings({ g, onClose, saved, left }: { g: Group; onClose: () => void; saved: () => Promise<void>; left: () => Promise<void> }) {
  const [t, setT] = useState(g.title)
  const [a, setA] = useState(plain(g.min_payout))
  const [sure, setSure] = useState<'' | 'leave' | 'delete'>('')
  const maker = g.created_by === g.me
  const limits = maker || g.hub === g.me
  const alone = g.members.filter((m) => m.joined).length === 1
  if (sure === 'delete') return <Sheet title="Gruppe löschen?" onClose={onClose}><Form danger label="Endgültig löschen" submit={async () => {
    if (!alone && hasOpen(g)) throw new Error('Es sind noch Beträge offen. Rechnet zuerst ab.')
    await removeGroupPhotos(g.id)
    await call('delete_group', { p_group: g.id })
    await left()
  }}><p>„{g.title}“ verschwindet mit allen Einträgen und Fotos für alle Mitglieder. Das lässt sich nicht rückgängig machen.</p></Form></Sheet>
  if (sure === 'leave') return <Sheet title="Gruppe verlassen?" onClose={onClose}><Form danger label="Verlassen" submit={async () => { await call('leave_group', { p_group: g.id }); await left() }}>
    <p>Du siehst „{g.title}“ dann nicht mehr. Dein Name bleibt in den bisherigen Einträgen stehen.</p></Form></Sheet>
  return <Sheet title="Einstellungen der Gruppe" onClose={onClose}>
    <Form label="Speichern" submit={async () => {
      const c = parseEuro(a)
      if (limits && !(c >= 0)) throw new Error('Bitte einen Betrag wie 5,00 eingeben.')
      if (t.trim() !== g.title) await call('rename_group', { p_group: g.id, p_title: t })
      if (limits && c !== g.min_payout) await call('set_min_payout', { p_group: g.id, p_cents: c })
      await saved()
    }}>
      <Field label="Name der Gruppe" value={t} set={setT} maxLength={40} autoComplete="off" />
      {limits && <Field label="Überweisen ab (Euro)" hint="Kleinere Beträge werden nicht überwiesen" value={a} set={setA} inputMode="decimal" autoComplete="off" />}
    </Form>
    <div className="act">{!alone && <button className="sec" onClick={() => setSure('leave')}>Gruppe verlassen</button>}{maker && <button className="sec danger" onClick={() => setSure('delete')}>Gruppe löschen</button>}</div>
  </Sheet>
}
