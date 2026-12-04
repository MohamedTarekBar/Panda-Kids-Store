import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import App from './App';

// The admin console is its own tree: it must not inherit the storefront header, footer or tab bar.
const AdminApp = lazy(() => import('./admin/AdminApp'));
const isAdmin = /^\/admin2(\/|$)/.test(location.pathname);

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {isAdmin ? <Suspense fallback={<div className="loading">جارٍ التحميل...</div>}><AdminApp /></Suspense> : <App />}
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
