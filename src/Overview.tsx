import { dues, eur, sum, type Due, type Group } from './lib'

export type Jump = { tab?: string; pay?: number }

/** Startseite: über alle Gruppen hinweg, wem man wie viel schuldet und wer einem */
export function Overview({ all, open }: { all: Group[]; open: (id: string, jump?: Jump) => void }) {
  const items = all.flatMap((g) => dues(g).map((d) => ({ ...d, g })))
  const part = (dir: Due['dir']) => items.filter((d) => d.dir === dir)
  const owe = part('owe'), get = part('get'), have = part('have')
  // Eigene Kleinbeträge, sonst wirkt es, als fehlten sie
  const small = all.filter((g) => {
    const b = g.members.find((m) => m.id === g.me)!.balance
    return g.mode === 'ende' && b !== 0 && Math.abs(b) < g.min_payout && !dues(g).length
  })

  const list = (rows: typeof items) => rows.map((d, i) => (
    <button key={i} className="row due" onClick={() => open(d.g.id, d.payable ? { pay: d.cents } : d.g.hub && d.dir !== 'have' && d.g.hub === d.g.me ? { tab: d.g.mode === 'ende' ? 'ende' : 'start' } : undefined)}>
      <span>{d.who}<small>{[d.dir !== 'have' && d.g.title, d.draft && 'vorläufig', d.note].filter(Boolean).join(', ') || 'Mit Kasse'}</small>
        {d.payable && <small className="tap">Jetzt bezahlen</small>}</span>
      <b className={d.dir === 'owe' && !d.sent ? 'neg' : undefined}>{eur(d.cents)}</b>
    </button>
  ))
  const head = (text: string, rows: typeof items) => {
    const open = rows.filter((d) => !d.sent)
    return <h2 className="sumup"><span>{text}</span>{open.length > 1 && <span>{eur(sum(open.map((d) => d.cents)))}</span>}</h2>
  }
  return (
    <div className="pad home">
      {owe.length ? <>{head('Du schuldest', owe)}{list(owe)}</> : <h2>Du schuldest niemandem etwas</h2>}
      {get.length > 0 && <>{head('Du bekommst', get)}{list(get)}</>}
      {have.length > 0 && <>{head('Dein Guthaben', have)}{list(have)}</>}
      {items.some((d) => d.draft) && <p className="note">Vorläufig heißt: Die Gruppe hat noch nicht abgerechnet, der Betrag kann sich noch ändern.</p>}
      {small.map((g) => <p key={g.id} className="note">In „{g.title}“ geht es nur um {eur(Math.abs(g.members.find((m) => m.id === g.me)!.balance))}. Unter {eur(g.min_payout)} wird dort nichts überwiesen.</p>)}
    </div>
  )
}
