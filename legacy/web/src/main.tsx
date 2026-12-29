import { installCanvasScrollbars } from './custom-ui/canvasScrollbars';
import ReactDOM from 'react-dom/client';
import React from 'react';
import { AuthProvider } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import App from './App';
import './custom-ui/theme.css';
import './index.css';
import './os/os.css';
import './dark-mode.css';

const ApplicationRoot: React.FC = () => {
  return (
    <LanguageProvider>
      <AuthProvider>
        <App />
      </AuthProvider>
    </LanguageProvider>
  );
};

installCanvasScrollbars();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <ApplicationRoot />
);
