import React from 'react'
import { createRoot } from 'react-dom/client'
import '../styles/global.css'
import './webPreview.css'
import { installMockGrabbit } from './mockGrabbit'
import { WebPreviewShell } from './WebPreviewShell'

installMockGrabbit()

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <React.StrictMode>
      <WebPreviewShell />
    </React.StrictMode>
  )
}
