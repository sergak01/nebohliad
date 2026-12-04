'use strict';

// What the map pages say about their sign-in (preload.js `watchSignIn`,
// ukrainealarm: Diia), per site id:
// - wanted: the site shows targets only after a sign-in; `text` is its status
//   line ('sign-in' when it has none).
// - refused: the site counts the session as signed in and still gives it no
//   targets. Seen 2026-12-04: the server renders the page signed in, answers
//   the page's targets subscription with 403 "target_access_blocked", and the
//   site's script (which does not know that code) asks to sign in again; its
//   sign-in is answered "already signed in" with a reload, round and round.
//   Signing in cannot help, so the notice says what happens instead, and
//   nothing presses the site's sign-in button. Never worked around: no new
//   session, no reloads of our own, only what the user clicks.
// A refused session's page says "signed in" for a few seconds after every
// load (that is how it is rendered). So coming from "refused", "signed in" is
// believed only once it has lasted `settleMs`; until then nothing changes.

function setupSiteSignIn({ log, changed, signedIn, settleMs = 10_000 }) {
  const state = {}; // site → { text, refused }
  const settling = {}; // site → timer

  function apply(site, text, refused) {
    const before = state[site] || null;
    const now = text ? { text, refused: Boolean(refused) } : null;
    if ((before?.text || null) === (now?.text || null) && Boolean(before?.refused) === Boolean(now?.refused)) return;
    if (Boolean(before) !== Boolean(now)) log.info('page', now ? 'the site wants a sign-in to show targets' : 'signed in on the site', { site });
    if (Boolean(before?.refused) !== Boolean(now?.refused)) {
      if (now?.refused) log.warn('page', 'the site refuses targets to a session it counts as signed in', { site });
      else log.info('page', 'the site no longer refuses targets to the signed-in session', { site });
    }
    if (now) state[site] = now;
    else delete state[site];
    if (!now) signedIn?.(site);
    changed?.(site);
  }

  return {
    // From the page: its status line (null: signed in, or no sign-in at all)
    // and whether it was refused right after being rendered signed in.
    report(site, text, refused) {
      clearTimeout(settling[site]);
      delete settling[site];
      const value = typeof text === 'string' && text ? text.slice(0, 300) : null;
      if (!value && state[site]?.refused) {
        settling[site] = setTimeout(() => {
          delete settling[site];
          apply(site, null, false);
        }, settleMs);
        return;
      }
      apply(site, value, refused === true);
    },
    wanted: (site) => Boolean(state[site]),
    refused: (site) => Boolean(state[site]?.refused),
    // The site's own status line, null when it has none (or no sign-in).
    text: (site) => (state[site] && state[site].text !== 'sign-in' ? state[site].text : null),
  };
}

// Signing out of a site, only when the user asks for it (Settings → System):
// every cookie of the site's session goes, the site's own and those its
// sign-in left there (the account provider's, Diia's). The site's other
// storage (accepted terms, theme) and the cache stay. → how many were removed.
async function removeCookies(session) {
  const before = (await session.cookies.get({})).length;
  await session.clearStorageData({ storages: ['cookies'] });
  await session.cookies.flushStore();
  return before - (await session.cookies.get({})).length;
}

module.exports = { setupSiteSignIn, removeCookies };
