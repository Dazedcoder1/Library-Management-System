import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download, FileUp, ImageUp, Trash2 } from 'lucide-react'
import { apiUrl } from '../api/client'
import { booksApi } from '../api/endpoints'
import type { BookDetail } from '../api/types'
import { useAuth } from '../hooks/auth'
import { useToast } from '../hooks/toast'
import { ConfirmButton } from './ConfirmButton'
import { Button, Card, CardHeader } from './ui'

const COVER_TYPES = '.jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif'
const FILE_TYPES = '.pdf,.epub,.txt,application/pdf,application/epub+zip,text/plain'

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function kindLabel(type: string, name: string) {
  const ext = name.split('.').pop()?.toLowerCase()
  if (type.includes('pdf') || ext === 'pdf') return 'PDF'
  if (type.includes('epub') || ext === 'epub') return 'EPUB'
  if (type.startsWith('text/') || ext === 'txt') return 'Text'
  return ext ? ext.toUpperCase() : 'File'
}

/** A hidden file picker driven by a button. */
function FilePicker({
  accept,
  label,
  icon,
  loading,
  onPick,
  variant = 'outline',
}: {
  accept: string
  label: string
  icon: React.ReactNode
  loading: boolean
  onPick: (file: File) => void
  variant?: 'outline' | 'primary'
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onPick(file)
        }}
      />
      <Button size="sm" variant={variant} loading={loading} onClick={() => input.current?.click()}>
        {icon} {label}
      </Button>
    </>
  )
}

function useBookRefresh(bookId: number) {
  const qc = useQueryClient()
  return (book?: BookDetail) => {
    if (book) qc.setQueryData(['book', bookId], book)
    void qc.invalidateQueries({ queryKey: ['book', bookId] })
    void qc.invalidateQueries({ queryKey: ['books'] })
  }
}

/** Staff button that uploads a new cover picture. */
export function CoverUploadButton({ book }: { book: BookDetail }) {
  const toast = useToast()
  const refresh = useBookRefresh(book.id)
  const upload = useMutation({
    mutationFn: (file: File) => booksApi.uploadCover(book.id, file),
    onSuccess: (b) => {
      toast.success('Cover updated')
      refresh(b)
    },
    onError: (e) => toast.error(e),
  })
  return (
    <FilePicker
      accept={COVER_TYPES}
      label="Change cover"
      icon={<ImageUp className="size-4" />}
      loading={upload.isPending}
      onPick={(f) => upload.mutate(f)}
    />
  )
}

/** The book's own file (PDF, EPUB or text): members download it, staff manage it. */
export function BookFileCard({ book }: { book: BookDetail }) {
  const { user, isStaff } = useAuth()
  const toast = useToast()
  const refresh = useBookRefresh(book.id)
  const [downloading, setDownloading] = useState(false)
  const file = book.file ?? null

  const upload = useMutation({
    mutationFn: (f: File) => booksApi.uploadFile(book.id, f),
    onSuccess: (b) => {
      toast.success('Book file uploaded')
      refresh(b)
    },
    onError: (e) => toast.error(e),
  })

  if (!file && !isStaff) return null

  async function download() {
    setDownloading(true)
    try {
      const link = await booksApi.fileLink(book.id)
      window.location.assign(apiUrl(link.url))
    } catch (e) {
      toast.error(e)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Book file"
        description={
          file
            ? `${kindLabel(file.type, file.name)} · ${formatSize(file.size)}`
            : 'Upload a PDF, EPUB or text file (up to 50 MB) so members can download it.'
        }
      />
      <div className="flex flex-wrap items-center gap-2 px-5 pb-5">
        {file && (
          <p className="mr-auto min-w-0 truncate text-sm font-medium text-slate-800 dark:text-slate-100" title={file.name}>
            {file.name}
          </p>
        )}
        {file && user && (
          <Button size="sm" loading={downloading} onClick={() => void download()}>
            <Download className="size-4" /> Download
          </Button>
        )}
        {file && !user && <p className="text-sm text-slate-500 dark:text-slate-400">Sign in to download it.</p>}
        {isStaff && (
          <FilePicker
            accept={FILE_TYPES}
            label={file ? 'Replace' : 'Upload file'}
            icon={<FileUp className="size-4" />}
            loading={upload.isPending}
            variant={file ? 'outline' : 'primary'}
            onPick={(f) => upload.mutate(f)}
          />
        )}
        {isStaff && file && (
          <ConfirmButton
            variant="outline"
            size="sm"
            title="Remove this file?"
            message={`"${file.name}" will be deleted from storage. Members won't be able to download it.`}
            confirmLabel="Remove file"
            onConfirm={async () => {
              try {
                refresh(await booksApi.removeFile(book.id))
                toast.success('Book file removed')
              } catch (e) {
                toast.error(e)
              }
            }}
          >
            <Trash2 className="size-4 text-rose-500" /> Remove
          </ConfirmButton>
        )}
      </div>
    </Card>
  )
}
