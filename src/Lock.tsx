import { App as Phone } from '@capacitor/app'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from './api'
import { isNative, lockOn, unlock } from './native'
import { Mark } from './ui'

/** So lange darf man weg sein, etwa zum Überweisen in der Banking-App, ohne neu zu entsperren */
const GRACE = 60_000

/** Sperrt die App beim Start und nach einer Pause, falls das in „Dein Konto“ eingeschaltet ist */
export function Lock({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(lockOn)
  // Beim Start bleibt alles leer. Später liegt die Sperre nur darüber, damit keine Eingabe verloren geht.
  const [opened, setOpened] = useState(!locked)
  useEffect(() => {
    if (!isNative) return
    let since = 0
    const l = Phone.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) since ||= Date.now()
      else { if (since && Date.now() - since > GRACE && lockOn()) setLocked(true); since = 0 }
    })
    return () => { l.then((x) => x.remove()) }
  }, [])
  const done = useCallback(() => { setLocked(false); setOpened(true) }, [])
  return <>{opened && children}{locked && <LockScreen done={done} />}</>
}

function LockScreen({ done }: { done: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const busy = useRef(false)
  const ask = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    if (await unlock('Gruppenkasse entsperren')) done()
    busy.current = false
  }, [done])
  useEffect(() => { ref.current?.showModal(); ask() }, [ask])
  return (
    <dialog ref={ref} className="lock" aria-label="Gruppenkasse ist gesperrt" onCancel={(e) => e.preventDefault()}>
      <div className="page"><header className="top"><Mark /><h1>Gesperrt</h1><p>Entsperre die Gruppenkasse so wie dein Handy.</p></header>
        <div className="pad"><div className="act"><button type="button" className="pri" onClick={ask}>Entsperren</button>
          <button type="button" className="sec" onClick={async () => { await supabase.auth.signOut({ scope: 'local' }); done() }}>Abmelden</button></div></div></div>
    </dialog>
  )
}
