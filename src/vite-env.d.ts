/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_DD_DEBUG?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
