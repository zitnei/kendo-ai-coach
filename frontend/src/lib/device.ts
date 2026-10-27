export type DeviceOS = 'ios' | 'android' | 'other';

function detectDeviceOS(): DeviceOS {
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const isIPadOSAsMac = platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (/iPad|iPhone|iPod/i.test(ua) || isIPadOSAsMac) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

export const deviceOS = detectDeviceOS();
export const isIOS = deviceOS === 'ios';
export const isAndroid = deviceOS === 'android';

document.documentElement.dataset.os = deviceOS;
