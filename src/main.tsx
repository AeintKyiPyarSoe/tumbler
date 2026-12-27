import '@fontsource-variable/atkinson-hyperlegible-next/index.css'
import '@fontsource-variable/atkinson-hyperlegible-mono/index.css'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { App } from './ui/App.tsx'

createRoot(document.getElementById('root')!).render(<App />)
