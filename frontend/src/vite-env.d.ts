/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" builds the static demo, which runs without the server. */
  readonly VITE_DEMO?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
