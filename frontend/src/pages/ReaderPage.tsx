import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlignJustify, AlignLeft, ArrowLeft, ChevronLeft, ChevronRight, Headphones, Highlighter, List, Minus, Pause, Play, Plus, Type, X } from 'lucide-react'
import { highlightsApi, readingApi } from '../api/endpoints'
import type { Highlight, HighlightColor } from '../api/types'
import { errorMessage } from '../api/client'
import { useAuth } from '../hooks/auth'
import { cn } from '../lib/cn'
import { chapterLabel, parseBook, sectionAt, sectionHtml, sections as toSections, type Section } from '../lib/book'
import { FONTS, fontById } from '../lib/readerFonts'
import { RATES, speechChunks, spokenText, voicesFor } from '../lib/speech'
import { Button, Spinner } from '../components/ui'
import { HighlightSheet, NotesList, SelectionBar } from '../components/ReaderNotes'
import { useToast } from '../hooks/toast'
import { anchorFromSelection, notesText, paintHighlights, quotePicture, shareOrDownload, type Anchor } from '../lib/highlights'

type ReaderTheme = 'white' | 'paper' | 'sepia' | 'dusk' | 'night'
type Spacing = 'tight' | 'normal' | 'loose'
type Margins = 'narrow' | 'normal' | 'wide'
interface Prefs {
  size: number
  theme: ReaderTheme
  font: string
  spacing: Spacing
  margins: Margins
  justify: boolean
  /** Listen mode: speaking speed and the chosen voice (empty for the browser's default). */
  rate: number
  voice: string
}

const PREFS_KEY = 'shelfwise.reader'
const SIZES = [14, 15, 16, 17, 18, 19, 20, 22, 24, 26, 28, 30]
const LEADING: Record<Spacing, number> = { tight: 1.42, normal: 1.58, loose: 1.78 }
const MARGIN: Record<Margins, number> = { narrow: 0.6, normal: 1, wide: 1.5 }
const DEFAULTS: Prefs = { size: 18, theme: 'paper', font: 'literata', spacing: 'normal', margins: 'normal', justify: true, rate: 1, voice: '' }

interface Theme {
  label: string
  paper: string
  ink: string
  muted: string
  desk: string
  accent: string
  dark: boolean
}

const themes: Record<ReaderTheme, Theme> = {
  white: { label: 'White', paper: '#ffffff', ink: '#1d1f23', muted: '#7a7f88', desk: '#e6e4df', accent: '#4f46e5', dark: false },
  paper: { label: 'Paper', paper: '#fbf7ee', ink: '#2b2620', muted: '#8c8270', desk: '#e3dccd', accent: '#8a4b2a', dark: false },
  sepia: { label: 'Sepia', paper: '#f2e6cc', ink: '#463723', muted: '#8d7654', desk: '#d9c9a6', accent: '#8a4b2a', dark: false },
  dusk: { label: 'Dusk', paper: '#2c2b29', ink: '#dcd5c8', muted: '#958d80', desk: '#1c1b1a', accent: '#d6a46a', dark: true },
  night: { label: 'Night', paper: '#111111', ink: '#b9b3a8', muted: '#77726a', desk: '#000000', accent: '#c99a62', dark: true },
}

function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Record<string, unknown>
    const theme = p.theme === 'light' ? 'white' : p.theme === 'dark' ? 'night' : (p.theme as ReaderTheme)
    const font = p.font === 'serif' ? 'literata' : p.font === 'sans' ? 'atkinson' : (p.font as string)
    return {
      size: SIZES.includes(p.size as number) ? (p.size as number) : DEFAULTS.size,
      theme: theme in themes ? theme : DEFAULTS.theme,
      font: FONTS.some((f) => f.id === font) ? font : DEFAULTS.font,
      spacing: (p.spacing as Spacing) in LEADING ? (p.spacing as Spacing) : DEFAULTS.spacing,
      margins: (p.margins as Margins) in MARGIN ? (p.margins as Margins) : DEFAULTS.margins,
      justify: typeof p.justify === 'boolean' ? p.justify : DEFAULTS.justify,
      rate: RATES.includes(p.rate as number) ? (p.rate as number) : DEFAULTS.rate,
      voice: typeof p.voice === 'string' ? p.voice : DEFAULTS.voice,
    }
  } catch {
    return DEFAULTS
  }
}

/** Where the paper and the text sit on the screen. */
interface Geo {
  /** A page on its own fills a phone; on a bigger screen it sits on a desk. */
  desk: boolean
  /** Two facing pages, like an open book. */
  perView: 1 | 2
  paperW: number
  paperH: number
  padX: number
  padTop: number
  padBottom: number
  colW: number
  gap: number
  textW: number
  textH: number
}

function geometry(w: number, h: number, margins: Margins): Geo {
  const desk = w >= 700 && h >= 560
  const spread = desk && w >= 1040 && w >= h * 1.2
  let paperW = w
  let paperH = h
  if (desk) {
    paperH = h - 64 - 72
    paperW = Math.round(spread ? Math.min(w - 64, paperH * 1.5, 1440) : Math.min(w - 48, paperH * 0.74, 760))
  }
  const padX = Math.round((desk ? (spread ? 56 : 64) : 26) * MARGIN[margins])
  const padTop = desk ? 60 : 58
  const padBottom = desk ? 56 : 54
  const textW = Math.max(160, paperW - padX * 2)
  const gap = padX * 2
  const colW = spread ? (textW - gap) / 2 : textW
  const textH = Math.max(160, paperH - padTop - padBottom)
  return { desk, perView: spread ? 2 : 1, paperW, paperH, padX, padTop, padBottom, colW, gap, textW, textH }
}

