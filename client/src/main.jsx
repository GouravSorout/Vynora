import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import AppLock from './components/AppLock.jsx';
import { UnreadProvider } from './unread.jsx';
import './styles.css';
import './features.css';
import './extras.css';
import './chat.css';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <UnreadProvider>
          <AppLock>
            <App />
          </AppLock>
        </UnreadProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
