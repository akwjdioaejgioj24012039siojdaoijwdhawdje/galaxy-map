/** What a browser sends when the page could be kept as an app. */
interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

/** The button for full screen, where the browser allows it, and the offer to keep the map on the home screen, where there is one. */
export function fullScreen(button: HTMLButtonElement, offer: HTMLElement): void {
  const asApp = matchMedia('(display-mode: fullscreen), (display-mode: standalone)');
  const show = (): void => {
    const on = !!document.fullscreenElement;
    button.hidden = !document.fullscreenEnabled || (asApp.matches && !on);
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Leave full screen' : 'Full screen';
  };
  button.addEventListener('click', () => {
    const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    done.catch(() => (button.hidden = true)); // not allowed here after all
    button.blur();
  });
  document.addEventListener('fullscreenchange', show);
  show();

  let ask: InstallPrompt | null = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    ask = e as InstallPrompt;
    offer.hidden = false;
  });
  const gone = (): void => {
    ask = null;
    offer.hidden = true;
  };
  window.addEventListener('appinstalled', gone);
  offer.querySelector('button')!.addEventListener('click', () => {
    void ask?.prompt();
    gone(); // it can be asked only once
  });
}
