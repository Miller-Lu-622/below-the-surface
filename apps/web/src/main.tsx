import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter, RouterProvider } from 'react-router';
import { Layout } from './components/Layout';
import { LangProvider } from './i18n';
import { Architecture } from './pages/Architecture';
import { Home } from './pages/Home';
import { FieldPage, Resolve, SituationPage, SituationsPage, StandardsPage, ThingsPage } from './pages/Lists';
import { TopicPage } from './pages/Topic';
import './styles.css';
import './extra.css';

// Hash routing keeps deep links working on GitHub Pages without server rewrites.
const router = createHashRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Home /> },
      { path: 'fields/:id', element: <FieldPage /> },
      { path: 'topics/:id', element: <TopicPage /> },
      { path: 'situations', element: <SituationsPage /> },
      { path: 'situations/:id', element: <SituationPage /> },
      { path: 'things', element: <ThingsPage /> },
      { path: 'standards', element: <StandardsPage /> },
      { path: 'architecture', element: <Architecture /> },
      { path: '*', element: <Resolve /> },
    ],
  },
]);

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <LangProvider>
        <RouterProvider router={router} />
      </LangProvider>
    </QueryClientProvider>
  </StrictMode>,
);
