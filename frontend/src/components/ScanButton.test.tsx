import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ScanButton, ScannerPanel } from './ScanButton'

let reads: string[] = []
const stopTrack = vi.fn()
const applyConstraints = vi.fn(async () => {})
let capabilities: Record<string, unknown> = {}

function fakeStream() {
  const track = { stop: stopTrack, getCapabilities: () => capabilities, applyConstraints, kind: 'video' }
  return { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream
}

function installCamera(getUserMedia: () => Promise<MediaStream> = async () => fakeStream()) {
  vi.stubGlobal(
    'BarcodeDetector',
    class {
      async detect() {
        const code = reads.shift()
        return code ? [{ rawValue: code }] : []
      }
    },
  )
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn(getUserMedia), enumerateDevices: vi.fn(async () => []) },
  })
}

beforeEach(() => {
  reads = []
  capabilities = {}
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  stopTrack.mockClear()
  applyConstraints.mockClear()
  // @ts-expect-error test cleanup
  delete navigator.mediaDevices
})

describe('barcode scanner', () => {
  it('hides the scan button where the browser cannot read barcodes', () => {
    render(<ScanButton onScan={() => {}} label="Scan the library card" />)
    expect(screen.queryByRole('button', { name: 'Scan the library card' })).toBeNull()
  })

  it('hands a matching code to the field once and stops the camera', async () => {
    installCamera()
    reads = ['LIB-664981', 'LIB-664981', 'LIB-664981']
    const onScan = vi.fn()
    render(<ScannerPanel expect="card" onScan={onScan} onCancel={() => {}} />)
    await waitFor(() => expect(onScan).toHaveBeenCalledWith('LIB-664981'))
    await new Promise((r) => setTimeout(r, 500))
    expect(onScan).toHaveBeenCalledTimes(1)
    expect(stopTrack).toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('Read LIB-664981')
  })

  it('asks before using a code that looks like the wrong label', async () => {
    installCamera()
    reads = ['9780143127550']
    const onScan = vi.fn()
    render(<ScannerPanel expect="card" onScan={onScan} onCancel={() => {}} />)
    expect(await screen.findByText(/ISBN, not a library card/)).toBeInTheDocument()
    expect(onScan).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Use it anyway' }))
    expect(onScan).toHaveBeenCalledTimes(1)
    expect(onScan).toHaveBeenCalledWith('9780143127550')
  })

  it('scans again from the warning instead of using the code', async () => {
    installCamera()
    reads = ['9780143127550']
    const onScan = vi.fn()
    render(<ScannerPanel expect="card" onScan={onScan} onCancel={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: /Scan again/ }))
    reads = ['LIB-000123']
    await waitFor(() => expect(onScan).toHaveBeenCalledWith('LIB-000123'))
    expect(onScan).toHaveBeenCalledTimes(1)
  })

  it('explains a blocked camera and still takes a typed code', async () => {
    installCamera(() => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })))
    const onScan = vi.fn()
    render(<ScannerPanel onScan={onScan} onCancel={() => {}} />)
    expect(await screen.findByText(/camera is blocked for this site/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Try again/ })).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'Type the code' }), { target: { value: ' BC1216272 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Use code' }))
    expect(onScan).toHaveBeenCalledWith('BC1216272')
  })

  it('offers the torch where the camera has one', async () => {
    installCamera()
    capabilities = { torch: true }
    render(<ScannerPanel onScan={() => {}} onCancel={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: /Torch on/ }))
    await waitFor(() => expect(applyConstraints).toHaveBeenCalledWith({ advanced: [{ torch: true }] }))
    expect(await screen.findByRole('button', { name: /Torch off/ })).toBeInTheDocument()
  })

  it('cancels without using anything', async () => {
    installCamera()
    const onScan = vi.fn()
    const onCancel = vi.fn()
    render(<ScannerPanel onScan={onScan} onCancel={onCancel} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
    expect(onScan).not.toHaveBeenCalled()
  })
})
