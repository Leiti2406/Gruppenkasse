import { useState, type ReactNode } from 'react'
import { dues, eur, sum, type Due, type Group } from './lib'
import { Av, Sheet } from './ui'

export type Jump = { tab?: string; pay?: number; add?: boolean }

/** Startseite: über alle Gruppen hinweg, wem man wie viel schuldet und wer einem */
export function Overview({ all, head, open }: { all: Group[]; head: ReactNode; open: (id: string, jump?: Jump) => void }) {
  const items = all.flatMap((g) => dues(g).map((d) => ({ ...d, g })))
  const part = (dir: Due['dir']) => items.filter((d) => d.dir === dir)
  const owe = part('owe'), get = part('get'), have = part('have')
  // Eigene Kleinbeträge, sonst wirkt es, als fehlten sie
  const small = all.filter((g) => {
    const b = g.members.find((m) => m.id === g.me)!.balance
    return g.mode === 'ende' && b !== 0 && Math.abs(b) < g.min_payout && !dues(g).length
  })

  const [pick, setPick] = useState(false)
  const word = all.every((g) => g.mode === 'kasse') ? 'Rechnung' : 'Einkauf'
  const asked = all.filter((g) => g.asked === g.me)
  const nameOf = (g: Group, id: string | null) => g.members.find((m) => m.id === id)?.name ?? 'Jemand'
  const arrived = all.flatMap((g) => g.hub === g.me ? g.payments.filter((p) => !p.confirmed).map((p) => ({ g, p })) : [])

  const list = (rows: typeof items) => rows.map((d, i) => (
    <button key={i} className="row due" onClick={() => open(d.g.id, d.payable ? { pay: d.cents } : d.g.hub && d.dir !== 'have' && d.g.hub === d.g.me ? { tab: d.g.mode === 'ende' ? 'ende' : 'start' } : undefined)}>
      <Av name={d.who} /><span>{d.who}<small>{[d.dir !== 'have' && d.g.title, d.draft && 'vorläufig', d.note].filter(Boolean).join(', ') || 'Mit Kasse'}</small>
        {d.payable && <small className="tap">Jetzt bezahlen</small>}</span>
      <b className={d.dir === 'owe' && !d.sent ? 'neg' : undefined}>{eur(d.cents)}</b>
    </button>
  ))
  const title = (text: string, rows: typeof items) => {
    const open = rows.filter((d) => !d.sent)
    return <h2 className="sumup"><span>{text}</span>{open.length > 1 && <span>{eur(sum(open.map((d) => d.cents)))}</span>}</h2>
  }
  return <>
    <main id="main">{head}<div className="pad home">
      {(asked.length > 0 || arrived.length > 0) && <><h2>Wartet auf dich</h2>
        {asked.map((g) => <button key={g.id} className="row" onClick={() => open(g.id)}><Av name={nameOf(g, g.created_by)} /><span>Willst du die Kasse führen?<small>{nameOf(g, g.created_by)} fragt, {g.title}</small></span><i className="go">Antworten</i></button>)}
        {arrived.map(({ g, p }) => <button key={p.id} className="row" onClick={() => open(g.id)}><Av name={nameOf(g, p.member)} /><span>Sind {eur(p.amount)} angekommen?<small>von {nameOf(g, p.member)}, {g.title}</small></span><i className="go">Prüfen</i></button>)}</>}
      {owe.length ? <>{title('Du schuldest', owe)}{list(owe)}</> : <h2>Du schuldest nichts</h2>}
      {get.length > 0 && <>{title('Du bekommst', get)}{list(get)}</>}
      {have.length > 0 && <>{title('Dein Guthaben', have)}{list(have)}</>}
      {items.some((d) => d.draft) && <p className="note">Vorläufig heißt: Die Gruppe hat noch nicht abgerechnet, der Betrag kann sich noch ändern.</p>}
      {small.map((g) => <p key={g.id} className="note">In „{g.title}“ geht es nur um {eur(Math.abs(g.members.find((m) => m.id === g.me)!.balance))}. Unter {eur(g.min_payout)} wird dort nichts überwiesen.</p>)}
    </div></main>
    <div className="foot"><button className="pri" onClick={() => all.length === 1 ? open(all[0].id, { add: true }) : setPick(true)}>{word} eintragen</button></div>
    {pick && <Sheet title="In welcher Gruppe?" onClose={() => setPick(false)}>
      {all.map((g) => <button key={g.id} className="row" onClick={() => { setPick(false); open(g.id, { add: true }) }}><span>{g.title}<small>{g.members.length} {g.members.length === 1 ? 'Person' : 'Leute'}</small></span></button>)}
    </Sheet>}
  </>
}
