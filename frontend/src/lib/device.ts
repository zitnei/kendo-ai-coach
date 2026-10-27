export type DeviceOS = 'ios' | 'android' | 'other';

function detectDeviceOS(): DeviceOS {
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const isIPadOSAsMac = platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (/iPad|iPhone|iPod/i.test(ua) || isIPadOSAsMac) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

function isIPadDevice(): boolean {
  const ua = navigator.userAgent || '';
  return /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function updatePhoneClass(): void {
  const ua = navigator.userAgent || '';
  const ipad = isIPadDevice();
  const phoneUA = /iPhone|iPod/i.test(ua) || (/Android/i.test(ua) && /Mobile/i.test(ua));
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const compactCoarse = coarse && (
    Math.min(window.screen.width, window.screen.height) <= 600
    || window.matchMedia('(max-height: 500px)').matches
  );
  const phone = !ipad && (phoneUA || compactCoarse);
  const changed = document.documentElement.classList.contains('is-phone') !== phone;
  document.documentElement.classList.toggle('is-phone', phone);
  if (changed) window.dispatchEvent(new Event('phone-layout-change'));
}

export const deviceOS = detectDeviceOS();
export const isIOS = deviceOS === 'ios';
export const isAndroid = deviceOS === 'android';

document.documentElement.dataset.os = deviceOS;
updatePhoneClass();
window.matchMedia('(max-height: 500px)').addEventListener('change', updatePhoneClass);
window.addEventListener('orientationchange', updatePhoneClass);
