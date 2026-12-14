// SandraHub Mobile — service worker minimal (syarat instal PWA). Tidak menyimpan cache halaman.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
