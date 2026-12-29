import { App } from '@capacitor/app'
import { Clipboard } from '@capacitor/clipboard'
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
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
