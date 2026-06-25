/// <reference types="vite/client" />

// The standalone runtime, pre-bundled to an IIFE string by the spine-runtime-bundle
// Vite plugin (see vite.config.ts). Embedded verbatim into exported HTML.
declare module 'virtual:spine-runtime' {
  const runtimeSrc: string
  export default runtimeSrc
}
