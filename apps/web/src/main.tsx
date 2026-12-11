import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from './api';
import { AuthProvider } from './auth';
import { App } from './App';
import './styles.css';
import './movil/movil.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // No reintentar errores de negocio (4xx): el mensaje de la API ya explica qué pasó.
      retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2,
    },
  },
});

/** /app es la vista de celular del empleado (sesión "movil"); el resto es el panel del empleador. */
function Raiz() {
  const { pathname } = useLocation();
  const ambito = pathname === '/' || pathname.startsWith('/app') ? 'movil' : 'escritorio';
  return (
    <AuthProvider key={ambito} ambito={ambito}>
      <App />
    </AuthProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Raiz />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);

// Instalable como app (PWA): el service worker solo guarda la estructura de la página, nunca datos de la API.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* sin service worker la web funciona igual */
    });
  });
}
