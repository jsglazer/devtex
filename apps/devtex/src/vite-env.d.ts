/// <reference types="vite/client" />

/** DevTex version from package.json (vite.config.ts `define`); undefined under vitest. */
declare const __DEVTEX_VERSION__: string | undefined;

declare module 'pdfjs-dist/build/pdf.worker.min.mjs?url' {
  const url: string;
  export default url;
}
