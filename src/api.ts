import { createClient } from '@supabase/supabase-js'
import { SUPABASE_KEY, SUPABASE_URL } from './config'

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)

/** Ruft eine Datenbankfunktion auf. Verständliche Meldungen kommen von dort (Code P0001). */
export async function call<T = void>(fn: string, args: object = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (!error) return data as T
  if (error.code === 'P0001') throw new Error(error.message)
  throw new Error(navigator.onLine ? 'Das hat gerade nicht geklappt. Bitte versuch es noch einmal.' : 'Du bist offline. Bitte prüfe deine Verbindung.')
}

const AUTH: Record<string, string> = {
  invalid_credentials: 'E-Mail oder Passwort stimmen nicht.',
  user_already_exists: 'Mit dieser E-Mail gibt es schon ein Konto. Bitte melde dich an.',
  email_exists: 'Mit dieser E-Mail gibt es schon ein Konto. Bitte melde dich an.',
  weak_password: 'Bitte nimm ein längeres Passwort mit mindestens 8 Zeichen.',
  same_password: 'Bitte nimm ein anderes Passwort als bisher.',
  email_not_confirmed: 'Bitte öffne zuerst den Link in der E-Mail, die wir dir geschickt haben.',
  email_address_invalid: 'Diese E-Mail-Adresse stimmt nicht.',
  validation_failed: 'Diese E-Mail-Adresse stimmt nicht.',
  email_address_not_authorized: 'An diese Adresse kann die App noch keine E-Mails schicken.',
  over_email_send_rate_limit: 'Gerade gehen keine weiteren E-Mails raus. Bitte versuch es in einer Stunde noch einmal.',
  over_request_rate_limit: 'Zu viele Versuche. Bitte warte ein paar Minuten.',
}
export function check<R extends { data: unknown; error: { code?: string } | null }>(r: R): Extract<R, { error: null }>['data'] {
  if (r.error) throw new Error(AUTH[r.error.code ?? ''] ?? 'Das hat gerade nicht geklappt. Bitte versuch es noch einmal.')
  return r.data as Extract<R, { error: null }>['data']
}

const photos = () => supabase.storage.from('rechnungen')
export async function uploadPhoto(group: string, photo: Blob): Promise<string> {
  const path = `${group}/${crypto.randomUUID()}.jpg`
  const { error } = await photos().upload(path, photo, { contentType: 'image/jpeg' })
  if (error) throw new Error('Das Foto ließ sich nicht speichern. Bitte versuch es noch einmal.')
  return path
}
export async function loadPhoto(path: string): Promise<Blob> {
  const { data, error } = await photos().download(path)
  if (error) throw new Error('Das Foto lässt sich gerade nicht laden.')
  return data
}
export const removePhotos = (paths: string[]) => photos().remove(paths)

/** Löscht zuerst alle Fotos der Gruppe, auch die von anderen (darf nur, wer sie erstellt hat) */
export async function removeGroupPhotos(group: string) {
  for (;;) {
    const { data } = await photos().list(group, { limit: 100 })
    if (!data?.length) return
    const gone = await removePhotos(data.map((f) => `${group}/${f.name}`))
    if (gone.error || !gone.data.length) throw new Error('Die Fotos ließen sich nicht löschen. Bitte versuch es noch einmal.')
  }
}
