// ログインの状態を画面全体に配る。ログインとデータは VPS（backend/accounts.py）で持つ（lib/api.ts）。
// 立場（管理者・スタッフ・親・子ども）は user.role。画面ごとの出し分けに使う。
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { auth, getToken, type User } from '@/lib/api';
import { setAuthState } from '@/lib/authState';

type AuthValue = {
  user: User | null;
  isAuthenticated: boolean;
  isLoadingAuth: boolean;
  isLoadingPublicSettings: boolean;
  authError: { type: string; message: string } | null;
  authChecked: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  /** ログイン・登録の後に呼ぶ（画面の状態を新しい利用者にする） */
  signedIn: (u: User) => void;
  logout: (shouldRedirect?: boolean) => void;
  navigateToLogin: () => void;
  checkUserAuth: () => Promise<void>;
  checkAppState: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);
  const [authError, setAuthError] = useState<AuthValue['authError']>(null);

  const isAuthenticated = !!user;
  // React の外（store.ts）からも保存先を判断できるようにする。
  // 子の画面の useEffect（選手の読み込みなど）は親の useEffect より先に走るので、描画中に書く
  setAuthState(isAuthenticated);

  const checkUserAuth = useCallback(async () => {
    setIsLoadingAuth(true);
    if (!getToken()) {
      setUser(null);
      setAuthError({ type: 'auth_required', message: 'ログインしてください' });
    } else {
      try {
        setUser(await auth.me());
        setAuthError(null);
      } catch (e: any) {
        setUser(null);
        setAuthError({ type: e?.status === 0 ? 'network' : 'auth_required', message: String(e?.message || e) });
      }
    }
    setIsLoadingAuth(false);
    setAuthChecked(true);
  }, []);

  useEffect(() => { checkUserAuth(); }, [checkUserAuth]);

  useEffect(() => {
    const handleAuthExpired = () => {
      setUser(null);
      setAuthError({ type: 'auth_required', message: 'ログインしてください' });
      setAuthChecked(true);
      setIsLoadingAuth(false);
    };
    window.addEventListener('kendo:auth-expired', handleAuthExpired);
    return () => window.removeEventListener('kendo:auth-expired', handleAuthExpired);
  }, []);

  const signedIn = (u: User) => {
    setUser(u);
    setAuthError(null);
    setAuthChecked(true);
    setIsLoadingAuth(false);
  };

  const logout = (shouldRedirect = true) => {
    auth.logout().finally(() => {
      setUser(null);
      if (shouldRedirect) window.location.href = '/login';
    });
  };

  return (
    <AuthContext.Provider value={{
      user, isAuthenticated, isLoadingAuth, isLoadingPublicSettings: false, authError, authChecked,
      isAdmin: user?.role === 'admin', isStaff: user?.role === 'staff',
      signedIn, logout,
      navigateToLogin: () => { window.location.href = '/login'; },
      checkUserAuth, checkAppState: checkUserAuth,
      refreshUser: checkUserAuth,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
