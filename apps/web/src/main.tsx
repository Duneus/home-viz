import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Scaffold entry. WP-03 replaces this with the router, Home and the workspace route (A§7.0).
const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <main>
      <h1>Home Viz Maker</h1>
      <p>Scaffold running.</p>
    </main>
  </StrictMode>,
);
