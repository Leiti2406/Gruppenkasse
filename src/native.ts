import { BiometricAuth, BiometryType } from '@aparajita/capacitor-biometric-auth'
import { App } from '@capacitor/app'
import { Clipboard } from '@capacitor/clipboard'
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { LocalNotifications } from '@capacitor/local-notifications'
import { Share } from '@capacitor/share'

/** Läuft die App aus einem Store statt im Browser? */
export const isNative = Capacitor.isNativePlatform()

/** Adresse der Web-App. In der Store-App ist location nur eine interne Adresse, die niemand sonst öffnen kann. */
export const webUrl = isNative ? 'https://leiti2406.github.io/Gruppenkasse/' : location.origin + location.pathname

export const canShare = isNative || 'share' in navigator
export async function share(title: string, text: string, url: string) {
  try { await (isNative ? Share.share({ title, text, url }) : navigator.share({ title, text, url })) } catch { /* abgebrochen */ }
}

export const copyText = (text: string) => (isNative ? Clipboard.write({ string: text }) : navigator.clipboard.writeText(text))

/** Gibt ein Bild zum Speichern oder Weitergeben frei. src ist eine data-Adresse. */
export async function saveImage(src: string, name: string) {
  const data = src.split(',')[1]
  if (isNative) {
    const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache })
    try { await Share.share({ files: [uri] }) } catch { /* abgebrochen */ }
    return
  }
  const file = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {})
  const a = document.createElement('a')
  a.href = src
  a.download = name
  a.click()
}

/** Zurück-Taste auf Android: erst das offene Blatt schließen, dann einen Schritt zurück, dann die App verlassen */
export function handleBack() {
  if (Capacitor.getPlatform() !== 'android') return
  App.addListener('backButton', ({ canGoBack }) => {
    const sheet = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].pop()
    if (sheet) { if (sheet.dispatchEvent(new Event('cancel', { cancelable: true }))) sheet.close() } // fragt bei ungespeicherten Eingaben nach
    else if (canGoBack) history.back()
    else App.minimizeApp()
  })
}

/* App-Sperre und Erinnerung gelten nur für dieses Handy und stehen darum nicht in der Datenbank */
const LOCK = 'sperre', REMIND = 'erinnern'
export const lockOn = () => isNative && localStorage.getItem(LOCK) === '1'
export const remindOn = () => isNative && localStorage.getItem(REMIND) === '1'
const keep = (key: string, on: boolean) => (on ? localStorage.setItem(key, '1') : localStorage.removeItem(key))

/** Womit sich das Handy entsperren lässt, oder null, wenn es keine Sperre hat */
export async function lockName(): Promise<string | null> {
  if (!isNative) return null
  const b = await BiometricAuth.checkBiometry()
  if (!b.isAvailable) return b.deviceIsSecure ? 'Handy-Code' : null
  return b.biometryType === BiometryType.faceId ? 'Face ID' : b.biometryType === BiometryType.touchId ? 'Touch ID' : 'Fingerabdruck oder Gesicht'
}
/** Fragt nach Gesicht, Fingerabdruck oder dem Code des Handys */
export const unlock = (reason: string) =>
  BiometricAuth.authenticate({ reason, androidTitle: reason, cancelTitle: 'Abbrechen', allowDeviceCredential: true }).then(() => true, () => false)
export async function setLock(on: boolean) {
  if (on && !(await unlock('App-Sperre einschalten'))) return false
  keep(LOCK, on)
  return true
}

let lastOpen = false
const REMINDERS = [{ id: 1, days: 3 }, { id: 2, days: 10 }]
export async function setRemind(on: boolean) {
  if (on && (await LocalNotifications.requestPermissions()).display !== 'granted') return false
  keep(REMIND, on)
  if (on) await planReminder(lastOpen)
  else await LocalNotifications.cancel({ notifications: REMINDERS })
  return true
}
/** Plant die Erinnerung neu, sobald sich zeigt, ob noch etwas zu überweisen ist */
export async function planReminder(open: boolean) {
  lastOpen = open
  if (!remindOn()) return
  await LocalNotifications.cancel({ notifications: REMINDERS })
  if (!open) return
  const at = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(18, 0, 0, 0); return d }
  // Ohne Namen und Betrag, weil andere den Sperrbildschirm sehen
  await LocalNotifications.schedule({ notifications: REMINDERS.map(({ id, days }) => ({
    id, title: 'Noch etwas offen', body: 'In der Gruppenkasse wartet noch eine Überweisung auf dich.', schedule: { at: at(days) }, isExactNotification: false,
  })) })
}
/** Nach dem Abmelden soll nichts vom alten Konto übrig bleiben */
export async function forgetDevice() {
  if (!isNative) return
  keep(LOCK, false)
  await setRemind(false)
}
