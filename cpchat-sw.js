/* JainE Chat - service worker (7 Dec 2026). It only makes the page installable as an app; every request still goes to the
   network, so the app is always the live JainE and a new version reaches everybody the moment it is published. */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function () { /* straight to the network */ });
