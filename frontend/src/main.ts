import { ApplicationRef } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { repaintFns } from './app/lib/repaint';

// Page components load data with plain promises; re-render the tree after every fetch settles.
let appRef: ApplicationRef | null = null;
const paint = () => { repaintFns.forEach((f) => f()); try { appRef?.components.forEach((c) => c.changeDetectorRef.detectChanges()); } catch (e) { console.error(e); } };
// body parsing and promise chains finish after fetch resolves, so repaint a few times
const render = () => [0, 30, 120, 400].forEach((ms) => setTimeout(paint, ms));
const orig = window.fetch.bind(window);
window.fetch = (...a: Parameters<typeof fetch>) => orig(...a).finally(render);

bootstrapApplication(App, appConfig)
  .then((r) => { appRef = r; render(); })
  .catch((err) => console.error(err));
