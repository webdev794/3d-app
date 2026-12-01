import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { baseUrl, setToken } from './api';
// ?look=1|2 on any page: the 3D look preview for this device (viewerLook.ts), read before the address changes.
import './viewerLook';
import '../css/app.css';
import '../css/showroom.css';
// The app's small glass bubble on the site's shared buttons, pills, cards and inputs (client 1201).
import '../css/glass-site.css';
// Glass bubbles on Home, Create, Orders, Team, Subscriptions, My projects and Signage (only inside .glass-ui); last, so
// it is drawn over those pages' own button styles.
import '../css/glass.css';

// The 3DEEZI app opens the order pages signed in: its sign-in token comes in the address's #app-token= (browsers never
// send the part after # to a server). It is kept like a normal sign-in and removed from the address at once.
const handoff = /(?:^#|&)app-token=([^&]+)/.exec(window.location.hash);
if (handoff) {
  setToken(decodeURIComponent(handoff[1]));
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

const basename = baseUrl ? new URL(baseUrl, window.location.origin).pathname.replace(/\/$/, '') : '';
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><BrowserRouter basename={basename || '/'}><App /></BrowserRouter></React.StrictMode>
);
