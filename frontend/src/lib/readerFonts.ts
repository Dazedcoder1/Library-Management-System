/* Book fonts, served with the site so they work offline and look the same on every device. */
import '@fontsource-variable/literata/wght.css'
import '@fontsource-variable/literata/wght-italic.css'
import '@fontsource-variable/eb-garamond/wght.css'
import '@fontsource-variable/eb-garamond/wght-italic.css'
import '@fontsource/libre-baskerville/latin-400.css'
import '@fontsource/libre-baskerville/latin-400-italic.css'
import '@fontsource/libre-baskerville/latin-700.css'
import '@fontsource-variable/crimson-pro/wght.css'
import '@fontsource-variable/crimson-pro/wght-italic.css'
import '@fontsource-variable/lora/wght.css'
import '@fontsource-variable/lora/wght-italic.css'
import '@fontsource-variable/merriweather/wght.css'
import '@fontsource-variable/merriweather/wght-italic.css'
import '@fontsource-variable/source-serif-4/wght.css'
import '@fontsource-variable/source-serif-4/wght-italic.css'
import '@fontsource-variable/alegreya/wght.css'
import '@fontsource-variable/alegreya/wght-italic.css'
import '@fontsource-variable/atkinson-hyperlegible-next/wght.css'
import '@fontsource-variable/atkinson-hyperlegible-next/wght-italic.css'
import '@fontsource/opendyslexic/latin-400.css'
import '@fontsource/opendyslexic/latin-400-italic.css'
import '@fontsource/opendyslexic/latin-700.css'

export interface ReaderFont {
  id: string
  name: string
  /** A few words on what the font is like. */
  note: string
  family: string
  /** Evens out how big different fonts look at the same size. */
  scale: number
}

export const FONTS: ReaderFont[] = [
  { id: 'literata', name: 'Literata', note: 'Made for long reading', family: "'Literata Variable', Georgia, serif", scale: 1 },
  { id: 'garamond', name: 'Garamond', note: 'Classic novel', family: "'EB Garamond Variable', Garamond, serif", scale: 1.14 },
  { id: 'baskerville', name: 'Baskerville', note: 'Old-world print', family: "'Libre Baskerville', Baskerville, serif", scale: 0.9 },
  { id: 'crimson', name: 'Crimson', note: 'Elegant and light', family: "'Crimson Pro Variable', serif", scale: 1.12 },
  { id: 'lora', name: 'Lora', note: 'Warm and modern', family: "'Lora Variable', serif", scale: 1 },
  { id: 'merriweather', name: 'Merriweather', note: 'Sturdy, easy on screens', family: "'Merriweather Variable', serif", scale: 0.92 },
  { id: 'source-serif', name: 'Source Serif', note: 'Crisp and clear', family: "'Source Serif 4 Variable', serif", scale: 1.02 },
  { id: 'alegreya', name: 'Alegreya', note: 'Literary, with flair', family: "'Alegreya Variable', serif", scale: 1.08 },
  { id: 'atkinson', name: 'Atkinson', note: 'Sans serif, very legible', family: "'Atkinson Hyperlegible Next Variable', system-ui, sans-serif", scale: 0.98 },
  { id: 'dyslexic', name: 'OpenDyslexic', note: 'Helps with dyslexia', family: "'OpenDyslexic', sans-serif", scale: 0.86 },
  { id: 'system', name: 'Device font', note: 'Your phone’s own serif', family: "ui-serif, 'Iowan Old Style', 'Noto Serif', Georgia, serif", scale: 1 },
]

export const fontById = (id: string) => FONTS.find((f) => f.id === id) ?? FONTS[0]
