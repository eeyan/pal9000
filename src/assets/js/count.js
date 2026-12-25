// Counts that a page was opened, for the instructor's numbers. Sent is only the
// page's address, without what follows a ? or #: nothing about the student, and
// nothing they did.
//
// The settings are in the page (layout.njk). Pages that can carry a code in their
// address leave them out, and so aren't counted.

export function countVisit({ settings, here = location, browser = navigator, send = fetch }) {
  if (!settings || here.origin !== settings.on) return;
  if (browser.globalPrivacyControl || browser.doNotTrack === '1') return;
  send(settings.to, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    keepalive: true,
    body: JSON.stringify({ type: 'event', payload: { website: settings.site, hostname: here.hostname, url: here.pathname } }),
  }).catch(() => {}); // offline, or blocked by the browser: then it isn't counted
}
