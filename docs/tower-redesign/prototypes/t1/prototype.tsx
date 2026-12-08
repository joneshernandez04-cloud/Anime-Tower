import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../../../src/index.css';
import { TowerCinematicPrototype } from './konoha/components/TowerCinematicPrototype';

const rootEl = document.getElementById('t1-prototype-root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <TowerCinematicPrototype />
    </React.StrictMode>
  );
}