/** How many pages a laid-out section fills, read from where its last line ends. */
function countPages(el: HTMLElement, geo: Geo): number {
  const last = el.lastElementChild
  if (!last) return 1
  const rects = last.getClientRects()
  const box = el.getBoundingClientRect()
  const right = rects.length ? rects[rects.length - 1].right - box.left : 0
  return Math.max(1, Math.ceil((right - 1) / (geo.colW + geo.gap)))
}

/** The page each block in a laid-out section starts on. */
function blockPages(el: HTMLElement, geo: Geo): { offset: number; page: number }[] {
  const box = el.getBoundingClientRect()
  const out: { offset: number; page: number }[] = []
  for (const child of Array.from(el.children) as HTMLElement[]) {
    if (!child.dataset.o) continue
    const r = child.getClientRects()[0]
    out.push({ offset: Number(child.dataset.o), page: r ? Math.max(0, Math.floor((r.left - box.left + 1) / (geo.colW + geo.gap))) : 0 })
  }
  return out
}

/** The browser's speech voices, which some browsers load a moment after the page. */
function useVoices(on: boolean): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  useEffect(() => {
    if (!on) return
    const synth = window.speechSynthesis
    const load = () => setVoices(synth.getVoices())
    load()
    synth.addEventListener?.('voiceschanged', load)
    return () => synth.removeEventListener?.('voiceschanged', load)
  }, [on])
  return voices
}

