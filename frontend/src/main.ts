import { ApplicationRef } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .then((ref) => {
    // Page components load data with plain promises; re-render after every fetch settles.
    const appRef = ref.injector.get(ApplicationRef);
    const tick = () => setTimeout(() => { try { appRef.tick(); } catch { /* ignore */ } }, 0);
    const orig = window.fetch.bind(window);
    window.fetch = (...a: Parameters<typeof fetch>) => orig(...a).finally(tick);
    tick();
  })
  .catch((err) => console.error(err));
