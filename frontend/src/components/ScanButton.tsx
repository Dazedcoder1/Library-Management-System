import { useEffect, useRef, useState } from 'react'
import { ScanBarcode } from 'lucide-react'
import { cn } from '../lib/cn'
import { Modal } from './Modal'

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
 * A camera button for a barcode field: opens the back camera, reads the first barcode or QR code it sees,
 * and hands its text to the field. Hidden where the browser can't read barcodes, so typing still works everywhere.
 */
export function ScanButton({ onScan, label = 'Scan a barcode', className }: { onScan: (code: string) => void; label?: string; className?: string }) {
  const [open, setOpen] = useState(false)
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
        <Modal open onClose={() => setOpen(false)} title={label} description="Point the camera at the barcode. It's read as soon as it's in focus.">
          <Scanner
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

function Scanner({ onScan }: { onScan: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const done = useRef(onScan)
  done.current = onScan

  useEffect(() => {
    const Klass = detectorClass()
    if (!Klass) return
    let stream: MediaStream | null = null
    let timer = 0
    let stopped = false
    const detector = new Klass({ formats: FORMATS })

    const look = async () => {
      if (stopped || !video.current) return
      try {
        if (video.current.readyState >= 2) {
          const [hit] = await detector.detect(video.current)
          if (hit?.rawValue && !stopped) {
            stopped = true
            navigator.vibrate?.(60)
            done.current(hit.rawValue.trim())
            return
          }
        }
      } catch {
        /* a frame that couldn't be read; try the next one */
      }
      timer = window.setTimeout(look, 200)
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop())
          return
        }
        stream = s
        if (video.current) {
          video.current.srcObject = s
          void video.current.play().catch(() => undefined)
        }
        look()
      })
      .catch((e: Error) => {
        setError(
          e.name === 'NotAllowedError'
            ? 'The camera is blocked for this site. Allow it in your browser settings, or type the code instead.'
            : 'No camera could be opened. Type the code instead.',
        )
      })

    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  return error ? (
    <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p>
  ) : (
    <div className="relative overflow-hidden rounded-xl bg-black">
      <video ref={video} muted playsInline className="aspect-[4/3] w-full object-cover" />
      <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-lg border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]">
        <div className="animate-scan-line absolute inset-x-2 top-0 h-0.5 bg-rose-500/90" />
      </div>
    </div>
  )
}