function endHtml(sourceUrl: string, signedIn: boolean) {
  const href = /^https:\/\/[^\s"<>]+$/.test(sourceUrl) ? sourceUrl : ''
  return (
    '<div class="end"><b>The end</b>' +
    `<p>${signedIn ? 'This book is now on your finished shelf.' : 'Sign in next time to keep track of the books you finish.'}</p>` +
    (href ? `<p><a href="${href}" target="_blank" rel="noreferrer">From Project Gutenberg</a></p>` : '') +
    '</div>'
  )
}

export default function ReaderPage() {
  const { id } = useParams()
  const bookId = Number(id)
  const { user } = useAuth()
  const qc = useQueryClient()
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const [panel, setPanel] = useState<'chapters' | 'type' | 'notes' | null>(null)
  const [chrome, setChrome] = useState(true)
  const [size, setSize] = useState(() => (typeof window === 'undefined' ? { w: 1024, h: 768 } : { w: window.innerWidth, h: window.innerHeight }))
  const [fontEpoch, setFontEpoch] = useState(0)

  const text = useQuery({ queryKey: ['book-text', bookId], queryFn: () => readingApi.text(bookId), staleTime: Infinity, retry: false })
  const mine = useQuery({ queryKey: ['my-reading'], queryFn: readingApi.mine, enabled: !!user })
  const marks = useQuery({ queryKey: ['highlights', bookId], queryFn: () => highlightsApi.forBook(bookId), enabled: !!user })
  const toast = useToast()

  useEffect(() => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)), [prefs])

  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const font = fontById(prefs.font)
  // Lays the pages out again once the chosen font has arrived.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return
    let live = true
    Promise.all(['400', 'italic 400', '600'].map((w) => document.fonts.load(`${w} 20px ${font.family}`).catch(() => [])))
      .then(() => live && setFontEpoch((n) => n + 1))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [font.family])

  const geo = useMemo(() => geometry(size.w, size.h, prefs.margins), [size, prefs.margins])
  const t = themes[prefs.theme]
  const fontSize = Math.round(prefs.size * font.scale * 10) / 10
  const leading = LEADING[prefs.spacing]
  const layoutKey = `${bookId}|${geo.colW}x${geo.textH}x${geo.perView}|${prefs.font}|${prefs.size}|${prefs.spacing}|${prefs.justify}|${fontEpoch}`

  const sections = useMemo<Section[]>(() => (text.data ? toSections(parseBook(text.data.text, text.data.illustrations ?? [])) : []), [text.data])
  const html = useMemo(() => sections.map((s) => sectionHtml(s)), [sections])
  const endMark = text.data ? endHtml(text.data.sourceUrl, !!user) : ''

  // Where the reader is: a section, and a view (one page, or two facing pages) inside it.
  const [sec, setSec] = useState(0)
  const [view, setView] = useState(0)
  const [restored, setRestored] = useState(false)
  const [params] = useSearchParams()
  const [animate, setAnimate] = useState(false)
  /** The first block on screen, so the place survives a new font, size or screen. */
  const offset = useRef(0)
  /** After a section is laid out: jump to its end, or to a place in it. */
  const pending = useRef<{ end?: boolean; offset?: number } | null>(null)
  const laidOut = useRef('')
  const [counts, setCounts] = useState<(number | undefined)[]>([])

  const pageRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)

  // Opens the book where the reader left off, once both the text and their place have loaded.
  useEffect(() => {
    if (restored || !sections.length || (user && mine.isLoading)) return
    const saved = mine.data?.find((r) => r.bookId === bookId)
    // A link from a highlight (?at=) opens at that passage; otherwise where the reader left off.
    const linked = Number(params.get('at'))
    const at = Number.isInteger(linked) && linked > 0 ? linked : saved && !saved.finishedAt ? saved.position : 0
    offset.current = at
    pending.current = { offset: at }
    setSec(sectionAt(sections, at))
    setView(0)
    setRestored(true)
  }, [restored, sections, user, mine.isLoading, mine.data, bookId, params])

  // Measures the section on screen, then settles which page of it to show.
  useLayoutEffect(() => {
    const el = pageRef.current
    if (!el || !sections.length || !restored) return
    const relayout = laidOut.current !== layoutKey
    laidOut.current = layoutKey
    const pages = countPages(el, geo)
    setCounts((c) => {
      if (!relayout && c[sec] === pages) return c
      const next = relayout ? [] : c.slice()
      next[sec] = pages
      return next
    })
    const views = Math.ceil(pages / geo.perView)
    const want = pending.current ?? (relayout ? { offset: offset.current } : null)
    pending.current = null
    let v = Math.min(view, views - 1)
    const list = blockPages(el, geo)
    if (want?.end) v = views - 1
    else if (want?.offset !== undefined) {
      let page = 0
      for (const b of list) if (b.offset <= want.offset) page = b.page
      v = Math.min(views - 1, Math.floor(page / geo.perView))
    }
    if (v !== view) {
      setAnimate(false)
      setView(v)
    }
    if (want?.offset !== undefined) offset.current = want.offset
    else {
      const first = v * geo.perView
      const here = list.find((b) => b.page >= first && b.page < first + geo.perView) ?? [...list].reverse().find((b) => b.page < first)
      if (here) offset.current = here.offset
    }
  }, [sec, view, layoutKey, sections, restored, geo])

  // Counts the pages of every other section in the background, for page numbers and the slider.
  useEffect(() => {
    const el = measureRef.current
    if (!el || !sections.length) return
    let i = 0
    let timer = 0
    const step = () => {
      const start = performance.now()
      const found: [number, number][] = []
      while (i < sections.length && performance.now() - start < 24) {
        el.innerHTML = html[i] + (i === sections.length - 1 ? endMark : '')
        found.push([i, countPages(el, geo)])
        i++
      }
      el.innerHTML = ''
      setCounts((c) => {
        const next = c.slice()
        for (const [k, v] of found) if (next[k] === undefined) next[k] = v
        return next
      })
      if (i < sections.length) timer = window.setTimeout(step, 16)
    }
    timer = window.setTimeout(step, 150)
    return () => window.clearTimeout(timer)
  }, [layoutKey, sections, html, endMark, geo])

  // Pages in each section, measured or (until then) estimated from those measured so far.
  const pagesIn = useMemo(() => {
    let chars = 0
    let pages = 0
    sections.forEach((s, i) => {
      if (counts[i]) {
        chars += s.chars
        pages += counts[i]!
      }
    })
    const perPage = pages ? chars / pages : (geo.colW / (fontSize * 0.5)) * (geo.textH / (fontSize * leading)) * 1.1
    return sections.map((s, i) => counts[i] ?? Math.max(1, Math.ceil(s.chars / perPage)))
  }, [sections, counts, geo, fontSize, leading])

  const pagesBefore = useMemo(() => {
    const out = [0]
    for (let i = 0; i < pagesIn.length; i++) out.push(out[i] + pagesIn[i])
    return out
  }, [pagesIn])
  const viewsIn = useCallback((i: number) => Math.ceil((pagesIn[i] ?? 1) / geo.perView), [pagesIn, geo.perView])
  const total = pagesBefore[pagesBefore.length - 1] || 1
  const firstPage = (pagesBefore[sec] ?? 0) + view * geo.perView + 1
  const lastSection = sec === sections.length - 1
  const atEnd = lastSection && view >= viewsIn(sec) - 1
  const percent = atEnd ? 100 : Math.min(99, Math.round(((firstPage + geo.perView - 1) / total) * 100))

  // Saves the reader's place a moment after they stop turning pages.
  useEffect(() => {
    if (!user || !restored || !sections.length) return
    const timer = setTimeout(() => {
      const pct = atEnd ? 100 : Math.min(99.99, Math.round(((firstPage + geo.perView - 1) / total) * 10000) / 100)
      readingApi
        .save(bookId, { position: offset.current, percent: pct })
        .then(() => {
          qc.invalidateQueries({ queryKey: ['my-reading'], refetchType: 'none' })
          qc.invalidateQueries({ queryKey: ['book', bookId] })
          qc.invalidateQueries({ queryKey: ['my-stats'] })
        })
        .catch(() => undefined)
    }, 1200)
    return () => clearTimeout(timer)
  }, [sec, view, user, restored, sections.length, bookId, qc, atEnd, firstPage, total, geo.perView])

  /** Set when the reader turns the page themselves, so listen mode carries on from the new page. */
  const userMoved = useRef(false)

  const next = useCallback(() => {
    userMoved.current = true
    if (view < viewsIn(sec) - 1) {
      setAnimate(true)
      setView(view + 1)
    } else if (sec < sections.length - 1) {
      setAnimate(false)
      setSec(sec + 1)
      setView(0)
    } else return
    if (!geo.desk) setChrome(false)
  }, [view, sec, sections.length, viewsIn, geo.desk])

  const prev = useCallback(() => {
    userMoved.current = true
    if (view > 0) {
      setAnimate(true)
      setView(view - 1)
    } else if (sec > 0) {
      setAnimate(false)
      pending.current = { end: true }
      setSec(sec - 1)
      setView(0)
    } else return
    if (!geo.desk) setChrome(false)
  }, [view, sec, geo.desk])

  const goOffset = (at: number) => {
    userMoved.current = true
    setAnimate(false)
    offset.current = at
    pending.current = { offset: at }
    setSec(sectionAt(sections, at))
    setView(0)
  }

  const goPage = (page: number) => {
    userMoved.current = true
    let s = 0
    while (s < pagesIn.length - 1 && pagesBefore[s + 1] <= page) s++
    setAnimate(false)
    setSec(s)
    setView(Math.min(viewsIn(s) - 1, Math.floor((page - pagesBefore[s]) / geo.perView)))
  }


  // Listen mode: the book read aloud a block at a time, with the pages turning to follow the voice.
  const canListen = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
  const [listening, setListening] = useState(false)
  const [paused, setPaused] = useState(false)
  const [speakIdx, setSpeakIdx] = useState<number | null>(null)
  const [spokenFrac, setSpokenFrac] = useState(0)
  const chunkNow = useRef(0)
  const lastIdx = useRef<number | null>(null)
  const utterance = useRef<SpeechSynthesisUtterance | null>(null)
  const allVoices = useVoices(canListen)
  const voices = useMemo(() => voicesFor(allVoices, 'en'), [allVoices])
  const allBlocks = useMemo(() => sections.flatMap((s) => s.blocks), [sections])
  /** Where each section's blocks start in the list of all blocks, and the section of each block. */
  const { sectionStart, blockSection } = useMemo(() => {
    const start: number[] = []
    const of: number[] = []
    sections.forEach((s, i) => {
      start.push(of.length)
      for (let k = 0; k < s.blocks.length; k++) of.push(i)
    })
    return { sectionStart: start, blockSection: of }
  }, [sections])

  /** The first block on the page in view. */
  const firstOnView = useCallback(() => {
    const from = sectionStart[sec] ?? 0
    const blocks = sections[sec]?.blocks ?? []
    const k = blocks.findIndex((b) => b.offset >= offset.current)
    return from + Math.max(0, k)
  }, [sectionStart, sections, sec])

  const stopListening = useCallback(() => {
    setListening(false)
    setPaused(false)
    setSpeakIdx(null)
    lastIdx.current = null
    if (canListen) window.speechSynthesis.cancel()
  }, [canListen])

  const startListening = () => {
    userMoved.current = false
    chunkNow.current = 0
    lastIdx.current = null
    setSpokenFrac(0)
    setSpeakIdx(firstOnView())
    setPaused(false)
    setListening(true)
  }

  // Speaks the current block, sentence by sentence, then moves on to the next one.
  useEffect(() => {
    if (!listening || paused || speakIdx === null) return
    const block = allBlocks[speakIdx]
    if (!block) {
      stopListening()
      return
    }
    const synth = window.speechSynthesis
    const parts = speechChunks(spokenText(block))
    const total = parts.reduce((n, p) => n + p.length, 0) || 1
    // Picking up the same block again (after a pause or a new speed) starts from the sentence it was on.
    let k = lastIdx.current === speakIdx ? Math.min(chunkNow.current, Math.max(0, parts.length - 1)) : 0
    lastIdx.current = speakIdx
    let live = true
    const advance = () => {
      if (!live) return
      chunkNow.current = 0
      setSpokenFrac(0)
      if (speakIdx + 1 < allBlocks.length) setSpeakIdx(speakIdx + 1)
      else stopListening()
    }
    if (!parts.length) {
      const timer = window.setTimeout(advance, 200)
      return () => {
        live = false
        window.clearTimeout(timer)
      }
    }
    const voice = voices.find((v) => v.voiceURI === prefs.voice)
    const say = () => {
      chunkNow.current = k
      setSpokenFrac(parts.slice(0, k).reduce((n, p) => n + p.length, 0) / total)
      const u = new SpeechSynthesisUtterance(parts[k])
      u.lang = voice?.lang ?? 'en'
      if (voice) u.voice = voice
      u.rate = prefs.rate
      u.onend = () => {
        if (!live) return
        k++
        if (k < parts.length) say()
        else advance()
      }
      u.onerror = (e) => {
        if (!live || e.error === 'interrupted' || e.error === 'canceled') return
        stopListening()
      }
      utterance.current = u
      synth.speak(u)
    }
    synth.cancel()
    say()
    return () => {
      live = false
      synth.cancel()
    }
  }, [listening, paused, speakIdx, allBlocks, prefs.rate, prefs.voice, voices, stopListening])

  // Marks the block being read and turns to the page where the voice is.
  useEffect(() => {
    const el = pageRef.current
    if (!el) return
    el.querySelectorAll('[data-speaking]').forEach((n) => n.removeAttribute('data-speaking'))
    if (!listening || speakIdx === null) return
    if (userMoved.current) {
      userMoved.current = false
      const from = firstOnView()
      if (from !== speakIdx) {
        chunkNow.current = 0
        setSpokenFrac(0)
        setSpeakIdx(from)
        return
      }
    }
    const s = blockSection[speakIdx]
    if (s === undefined) return
    if (s !== sec) {
      setAnimate(false)
      pending.current = { offset: allBlocks[speakIdx].offset }
      setSec(s)
      setView(0)
      return
    }
    const node = el.children[speakIdx - sectionStart[s]] as HTMLElement | undefined
    if (!node) return
    node.setAttribute('data-speaking', '')
    // A paragraph can run over several pages: follow it by how much of it has been read.
    const rects = Array.from(node.getClientRects()).filter((r) => r.height > 0)
    if (!rects.length) return
    const box = el.getBoundingClientRect()
    let left = rects[0].left
    let target = spokenFrac * rects.reduce((n, r) => n + r.height, 0)
    for (const r of rects) {
      left = r.left
      if (target < r.height) break
      target -= r.height
    }
    const page = Math.max(0, Math.floor((left - box.left + 1) / (geo.colW + geo.gap)))
    const v = Math.min(viewsIn(sec) - 1, Math.floor(page / geo.perView))
    if (v !== view) {
      setAnimate(true)
      setView(v)
    }
  }, [listening, speakIdx, spokenFrac, sec, view, layoutKey, geo, viewsIn, blockSection, sectionStart, allBlocks, firstOnView])

  // Keeps the screen awake while reading aloud, and offers play and pause on the lock screen.
  useEffect(() => {
    if (!listening || paused) return
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    nav.wakeLock
      ?.request('screen')
      .then((l) => (lock = l))
      .catch(() => undefined)
    return () => {
      lock?.release().catch(() => undefined)
    }
  }, [listening, paused])

  useEffect(() => {
    if (!listening || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined' || !text.data) return
    const ms = navigator.mediaSession
    ms.metadata = new MediaMetadata({ title: text.data.title, artist: text.data.authors, album: 'Shelfwise' })
    ms.setActionHandler('play', () => setPaused(false))
    ms.setActionHandler('pause', () => setPaused(true))
    ms.setActionHandler('stop', stopListening)
    return () => {
      ms.setActionHandler('play', null)
      ms.setActionHandler('pause', null)
      ms.setActionHandler('stop', null)
    }
  }, [listening, text.data, stopListening])

  // Highlights and notes: select words on the page to mark them; tap a mark to add a note.
  const highlights = useMemo(() => marks.data ?? [], [marks.data])
  const [picked, setPicked] = useState<{ anchor: Anchor; rect: DOMRect } | null>(null)
  const [editing, setEditing] = useState<{ id: number; note: boolean } | null>(null)
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

  useEffect(() => {
    const el = pageRef.current
    if (el) paintHighlights(el, highlights)
  }, [highlights, sec, layoutKey, restored])

  useEffect(() => {
    let timer = 0
    const onChange = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const el = pageRef.current
        const sel = window.getSelection()
        const anchor = el ? anchorFromSelection(el, sel) : null
        setPicked(anchor && sel ? { anchor, rect: sel.getRangeAt(0).getBoundingClientRect() } : null)
      }, 200)
    }
    document.addEventListener('selectionchange', onChange)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('selectionchange', onChange)
    }
  }, [])

  const refreshMarks = () => qc.invalidateQueries({ queryKey: ['highlights', bookId] })
  const addHighlight = async (color: HighlightColor, withNote: boolean) => {
    if (!picked) return
    try {
      const h = await highlightsApi.add({ bookId, ...picked.anchor, color })
      window.getSelection()?.removeAllRanges()
      setPicked(null)
      qc.setQueryData<Highlight[]>(['highlights', bookId], (old) => [...(old ?? []), h])
      refreshMarks()
      if (withNote) setEditing({ id: h.id, note: true })
    } catch (e) {
      toast.error(e)
    }
  }
  const changeHighlight = async (id: number, body: { note?: string | null; color?: HighlightColor }) => {
    try {
      const h = await highlightsApi.update(id, body)
      qc.setQueryData<Highlight[]>(['highlights', bookId], (old) => (old ?? []).map((x) => (x.id === id ? h : x)))
      if (body.note !== undefined) toast.success('Note saved')
    } catch (e) {
      toast.error(e)
    }
  }
  const removeHighlight = async (id: number) => {
    try {
      await highlightsApi.remove(id)
      qc.setQueryData<Highlight[]>(['highlights', bookId], (old) => (old ?? []).filter((x) => x.id !== id))
      setEditing(null)
    } catch (e) {
      toast.error(e)
    }
  }
  const shareQuote = async (quote: string) => {
    if (!text.data) return
    try {
      const t0 = themes[prefs.theme]
      const blob = await quotePicture({ quote, title: text.data.title, authors: text.data.authors, font: fontById(prefs.font).family, paper: t0.paper, ink: t0.ink, accent: t0.accent, muted: t0.muted })
      const how = await shareOrDownload(blob, `${text.data.title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60)}-quote.png`)
      if (how === 'saved') toast.success('Quote picture saved')
    } catch {
      toast.error("Couldn't make the quote picture.")
    }
  }
  const copyText = async (value: string, done: string) => {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(done)
    } catch {
      toast.error("Couldn't copy. Your browser didn't allow it.")
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
        e.preventDefault()
        next()
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
        e.preventDefault()
        prev()
      } else if (e.key === 'Escape') setPanel(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [next, prev])

  // Swipe or tap the edges of the page to turn it; tap the middle to show or hide the controls.
  const touch = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const onTouchStart = (e: React.TouchEvent) => {
    swiped.current = false
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!touch.current) return
    const dx = e.changedTouches[0].clientX - touch.current.x
    const dy = e.changedTouches[0].clientY - touch.current.y
    touch.current = null
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      swiped.current = true
      if (dx < 0) next()
      else prev()
    }
  }
  const onTap = (e: React.MouseEvent) => {
    if (swiped.current) {
      swiped.current = false
      return
    }
    if ((e.target as HTMLElement).closest('a')) return
    if (window.getSelection?.()?.toString()) return
    const mark = (e.target as HTMLElement).closest('mark.hl') as HTMLElement | null
    if (mark?.dataset.h) {
      setEditing({ id: Number(mark.dataset.h), note: false })
      return
    }
    const x = e.clientX / window.innerWidth
    if (x < 0.3) prev()
    else if (x > 0.7) next()
    else if (!geo.desk) setChrome((c) => !c)
  }

  const chapters = text.data?.chapters ?? []
  const chapterIndex = chapters.reduce((found, c, i) => (c.offset <= offset.current + 5 ? i : found), -1)
  const chapterTitle = chapterIndex >= 0 ? chapterLabel(chapters[chapterIndex].title) : ''
  const opensChapter = view === 0 && sections[sec]?.blocks[0]?.kind === 'heading'

  if (text.isLoading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3" style={{ background: t.paper, color: t.muted }}>
        <Spinner className="size-7" />
        <p className="text-sm">Opening the book…</p>
      </div>
    )
  }

  if (text.isError || !text.data) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-slate-50 px-6 text-center dark:bg-slate-950">
        <p className="max-w-md text-slate-700 dark:text-slate-200">{errorMessage(text.error)}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link to={`/books/${bookId}`}>
            <Button variant="outline">
              <ArrowLeft className="size-4" /> Back to the book
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  const title = text.data.title
  const columns: React.CSSProperties = {
    fontFamily: font.family,
    fontSize,
    lineHeight: leading,
    width: geo.textW,
    height: geo.textH,
    columnCount: geo.perView,
    columnGap: geo.gap,
    columnFill: 'auto',
    // Pictures get a fixed height, so the pages don't move when they finish loading.
    ['--fig-h' as string]: `${Math.round(geo.textH * 0.6)}px`,
  }
  const showChrome = chrome || geo.desk
  const bar = cn('fixed inset-x-0 z-20 transition-all duration-300', showChrome ? 'opacity-100' : 'pointer-events-none opacity-0')
  const barColor = geo.desk ? t.desk : t.paper
  const iconBtn = 'rounded-full p-2 transition hover:bg-black/5 active:scale-90'
  const line = t.dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.1)'

  return (
    <div
      className="fixed inset-0 select-none overflow-hidden transition-colors duration-300 sm:select-text"
      style={{ ['--paper' as string]: t.paper, ['--ink' as string]: t.ink, ['--muted' as string]: t.muted, ['--accent' as string]: t.accent, background: geo.desk ? t.desk : t.paper, color: t.ink }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {/* The page */}
      <div className={cn('absolute inset-x-0 flex justify-center', geo.desk ? 'top-16 bottom-[72px]' : 'inset-y-0')} onClick={onTap}>
        <div
          className={cn('relative overflow-hidden', geo.desk && 'rounded-[3px]')}
          style={{
            width: geo.paperW,
            height: geo.paperH,
            background: t.paper,
            boxShadow: geo.desk ? (t.dark ? '0 18px 50px rgba(0,0,0,.6)' : '0 1px 2px rgba(60,40,10,.10), 0 18px 50px rgba(60,40,10,.18)') : undefined,
            backgroundImage:
              geo.perView === 2 ? `linear-gradient(to right, transparent 46%, rgba(0,0,0,${t.dark ? 0.35 : 0.07}) 50%, transparent 54%)` : undefined,
          }}
        >
          {/* Running heads: the book on the left page, the chapter on the right */}
          {Array.from({ length: geo.perView }, (_, i) => (
            <p
              key={`h${i}`}
              aria-hidden="true"
              className="absolute truncate text-center text-[0.68rem] uppercase tracking-[0.18em]"
              style={{
                top: geo.desk ? 26 : 22,
                left: geo.padX + i * (geo.colW + geo.gap),
                width: geo.colW,
                color: t.muted,
                fontFamily: font.family,
                visibility: opensChapter && i === 0 ? 'hidden' : 'visible',
              }}
            >
              {geo.perView === 2 && i === 0 ? title : chapterTitle || title}
            </p>
          ))}

          <div className="absolute overflow-hidden" style={{ top: geo.padTop, left: geo.padX, width: geo.textW, height: geo.textH }}>
            <div
              key={`${sec}|${layoutKey}`}
              ref={pageRef}
              lang="en"
              data-justify={prefs.justify}
              data-testid="book-page"
              className={cn('book relative select-text', !animate && 'animate-page-in')}
              style={{
                ...columns,
                transform: `translateX(${-view * geo.perView * (geo.colW + geo.gap)}px)`,
                transition: animate ? 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
              }}
              aria-live="polite"
              dangerouslySetInnerHTML={{ __html: (html[sec] ?? '') + (lastSection ? endMark : '') }}
            />
          </div>

          {/* Page numbers */}
          {Array.from({ length: geo.perView }, (_, i) => (
            <p
              key={`f${i}`}
              aria-hidden="true"
              className="absolute text-center text-xs tabular-nums"
              style={{
                bottom: geo.desk ? 22 : 20,
                left: geo.padX + i * (geo.colW + geo.gap),
                width: geo.colW,
                color: t.muted,
                fontFamily: font.family,
                visibility: firstPage + i <= (pagesBefore[sec + 1] ?? total) ? 'visible' : 'hidden',
              }}
            >
              {firstPage + i}
            </p>
          ))}
        </div>
      </div>

      {/* Hidden copy of the page, used to count pages */}
      <div
        ref={measureRef}
        aria-hidden="true"
        lang="en"
        data-justify={prefs.justify}
        className="book pointer-events-none fixed"
        style={{ ...columns, left: -20000, top: 0, visibility: 'hidden' }}
      />

      {/* Top bar */}
      <header className={cn(bar, 'top-0', !showChrome && '-translate-y-2')} style={{ background: barColor }}>
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-1 px-2 font-sans">
          <Link to={`/books/${bookId}`} className={iconBtn} style={{ color: t.muted }} aria-label="Close the reader">
            <ArrowLeft className="size-5" />
          </Link>
          <div className="min-w-0 flex-1 px-1">
            <p className="truncate text-sm font-semibold">{title}</p>
            <p className="truncate text-xs" style={{ color: t.muted }}>
              {text.data.authors}
            </p>
          </div>
          {!user && (
            <Link
              to="/login"
              className="mr-1 shrink-0 rounded-full border px-2.5 py-1 text-xs"
              style={{ borderColor: line, color: t.muted }}
              title="Sign in to save your place"
            >
              Sign in to save
            </Link>
          )}
          {canListen && (
            <button
              type="button"
              onClick={listening ? stopListening : startListening}
              aria-pressed={listening}
              className={iconBtn}
              style={{ color: listening ? t.accent : t.muted }}
              aria-label={listening ? 'Stop reading aloud' : 'Listen'}
              title={listening ? 'Stop reading aloud' : 'Listen'}
            >
              <Headphones className="size-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setPanel(panel === 'notes' ? null : 'notes')}
            aria-expanded={panel === 'notes'}
            className={iconBtn}
            style={{ color: t.muted }}
            aria-label="Highlights and notes"
            title="Highlights and notes"
          >
            <Highlighter className="size-5" />
          </button>
          {chapters.length > 0 && (
            <button
              type="button"
              onClick={() => setPanel(panel === 'chapters' ? null : 'chapters')}
              aria-expanded={panel === 'chapters'}
              className={iconBtn}
              style={{ color: t.muted }}
              aria-label="Chapters"
            >
              <List className="size-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setPanel(panel === 'type' ? null : 'type')}
            aria-expanded={panel === 'type'}
            className={iconBtn}
            style={{ color: t.muted }}
            aria-label="Text settings"
          >
            <Type className="size-5" />
          </button>
        </div>
      </header>

      {/* Bottom bar */}
      <footer className={cn(bar, 'bottom-0', !showChrome && 'translate-y-2')} style={{ background: barColor }}>
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-2 font-sans">
          <button type="button" onClick={prev} disabled={sec === 0 && view === 0} className={cn(iconBtn, 'disabled:opacity-30')} aria-label="Previous page">
            <ChevronLeft className="size-5" />
          </button>
          <input
            type="range"
            min={0}
            max={Math.max(0, total - 1)}
            value={Math.min(total - 1, firstPage - 1)}
            onChange={(e) => goPage(Number(e.target.value))}
            aria-label="Page"
            className="h-1 min-w-0 flex-1 cursor-pointer"
            style={{ accentColor: t.accent }}
          />
          <span className="whitespace-nowrap text-right text-xs tabular-nums" style={{ color: t.muted }}>
            {geo.perView === 2 && firstPage < total ? `${firstPage}–${firstPage + 1}` : firstPage} of {total} · {percent}%
          </span>
          <button type="button" onClick={next} disabled={atEnd} className={cn(iconBtn, 'disabled:opacity-30')} aria-label="Next page">
            <ChevronRight className="size-5" />
          </button>
        </div>
      </footer>

      {picked && !editing && (
        <SelectionBar
          rect={picked.rect}
          below={coarse}
          theme={t}
          signedIn={!!user}
          onColor={(c) => addHighlight(c, false)}
          onNote={() => addHighlight('yellow', true)}
          onPicture={() => shareQuote(picked.anchor.quote)}
          onCopy={() => copyText(`“${picked.anchor.quote}”\n— ${title}, ${text.data?.authors ?? ''}`, 'Copied')}
        />
      )}
      {editing && highlights.find((h) => h.id === editing.id) && (
        <HighlightSheet
          highlight={highlights.find((h) => h.id === editing.id)!}
          theme={t}
          font={font.family}
          focusNote={editing.note}
          onClose={() => setEditing(null)}
          onSave={(note) => changeHighlight(editing.id, { note: note.trim() || null })}
          onColor={(color) => changeHighlight(editing.id, { color })}
          onPicture={() => shareQuote(highlights.find((h) => h.id === editing.id)!.quote)}
          onDelete={() => removeHighlight(editing.id)}
        />
      )}

      {/* Listen mode controls */}
      {listening && (
        <div className={cn('fixed left-1/2 z-20 -translate-x-1/2 font-sans transition-all duration-300', showChrome ? 'bottom-16' : 'bottom-4')}>
          <div className="flex items-center gap-1 rounded-full border py-1 pl-1 pr-2 shadow-lg" style={{ background: t.paper, borderColor: line, color: t.ink }}>
            <button type="button" onClick={() => setPaused((p) => !p)} className={iconBtn} style={{ color: t.accent }} aria-label={paused ? 'Resume reading aloud' : 'Pause reading aloud'}>
              {paused ? <Play className="size-5" /> : <Pause className="size-5" />}
            </button>
            <button
              type="button"
              onClick={() => setPrefs({ ...prefs, rate: RATES[(RATES.indexOf(prefs.rate) + 1) % RATES.length] })}
              className="rounded-full px-2 py-1 text-xs font-semibold tabular-nums hover:bg-black/5"
              aria-label="Reading speed"
              title="Reading speed"
            >
              {prefs.rate}×
            </button>
            {voices.length > 1 && (
              <select
                value={prefs.voice}
                onChange={(e) => setPrefs({ ...prefs, voice: e.target.value })}
                aria-label="Voice"
                className="max-w-[9.5rem] truncate rounded bg-transparent py-1 text-xs"
                style={{ color: t.ink }}
              >
                <option value="">Default voice</option>
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}
            <button type="button" onClick={stopListening} className={iconBtn} style={{ color: t.muted }} aria-label="Stop reading aloud">
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {panel && (
        <div className="fixed inset-0 z-30 font-sans" onClick={() => setPanel(null)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-slide-down absolute right-2 top-14 flex max-h-[calc(100dvh-5rem)] w-[min(24rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-2xl border shadow-2xl"
            style={{ background: t.paper, color: t.ink, borderColor: line }}
          >
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: line }}>
              <p className="text-sm font-semibold">{panel === 'chapters' ? 'Contents' : panel === 'notes' ? `Highlights and notes${highlights.length ? ` (${highlights.length})` : ''}` : 'Reading settings'}</p>
              <button type="button" onClick={() => setPanel(null)} className="rounded p-1" style={{ color: t.muted }} aria-label="Close">
                <X className="size-4" />
              </button>
            </div>
            {panel === 'chapters' ? (
              <ol className="overflow-y-auto py-1">
                {chapters.map((c, i) => (
                  <li key={c.offset}>
                    <button
                      type="button"
                      onClick={() => {
                        goOffset(c.offset)
                        setPanel(null)
                      }}
                      className="w-full px-4 py-2.5 text-left text-[15px] hover:bg-black/5"
                      style={{ fontFamily: font.family, color: i === chapterIndex ? t.accent : undefined, fontWeight: i === chapterIndex ? 600 : undefined }}
                    >
                      {chapterLabel(c.title)}
                    </button>
                  </li>
                ))}
              </ol>
            ) : panel === 'notes' ? (
              <NotesList
                list={highlights}
                theme={t}
                font={font.family}
                signedIn={!!user}
                onGo={(h) => {
                  goOffset(h.startBlock)
                  setPanel(null)
                }}
                onOpen={(h) => {
                  setPanel(null)
                  setEditing({ id: h.id, note: true })
                }}
                onCopyAll={() => copyText(notesText(title, text.data?.authors ?? '', highlights), 'Notes copied')}
              />
            ) : (
              <TypePanel prefs={prefs} setPrefs={setPrefs} theme={t} />
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Choice({ on, onClick, children, theme }: { on: boolean; onClick: () => void; children: React.ReactNode; theme: Theme }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs transition"
      style={{ borderColor: on ? theme.accent : theme.dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.1)', color: on ? theme.accent : undefined, fontWeight: on ? 600 : undefined }}
    >
      {children}
    </button>
  )
}

function Lines({ gap }: { gap: number }) {
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <rect key={i} x="1" y={7 - gap + i * gap} width="14" height="1.6" rx="0.8" fill="currentColor" />
      ))}
    </svg>
  )
}

function TypePanel({ prefs, setPrefs, theme }: { prefs: Prefs; setPrefs: (p: Prefs) => void; theme: Theme }) {
  const set = (p: Partial<Prefs>) => setPrefs({ ...prefs, ...p })
  const i = SIZES.indexOf(prefs.size)
  const label = 'mb-2 text-[11px] font-semibold uppercase tracking-wider'
  const line = theme.dark ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.1)'
  return (
    <div className="space-y-5 overflow-y-auto p-4">
      <section>
        <p className={label} style={{ color: theme.muted }}>
          Font
        </p>
        <div className="grid grid-cols-2 gap-2">
          {FONTS.map((f) => {
            const on = prefs.font === f.id
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                onClick={() => set({ font: f.id })}
                className="rounded-xl border px-3 py-2 text-left transition"
                style={{ borderColor: on ? theme.accent : line, boxShadow: on ? `0 0 0 1px ${theme.accent}` : undefined }}
              >
                <span className="block truncate leading-tight" style={{ fontFamily: f.family, fontSize: Math.round(17 * f.scale), color: on ? theme.accent : undefined }}>
                  {f.name}
                </span>
                <span className="block truncate text-[11px]" style={{ color: theme.muted }}>
                  {f.note}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section>
        <p className={label} style={{ color: theme.muted }}>
          Size
        </p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Smaller text"
            disabled={i <= 0}
            onClick={() => set({ size: SIZES[Math.max(0, i - 1)] })}
            className="rounded-lg border p-2 disabled:opacity-40"
            style={{ borderColor: line }}
          >
            <Minus className="size-4" />
          </button>
          <input
            type="range"
            min={0}
            max={SIZES.length - 1}
            value={i}
            onChange={(e) => set({ size: SIZES[Number(e.target.value)] })}
            aria-label="Text size"
            className="h-1 min-w-0 flex-1"
            style={{ accentColor: theme.accent }}
          />
          <button
            type="button"
            aria-label="Larger text"
            disabled={i >= SIZES.length - 1}
            onClick={() => set({ size: SIZES[Math.min(SIZES.length - 1, i + 1)] })}
            className="rounded-lg border p-2 disabled:opacity-40"
            style={{ borderColor: line }}
          >
            <Plus className="size-4" />
          </button>
          <span className="w-6 text-right text-sm tabular-nums">{prefs.size}</span>
        </div>
      </section>

      <section>
        <p className={label} style={{ color: theme.muted }}>
          Line spacing
        </p>
        <div className="flex gap-2">
          <Choice theme={theme} on={prefs.spacing === 'tight'} onClick={() => set({ spacing: 'tight' })}>
            <Lines gap={3.5} /> Compact
          </Choice>
          <Choice theme={theme} on={prefs.spacing === 'normal'} onClick={() => set({ spacing: 'normal' })}>
            <Lines gap={4.5} /> Normal
          </Choice>
          <Choice theme={theme} on={prefs.spacing === 'loose'} onClick={() => set({ spacing: 'loose' })}>
            <Lines gap={5.5} /> Relaxed
          </Choice>
        </div>
      </section>

      <section>
        <p className={label} style={{ color: theme.muted }}>
          Margins
        </p>
        <div className="flex gap-2">
          {(['narrow', 'normal', 'wide'] as const).map((m) => (
            <Choice key={m} theme={theme} on={prefs.margins === m} onClick={() => set({ margins: m })}>
              {m[0].toUpperCase() + m.slice(1)}
            </Choice>
          ))}
        </div>
      </section>

      <section>
        <p className={label} style={{ color: theme.muted }}>
          Alignment
        </p>
        <div className="flex gap-2">
          <Choice theme={theme} on={prefs.justify} onClick={() => set({ justify: true })}>
            <AlignJustify className="size-4" /> Justified
          </Choice>
          <Choice theme={theme} on={!prefs.justify} onClick={() => set({ justify: false })}>
            <AlignLeft className="size-4" /> Left
          </Choice>
        </div>
      </section>

      <section>
        <p className={label} style={{ color: theme.muted }}>
          Page colour
        </p>
        <div className="flex justify-between gap-2">
          {(Object.keys(themes) as ReaderTheme[]).map((k) => {
            const on = prefs.theme === k
            return (
              <button key={k} type="button" aria-pressed={on} onClick={() => set({ theme: k })} className="flex flex-1 flex-col items-center gap-1 text-[11px]">
                <span
                  className="flex size-10 items-center justify-center rounded-full border-2 text-sm transition-transform hover:scale-110"
                  style={{ background: themes[k].paper, color: themes[k].ink, borderColor: on ? theme.accent : 'rgba(128,128,128,.35)', fontFamily: 'Georgia, serif' }}
                >
                  Aa
                </span>
                <span style={{ color: on ? theme.accent : theme.muted }}>{themes[k].label}</span>
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )
}
