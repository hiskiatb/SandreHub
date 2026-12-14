"use client";
/**
 * pullToRefreshLock — sama polanya dgn app/martahub/m/_shared/pullToRefreshLock.js:
 * reference-counted (bukan boolean sederhana) krn BottomSheet DTU bisa saja
 * dipakai bersarang (mis. sheet utama + sheet konfirmasi di dalamnya) —
 * masing2 lock/unlock sendiri2 saat mount/unmount, flag globalnya cuma
 * boleh kebuka lagi begitu SEMUA locker sudah unmount.
 *
 * `document.body.dataset.ptrLock` dicek langsung oleh `usePullToRefresh`
 * (app/dtu/page.jsx) di setiap onTouchStart/onTouchMove, supaya pull-to-
 * refresh tidak bisa terpicu sama sekali selagi bottom sheet manapun
 * (scanner QR, form input, dst) sedang terbuka.
 */
export function lockPullToRefresh() {
  const n = Number(document.body.dataset.ptrLockCount || 0) + 1;
  document.body.dataset.ptrLockCount = String(n);
  document.body.dataset.ptrLock = "1";
}
export function unlockPullToRefresh() {
  const n = Math.max(0, Number(document.body.dataset.ptrLockCount || 0) - 1);
  document.body.dataset.ptrLockCount = String(n);
  if (n === 0) delete document.body.dataset.ptrLock;
}
