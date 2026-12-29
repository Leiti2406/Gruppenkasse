import { createRoot } from 'react-dom/client'
import { App } from './App'
import { handleBack } from './native'
import './style.css'

handleBack()
createRoot(document.getElementById('app')!).render(<App />)
