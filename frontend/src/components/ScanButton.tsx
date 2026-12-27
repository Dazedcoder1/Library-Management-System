import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2, Flashlight, FlashlightOff, Keyboard, RotateCcw, ScanBarcode } from 'lucide-react'
import { cn } from '../lib/cn'
import { checkCode, type CodeKind } from '../lib/scanCodes'
import { Modal } from './Modal'
import { Button, Input } from './ui'

interface DetectedCode {
  rawValue: string
}
interface Detector {
  detect: (source: HTMLVideoElement) => Promise<DetectedCode[]>
}
type DetectorClass = new (options: { formats: string[] }) => Detector

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code']

function detectorClass(): DetectorClass | null {
  return typeof window !== 'undefined' && 'BarcodeDetector' in window ? (window as unknown as { BarcodeDetector: DetectorClass }).BarcodeDetector : null
}

/** True where the browser can read barcodes from the camera (Chrome on Android, Edge and Chrome on many computers). */
export const canScan = () => !!detectorClass() && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/**
 * A camera button for a barcode field. It opens a scanner that reads the first barcode or QR code it sees and hands
 * the text to the field; it never submits anything, so issuing, returning or paying still needs its own confirm.
 * Hidden where the browser can't read barcodes: typing, or a USB scanner typing into the field, works everywhere.
 */
export function ScanButton({
  onScan,
  label = 'Scan a barcode',
  expect = 'any',
  className,
}: {
  onScan: (code: string) => void
  label?: string
  /** What the field expects. A code that looks like something else is shown for a second look instead of used. */
  expect?: CodeKind
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  if (!canScan()) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label}
        title={label}
        className={cn(
          'inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-indigo-600 transition hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-500/10',
          className,
        )}
      >
        <ScanBarcode className="size-5" />
      </button>
      {open && (
        <Modal open onClose={close} title={label} description="Hold the code inside the frame. It's read as soon as it's in focus.">
          <ScannerPanel
            expect={expect}
            onCancel={close}
            onScan={(code) => {
              setOpen(false)
              onScan(code)
            }}
          />
        </Modal>
      )}
    </>
  )
}

type Status =
  | { kind: 'starting' }
  | { kind: 'looking' }
  | { kind: 'check'; code: string; warning: string }
  | { kind: 'done'; code: string }
  | { kind: 'error'; message: string }

interface TorchCapabilities extends MediaTrackCapabilities {
  torch?: boolean
}

function cameraError(e: unknown) {
  const name = e instanceof Error ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'The camera is blocked for this site. Allow it in your browser settings, or type the code below.'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found. Type the code below instead.'
  if (name === 'NotReadableError') return 'The camera is in use by another app. Close it and try again, or type the code below.'
  return "The camera couldn't be opened. Try again, or type the code below."
}

