import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './global.css';
import { AppRoutes } from './router';
import { ToastRegion } from './ui/Toast';

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <AppRoutes />
    <ToastRegion />
  </StrictMode>,
);
