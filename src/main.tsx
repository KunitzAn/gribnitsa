import '@fontsource/oi/cyrillic-400.css'
import '@fontsource/oi/latin-400.css'
import '@fontsource/rubik/cyrillic-400.css'
import '@fontsource/rubik/cyrillic-600.css'
import '@fontsource/rubik/latin-400.css'
import '@fontsource/rubik/latin-600.css'
import { createRoot } from 'react-dom/client'
import './style.css'
import { App } from './ui/App.tsx'
import { watchUpdates } from './update.ts'

// Safari зумит по двойному касанию и щипку даже с запретом в viewport
document.addEventListener('gesturestart', (e) => e.preventDefault())

if (import.meta.env.PROD) watchUpdates()

createRoot(document.getElementById('root')!).render(<App />)
