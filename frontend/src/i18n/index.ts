import { useSyncExternalStore } from 'react'
import { buildDictionary, translateText, type Dictionary } from './translate'

export type Lang = 'en' | 'hi' | 'bn'

export const LANGUAGES: { code: Lang; name: string; english: string }[] = [
  { code: 'en', name: 'English', english: 'English' },
  { code: 'hi', name: 'हिन्दी', english: 'Hindi' },
  { code: 'bn', name: 'বাংলা', english: 'Bengali' },
]

const KEY = 'shelfwise.lang'
const LOCALES: Record<Lang, string | undefined> = { en: undefined, hi: 'hi-IN', bn: 'bn-IN' }

function stored(): Lang {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'hi' || v === 'bn' || v === 'en') return v
  } catch {
    // Storage can be blocked; English it is.
  }
  return 'en'
}

let current: Lang = typeof window === 'undefined' ? 'en' : stored()
const listeners = new Set<() => void>()

export const getLang = () => current

/** The locale for dates and numbers in the chosen language (undefined means the browser's own). */
export const currentLocale = () => LOCALES[current]

export function useLang(): Lang {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => current,
    () => 'en',
  )
}

// ---- The page translator ---------------------------------------------------

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt']
/** Elements whose own text is never changed (their placeholders and titles still are). */
const NO_TEXT = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT'])
const SKIP = '[translate="no"],.notranslate,.book,[contenteditable="true"]'

interface Done {
  orig: string
  out: string
}

const texts = new WeakMap<Text, Done>()
const attrs = new WeakMap<Element, Record<string, Done>>()
let dict: Dictionary | null = null
let observer: MutationObserver | null = null

function skipped(el: Element | null, forText = true): boolean {
  if (!el) return true
  if (forText && NO_TEXT.has(el.tagName)) return true
  return el.closest(SKIP) !== null
}

interface Group {
  nodes: Node[]
  orig: string[]
  out: string[]
}

/**
 * Elements whose text is split into parts, like "{a} of {b} copies", are translated
 * as one phrase. Icons and other elements without text may sit among the parts.
 */
const groups = new WeakMap<Element, Group>()

const textChildren = (el: Element) => Array.from(el.childNodes).filter((n): n is Text => n.nodeType === Node.TEXT_NODE)

function isTextGroup(el: Element | null): el is Element {
  if (!el) return false
  let count = 0
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) count++
    else if (child.nodeType === Node.ELEMENT_NODE && (child.textContent ?? '').trim() !== '') return false
  }
  return count >= 2
}

function originalOf(node: Text, i: number, group: Group | undefined): string {
  const now = node.nodeValue ?? ''
  const done = texts.get(node)
  if (done && now === done.out) return done.orig
  if (group && group.nodes[i] === node && now === group.out[i]) return group.orig[i]
  return now
}

function doGroup(el: Element) {
  const nodes = textChildren(el)
  const group = groups.get(el)
  const orig = nodes.map((n, i) => originalOf(n, i, group))
  const out = dict ? translateText(dict, orig.join('')) : null
  groups.delete(el)
  if (out === null) {
    // No whole-phrase match: put the parts back and translate each on its own.
    nodes.forEach((n, i) => {
      texts.delete(n)
      if (n.nodeValue !== orig[i]) n.nodeValue = orig[i]
      doSingle(n)
    })
    return
  }
  const outs = nodes.map((_, i) => (i === 0 ? out : ''))
  groups.set(el, { nodes, orig, out: outs })
  nodes.forEach((n, i) => {
    texts.delete(n)
    if (n.nodeValue !== outs[i]) n.nodeValue = outs[i]
  })
}

function doSingle(node: Text) {
  const now = node.nodeValue ?? ''
  const done = texts.get(node)
  if (done && now === done.out) return
  const out = dict ? translateText(dict, now) : null
  if (out === null || out === now) {
    if (done) texts.delete(node)
    return
  }
  texts.set(node, { orig: now, out })
  node.nodeValue = out
}

function doText(node: Text) {
  const parent = node.parentElement
  if (isTextGroup(parent)) doGroup(parent)
  else doSingle(node)
}

