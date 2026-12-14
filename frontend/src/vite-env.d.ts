/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" builds the static demo, which runs without the server. */
  readonly VITE_DEMO?: string
  /** The server's address when the website is hosted apart from it, such as https://shelfwise.onrender.com. */
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
