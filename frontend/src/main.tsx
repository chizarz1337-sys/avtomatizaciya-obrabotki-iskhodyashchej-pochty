import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

function App() {
  return (
    <main>
      <h1>Исходящая почта</h1>
    </main>
  );
}

const root = document.getElementById('root');

if (!root) {
  throw new Error('Не найден контейнер приложения');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
