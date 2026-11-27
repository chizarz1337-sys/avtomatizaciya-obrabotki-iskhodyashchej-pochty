import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AssemblyWorkspace } from './assembly-workspace.tsx';
import './styles.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('Не найден контейнер приложения');
}

createRoot(root).render(
  <StrictMode>
    <AssemblyWorkspace />
  </StrictMode>,
);
