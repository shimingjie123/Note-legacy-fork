import React from 'react';
import ReactDOM from 'react-dom/client';
// KaTeX layout CSS must ship with the main bundle: lazy Markdown/editor chunks rely on it even when no note editor was loaded.
import 'katex/dist/katex.min.css';
import './styles/index.css';
import App from './App';
import { isSettingsWindow } from './api/settings-window';
import { SettingsWindow } from './components/shell/SettingsWindow';
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>{isSettingsWindow() ? <SettingsWindow /> : <App />}</React.StrictMode>);
