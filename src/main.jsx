import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import './index.css';
import './premium.css';
import './homepage-premium.css';
import './homepage-circuit.css';
import './homepage-games.css';
import './admin-tournament-review.css';
import './mfa-setup.css';

createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter basename={import.meta.env.BASE_URL}><App /></BrowserRouter></React.StrictMode>);
