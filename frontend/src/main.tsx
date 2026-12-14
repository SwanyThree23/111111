import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import App from './App';
import { MiniAudioProvider } from './context/MiniAudio';
import MiniAudioPlayer from './components/MiniAudioPlayer';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <MiniAudioProvider>
        <App />
        <MiniAudioPlayer />
      </MiniAudioProvider>
      <Toaster position="top-center" containerStyle={{ top: 'calc(env(safe-area-inset-top) + 8px)' }} toastOptions={{ duration: 4000,
        style: { borderRadius: '0.9rem', background: 'rgba(22,22,34,0.95)', color: '#fff', border: '1px solid rgba(201,175,55,0.25)',
                 backdropFilter: 'blur(12px)', fontSize: '14px', maxWidth: '92vw' } }} />
    </BrowserRouter>
  </React.StrictMode>
);
