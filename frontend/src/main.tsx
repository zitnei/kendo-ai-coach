import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App'
import '@/index.css'
// OSは起動時に一度だけ判定し、必要なモバイル差分だけCSSから参照する
import '@/lib/device'
// 選んだテーマ（金色／元の色）を、最初の画面が出る前に当てる
import '@/lib/theme'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <App />
)
