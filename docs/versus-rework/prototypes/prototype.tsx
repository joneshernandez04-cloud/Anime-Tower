import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../../src/index.css';
import { AlternativeAPrototype } from './AlternativeAPrototype';
import { AlternativeBPrototype } from './AlternativeBPrototype';

const params = new URLSearchParams(window.location.search);
const alt = (params.get('alt') ?? 'a').toLowerCase();

ReactDOM.createRoot(document.getElementById('prototype-root')!).render(
  <React.StrictMode>
    {alt === 'b' ? <AlternativeBPrototype /> : <AlternativeAPrototype />}
  </React.StrictMode>
);
