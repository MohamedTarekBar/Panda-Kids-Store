import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .then((appRef) => {
    // Page components load data with plain promises; re-render the whole tree after every fetch settles.
    const render = () => setTimeout(() => {
      try { appRef.components.forEach((c) => c.changeDetectorRef.detectChanges()); } catch { /* ignore */ }
    }, 0);
    const orig = window.fetch.bind(window);
    window.fetch = (...a: Parameters<typeof fetch>) => orig(...a).finally(render);
    render();
  })
  .catch((err) => console.error(err));
