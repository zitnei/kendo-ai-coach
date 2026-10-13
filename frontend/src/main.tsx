import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App'
import '@/index.css'
// 選んだテーマ（金色／元の色）を、最初の画面が出る前に当てる
import '@/lib/theme'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <App />
)
