/// <reference types="vite/client" />

// Lightbox2（jQuery のライトボックス）。型が付いていないので、使う分だけ書く
declare module 'lightbox2' {
  const lightbox: { option: (opts: Record<string, unknown>) => void };
  export default lightbox;
}
