import './tokens.css'
// Fontes empacotadas (OFL), sem CDN. Só baixam quando alguma regra usa a família.
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/600.css'
import '@fontsource/press-start-2p/400.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { installWebMiranteBridgeIfConfigured } from './web-bridge'
import { watchWindowVisibility } from './window-visibility'
import './styles.css'
import './controls.css'
import './office.css'
import './ade.css'
import './ui/ui.css'
import './settings.css'
import './cerrado/cerrado.css'
import './agent-motion.css'
import './natural-theme.css'

installWebMiranteBridgeIfConfigured()
watchWindowVisibility()
createRoot(document.getElementById('root')!).render(<App />)
