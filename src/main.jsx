import React from 'react'
import ReactDOM from 'react-dom/client'
import AudioStudio from './components/audio/AudioStudio.jsx'
import DemoCards from './landing/DemoCards.jsx'
import './index.css'

const params = new URLSearchParams(window.location.search)
const showDemo = params.has('demo')

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {showDemo ? <DemoCards /> : <AudioStudio />}
  </React.StrictMode>,
)
