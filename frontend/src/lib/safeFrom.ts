const AUTH_PATHS = ['/login', '/register', '/forgot-password', '/reset-password'];

export function safeFrom(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/home';
  }

  try {
    const url = new URL(value, location.origin);
    // /label/* は同じサイト内の作業画面（スタッフ専用・ログイン必須）。ログインしたあと元の作業へ戻す。
    if (url.origin !== location.origin || AUTH_PATHS.includes(url.pathname)) {
      return '/home';
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '/home';
  }
}
