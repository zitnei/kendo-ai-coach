import { createClient } from '@base44/sdk';
import { appParams } from '@/lib/app-params';

const { appId, token, functionsVersion, appBaseUrl } = appParams;

// requiresAuth は false のままにする。true にすると SDK 自身が未ログイン時に
// redirectToLogin() を呼ぶが、このアプリは自前の /login と ProtectedRoute で認証を扱うため、
// ログイン画面でもクライアント生成のたびに再リダイレクトが走り
// /login?from_url=/login?from_url=... と無限ループになる。
//
// false でも「認証しない」わけではない。ログイン済みならトークンが付き、created_by が入って
// エンティティのRLSが効く。ログイン必須は ProtectedRoute（App.tsx）が担保する。
export const base44 = createClient({
  appId,
  token,
  functionsVersion,
  serverUrl: '',
  requiresAuth: false,
  appBaseUrl
});
