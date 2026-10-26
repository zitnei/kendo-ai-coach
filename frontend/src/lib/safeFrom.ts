const AUTH_PATHS = ['/login', '/register', '/forgot-password', '/reset-password'];

export function safeFrom(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/home';
  }

  try {
    const url = new URL(value, location.origin);
    if (url.origin !== location.origin || AUTH_PATHS.includes(url.pathname) || url.pathname.startsWith('/label')) {
      return '/home';
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/home';
  }
}
