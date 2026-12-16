import { useState } from 'react'
import { CloudDownload, CloudOff, Download, Share, SquarePlus } from 'lucide-react'
import { offlineSupported, saveForOffline, savedOffline, useInstall, useOnline } from '../lib/offline'
import { useToast } from '../hooks/toast'
import { Button } from './ui'
import { Modal } from './Modal'

/** A small note at the bottom of the screen while there is no connection. */
export function OfflineBar() {
  const online = useOnline()
  if (online) return null
  return (
    <div
      role="status"
      className="animate-fade-up fixed bottom-20 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900/90 px-4 py-2 text-xs font-medium text-white shadow-lg backdrop-blur lg:bottom-6 dark:bg-white/90 dark:text-slate-900"
    >
      <CloudOff className="size-4" /> You're offline. Books you've opened still work.
    </div>
  )
}

/** "Install app": the browser's own install offer, or how to add the site on iPhone and iPad. */
export function InstallButton({ className }: { className?: string }) {
  const { canPrompt, iosHelp, install } = useInstall()
  const [help, setHelp] = useState(false)
  if (!canPrompt && !iosHelp) return null
  return (
    <>
      <button
        type="button"
        aria-label="Install app"
        title="Install app"
        onClick={() => (canPrompt ? void install() : setHelp(true))}
        className={
          className ??
          'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-medium text-indigo-600 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-indigo-300 dark:hover:bg-indigo-500/10'
        }
      >
        <Download className="size-4" /> <span className="hidden xl:inline">Install app</span>
      </button>
      <Modal open={help} onClose={() => setHelp(false)} title="Add Shelfwise to your Home Screen">
        <ol className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
          <li className="flex items-center gap-2">
            1. Tap <Share className="size-4 text-indigo-500" /> <b>Share</b> at the bottom of Safari.
          </li>
          <li className="flex items-center gap-2">
            2. Choose <SquarePlus className="size-4 text-indigo-500" /> <b>Add to Home Screen</b>.
          </li>
          <li>3. Tap <b>Add</b>. Shelfwise opens like an app, and books you've opened work offline.</li>
        </ol>
      </Modal>
    </>
  )
}

/** Keeps one book on this device so it can be read without a connection. */
export function SaveOfflineButton({ bookId }: { bookId: number }) {
  const toast = useToast()
  const [saved, setSaved] = useState(() => savedOffline().includes(bookId))
  const [busy, setBusy] = useState(false)
  if (!offlineSupported()) return null
  const save = async () => {
    setBusy(true)
    try {
      await saveForOffline(bookId)
      setSaved(true)
      toast.success('Saved on this device. You can read it without a connection.')
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button size="lg" variant="outline" onClick={save} disabled={busy} aria-pressed={saved}>
      <CloudDownload className="size-4" />
      {saved ? 'On this device' : busy ? 'Saving…' : 'Save for offline'}
    </Button>
  )
}
