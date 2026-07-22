import './styles.css';
import { Store } from './state/store.ts';
import { Controller } from './controller.ts';
import { mountApp } from './ui/app.ts';

const store = new Store();
const controller = new Controller(store);

const mount = document.getElementById('app');
if (mount) {
  mountApp(mount, store, controller);
}

// Expose for debugging in the browser console (non-sensitive).
(window as unknown as { __vocoder?: unknown }).__vocoder = { store, controller };