function doAttr(el: Element, name: string) {
  const now = el.getAttribute(name)
  const all = attrs.get(el) ?? {}
  const done = all[name]
  if (now === null) {
    delete all[name]
    return
  }
  if (done && now === done.out) return
  const out = dict ? translateText(dict, now) : null
  if (out === null || out === now) {
    delete all[name]
    return
  }
  all[name] = { orig: now, out }
  attrs.set(el, all)
  el.setAttribute(name, out)
}

function walk(root: Node, visit: (node: Node) => void) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element
        if (el.matches(SKIP)) return NodeFilter.FILTER_REJECT
        if (NO_TEXT.has(el.tagName)) {
          visit(el)
          return NodeFilter.FILTER_REJECT
        }
      }
      return NodeFilter.FILTER_ACCEPT
    },
  })
  if (root.nodeType === Node.ELEMENT_NODE || root.nodeType === Node.TEXT_NODE) visit(root)
  let node = walker.nextNode()
  while (node) {
    visit(node)
    node = walker.nextNode()
  }
}

function translateNode(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) doText(node as Text)
  else if (node.nodeType === Node.ELEMENT_NODE) for (const a of ATTRS) if ((node as Element).hasAttribute(a)) doAttr(node as Element, a)
}

function restoreNode(node: Node) {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = node as Text
    const done = texts.get(t)
    if (done) {
      if (t.nodeValue === done.out) t.nodeValue = done.orig
      texts.delete(t)
    }
  } else if (node.nodeType === Node.ELEMENT_NODE) {
    const el = node as Element
    const group = groups.get(el)
    if (group) {
      group.nodes.forEach((n, i) => {
        if (n.parentNode === el && n.nodeValue === group.out[i]) n.nodeValue = group.orig[i]
      })
      groups.delete(el)
    }
    const all = attrs.get(el)
    if (!all) return
    for (const [name, done] of Object.entries(all)) if (el.getAttribute(name) === done.out) el.setAttribute(name, done.orig)
    attrs.delete(el)
  }
}

function onMutations(records: MutationRecord[]) {
  for (const r of records) {
    if (r.type === 'characterData') {
      const node = r.target as Text
      if (!skipped(node.parentElement)) doText(node)
    } else if (r.type === 'attributes') {
      const el = r.target as Element
      if (r.attributeName && !skipped(el, false)) doAttr(el, r.attributeName)
    } else {
      const target = r.target as Element
      const group = r.removedNodes.length ? groups.get(target) : undefined
      if (group) {
        // A part of a translated phrase went away: put the rest back and translate again.
        group.nodes.forEach((n, i) => {
          if (n.parentNode === target && n.nodeValue === group.out[i]) n.nodeValue = group.orig[i]
        })
        groups.delete(target)
        if (!skipped(target)) textChildren(target).forEach(doText)
      }
      for (const node of r.addedNodes) {
        if (!node.isConnected || skipped(node.parentElement)) continue
        walk(node, translateNode)
      }
    }
  }
}

async function loadDictionary(lang: Lang): Promise<Dictionary | null> {
  if (lang === 'en') return null
  const { ROWS } = await import('./dict')
  return buildDictionary(ROWS, lang === 'hi' ? 1 : 2)
}

async function apply(lang: Lang) {
  const next = await loadDictionary(lang)
  if (lang !== current) return
  observer?.disconnect()
  observer = null
  walk(document.documentElement, restoreNode)
  dict = next
  document.documentElement.lang = lang
  if (!dict) return
  walk(document.documentElement, translateNode)
  observer = new MutationObserver(onMutations)
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ATTRS,
  })
}

export async function setLang(lang: Lang) {
  current = lang
  try {
    localStorage.setItem(KEY, lang)
  } catch {
    // Not saved, but this visit still switches.
  }
  listeners.forEach((cb) => cb())
  await apply(lang)
}

/** Starts translating the page in the saved language. Call once at start-up. */
export function startTranslator(): Promise<void> {
  return current === 'en' ? Promise.resolve() : apply(current)
}
