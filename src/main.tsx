import React from 'react';
import ReactDOM from 'react-dom/client';
// KaTeX layout CSS must ship with the main bundle: lazy Markdown/editor chunks rely on it even when no note editor was loaded.
import 'katex/dist/katex.min.css';
import './styles/index.css';
import App from './App';
import { isSettingsWindow } from './api/settings-window';
import { SettingsWindow } from './components/shell/SettingsWindow';
// Purge leftover strokes from the removed global freehand-pen feature so stale keys do not hold storage quota.
try {
  for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
    const key = window.localStorage.key(index);
    if (key?.startsWith('note.freehand.v1.')) window.localStorage.removeItem(key);
  }
} catch { /* storage unavailable */ }
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>{isSettingsWindow() ? <SettingsWindow /> : <App />}</React.StrictMode>);
