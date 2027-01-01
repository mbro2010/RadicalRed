  // ---------------- (v170) the screen stays on while the Coach plays ----------------
  // The browser's own screen lock first. The frame a published page runs in may refuse it; then a silent, black,
  // one-picture-a-second video plays behind the game: browsers keep the screen on while a video fills a good part of the
  // page (a tiny one doesn't count). It's under the game, takes no touches, and both end when the Coach stops.
  const AWAKE_VIDEO = 'data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAP/EU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggPp7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiEDTiAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYgu7qcRT+I9wJyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhDuaygDgibCBELqBEJqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSHjUxhdmY2MC4xNi4xMDBzc9ZjwItjxYgu7qcRT+I9wGfIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MjAuMDAwMDAwMDAwAB9DtnVAr+eBAKOjgQAAgBACAJ0BKhAAEAAARwiFhYiZhIgCAgAMDWAA/v+rUICjmYED6ACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYEH0ACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYELuACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYEPoACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYETiACxAQABEBAAGAAwP/QMAAAA/v+rUIAfQ7Z1QKXnghdwo5mBAAAAsQEAARAQABgAMD/0DAAAAP7/q1CAo5iBA+gAkQEAARAQFGAAwP/QMAAA/v+rUICjmYEH0ACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYELuACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYEPoACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYETiACxAQABEBAAGAAwP/QMAAAA/v+rUIAfQ7Z1QKXngi7go5mBAAAAsQEAARAQABgAMD/0DAAAAP7/q1CAo5mBA+gAsQEAARAQABgAMD/0DAAAAP7/q1CAo5iBB9AAkQEAARAQFGAAwP/QMAAA/v+rUICjmYELuACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYEPoACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYETiACxAQABEBAAGAAwP/QMAAAA/v+rUIAfQ7Z1uueCRlCjmYEAAACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYED6ACxAQABEBAAGAAwP/QMAAAA/v+rUIAcU7trkbuPs4EAt4r3gQHxggGf8IED';
  /** keep(on) is called twice a second with whether the Coach plays; back() when the page is on screen again. */
  function awakeMake(nav, doc, host) {
    let want = false, lock = null, asking = false, refused = false, vid = null;
    const shown = () => want && !doc.hidden;
    const videoOff = () => { if (vid) { vid.pause(); vid.remove(); vid = null; } };
    function videoOn() {
      const at = host(); if (!at) return;
      if (!vid) {
        vid = doc.createElement('video');
        vid.muted = true; vid.loop = true; vid.playsInline = true;
        vid.setAttribute('muted', ''); vid.setAttribute('playsinline', ''); vid.setAttribute('aria-hidden', 'true'); vid.tabIndex = -1;
        vid.disableRemotePlayback = true; vid.className = 'cp-awake'; vid.src = AWAKE_VIDEO;
      }
      if (vid.parentNode !== at) at.prepend(vid);   // inside the game's own box: full screen shows nothing outside it
      if (vid.paused) { const p = vid.play(); if (p && p.catch) p.catch(() => {}); }   // refused or cut short: tried again at the next call
    }
    function keep(on) {
      want = !!on;
      if (!shown()) { videoOff(); if (lock) { const l = lock; lock = null; l.release().catch(() => {}); } return; }
      if (lock && !lock.released) { videoOff(); return; }
      lock = null;
      if (refused || !nav.wakeLock) { videoOn(); return; }
      if (asking) return;
      asking = true;
      nav.wakeLock.request('screen').then(l => { asking = false; if (shown()) lock = l; else l.release().catch(() => {}); }, () => { asking = false; refused = true; }).then(() => keep(want));
    }
    return { keep, back() { refused = false; keep(want); }, how: () => lock && !lock.released ? 'lock' : vid && !vid.paused ? 'video' : null };
  }
  const AWAKE = awakeMake(navigator, document, () => document.getElementById('play'));
  const awakeTick = () => AWAKE.keep(typeof CP !== 'undefined' && CP.on);   // bot.js, which has CP, loads after this
  setInterval(awakeTick, 500);
  document.addEventListener('visibilitychange', () => { if (document.hidden) awakeTick(); else AWAKE.back(); });
