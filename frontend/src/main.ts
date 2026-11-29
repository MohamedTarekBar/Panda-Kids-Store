import { ApplicationRef } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

// Page components load data with plain promises; re-render the tree after every fetch settles.
let appRef: ApplicationRef | null = null;
const render = () => setTimeout(() => {
  try { appRef?.components.forEach((c) => c.changeDetectorRef.detectChanges()); } catch (e) { console.error(e); }
}, 0);
const orig = window.fetch.bind(window);
window.fetch = (...a: Parameters<typeof fetch>) => orig(...a).finally(render);

bootstrapApplication(App, appConfig)
  .then((r) => { appRef = r; render(); })
  .catch((err) => console.error(err));