/** The scanner itself: camera preview, status, camera choice, torch, retry and typed entry. Exported for tests. */
export function ScannerPanel({ onScan, onCancel, expect = 'any' }: { onScan: (code: string) => void; onCancel: () => void; expect?: CodeKind }) {
  const video = useRef<HTMLVideoElement>(null)
  const track = useRef<MediaStreamTrack | null>(null)
  const used = useRef(false)
  const [status, setStatus] = useState<Status>({ kind: 'starting' })
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [cameraId, setCameraId] = useState<string>('')
  const [hasTorch, setHasTorch] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [typing, setTyping] = useState(false)
  const [typed, setTyped] = useState('')

  /** Hands a code to the field once only, so a code read twice, or read while one is typed, can't be used twice. */
  const accept = useCallback(
    (code: string) => {
      if (used.current) return
      used.current = true
      setStatus({ kind: 'done', code })
      onScan(code)
    },
    [onScan],
  )
  const acceptRef = useRef(accept)
  acceptRef.current = accept

  useEffect(() => {
    const Klass = detectorClass()
    if (!Klass) return
    let stream: MediaStream | null = null
    let timer = 0
    let stopped = false
    used.current = false
    setStatus({ kind: 'starting' })
    setTorchOn(false)
    setHasTorch(false)
    const detector = new Klass({ formats: FORMATS })

    const look = async () => {
      if (stopped || !video.current) return
      try {
        if (video.current.readyState >= 2) {
          const [hit] = await detector.detect(video.current)
          const code = hit?.rawValue?.trim()
          if (code && !stopped) {
            stopped = true
            stream?.getTracks().forEach((t) => t.stop())
            navigator.vibrate?.(60)
            const warning = checkCode(expect, code)
            if (warning) setStatus({ kind: 'check', code, warning })
            else acceptRef.current(code)
            return
          }
        }
      } catch {
        /* a frame that couldn't be read; try the next one */
      }
      timer = window.setTimeout(look, 200)
    }

    const video_: MediaTrackConstraints = cameraId ? { deviceId: { exact: cameraId } } : { facingMode: { ideal: 'environment' } }
    navigator.mediaDevices
      .getUserMedia({ video: video_, audio: false })
      .then(async (s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop())
          return
        }
        stream = s
        const t = s.getVideoTracks()[0] ?? null
        track.current = t
        try {
          setHasTorch(!!(t?.getCapabilities?.() as TorchCapabilities | undefined)?.torch)
        } catch {
          setHasTorch(false)
        }
        try {
          const all = await navigator.mediaDevices.enumerateDevices?.()
          if (!stopped && all) setCameras(all.filter((d) => d.kind === 'videoinput'))
        } catch {
          /* camera list not available; the default camera is used */
        }
        if (video.current) {
          video.current.srcObject = s
          void video.current.play().catch(() => undefined)
        }
        setStatus({ kind: 'looking' })
        look()
      })
      .catch((e) => {
        if (!stopped) setStatus({ kind: 'error', message: cameraError(e) })
      })

    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      track.current = null
    }
  }, [cameraId, attempt, expect])

  const toggleTorch = async () => {
    const t = track.current
    if (!t) return
    try {
      await t.applyConstraints({ advanced: [{ torch: !torchOn } as MediaTrackConstraintSet] })
      setTorchOn(!torchOn)
    } catch {
      setHasTorch(false)
    }
  }

  const submitTyped = (e: FormEvent) => {
    e.preventDefault()
    const code = typed.trim()
    if (code) accept(code)
  }

  const retry = () => setAttempt((n) => n + 1)
  const showVideo = status.kind === 'starting' || status.kind === 'looking'

  return (
    <div className="space-y-3">
      {status.kind !== 'error' && (
        <div className={cn('relative overflow-hidden rounded-xl bg-black', !showVideo && 'hidden')}>
          <video ref={video} muted playsInline className="aspect-[4/3] w-full object-cover" aria-label="Camera preview" />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-lg border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]">
            {status.kind === 'looking' && <div className="animate-scan-line absolute inset-x-2 top-0 h-0.5 bg-rose-500/90" />}
          </div>
        </div>
      )}

      <div role="status" aria-live="polite" className="text-sm">
        {status.kind === 'starting' && <p className="text-slate-500 dark:text-slate-400">Starting the camera…</p>}
        {status.kind === 'looking' && <p className="text-slate-500 dark:text-slate-400">Looking for a barcode or QR code.</p>}
        {status.kind === 'done' && (
          <p className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
            <CheckCircle2 className="size-4 shrink-0" /> Read <span className="font-mono font-semibold">{status.code}</span>
          </p>
        )}
        {status.kind === 'check' && (
          <div className="space-y-2 rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <p className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                Read <span className="font-mono font-semibold">{status.code}</span>. {status.warning}
              </span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={retry}>
                <RotateCcw className="size-3.5" /> Scan again
              </Button>
              <Button size="sm" variant="outline" onClick={() => accept(status.code)}>
                Use it anyway
              </Button>
            </div>
          </div>
        )}
        {status.kind === 'error' && (
          <div className="space-y-2 rounded-lg bg-rose-50 p-3 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            <p>{status.message}</p>
            <Button size="sm" variant="outline" onClick={retry}>
              <RotateCcw className="size-3.5" /> Try again
            </Button>
          </div>
        )}
      </div>

      {(cameras.length > 1 || hasTorch) && showVideo && (
        <div className="flex flex-wrap items-center gap-2">
          {cameras.length > 1 && (
            <select
              aria-label="Camera"
              value={cameraId}
              onChange={(e) => setCameraId(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="">Back camera</option>
              {cameras.map((c, i) => (
                <option key={c.deviceId || i} value={c.deviceId}>
                  {c.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          )}
          {hasTorch && (
            <Button size="sm" variant="outline" onClick={toggleTorch} aria-pressed={torchOn}>
              {torchOn ? <FlashlightOff className="size-4" /> : <Flashlight className="size-4" />} {torchOn ? 'Torch off' : 'Torch on'}
            </Button>
          )}
        </div>
      )}

      {status.kind !== 'done' &&
        (typing || status.kind === 'error' ? (
          <form onSubmit={submitTyped} className="flex gap-2">
            <Input
              aria-label="Type the code"
              placeholder="Type the code"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="font-mono"
              autoComplete="off"
            />
            <Button type="submit" disabled={!typed.trim()}>
              Use code
            </Button>
          </form>
        ) : (
          <div className="flex justify-between gap-2">
            <Button size="sm" variant="ghost" onClick={() => setTyping(true)}>
              <Keyboard className="size-4" /> Type it instead
            </Button>
            <Button size="sm" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        ))}
    </div>
  )
}
