import { useEffect } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { isGuestMode } from '@/lib/guestMode';

const DefaultFallback = () => (
  <div className="fixed inset-0 flex items-center justify-center">
    <div className="w-8 h-8 border-4 border-stone-200 border-t-stone-800 rounded-full animate-spin"></div>
  </div>
);

export default function ProtectedRoute() {
  const location = useLocation();
  const { isAuthenticated, isLoadingAuth, authChecked, authError, checkUserAuth, refreshUser } = useAuth();

  useEffect(() => {
    if (!authChecked && !isLoadingAuth) {
      checkUserAuth();
    }
  }, [authChecked, isLoadingAuth, checkUserAuth]);

  if (isLoadingAuth || !authChecked) {
    return <DefaultFallback />;
  }

  if (authError?.type === 'network') {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-white px-6">
        <div className="max-w-sm text-center">
          <h1 className="text-xl font-bold text-stone-900">通信を確認してください</h1>
          <p className="mt-3 text-sm leading-6 text-stone-600">サーバーに接続できませんでした。通信の状態を確認して、もう一度お試しください。</p>
          <button type="button" onClick={refreshUser}
            className="mt-6 rounded-md bg-stone-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-500 focus-visible:ring-offset-2">
            もう一度
          </button>
        </div>
      </div>
    );
  }

  // ゲストモードはログインなしで入れる（データはこの端末の中だけ）
  if (!isAuthenticated && isGuestMode()) return <Outlet />;

  if (!isAuthenticated) {
    return <Navigate replace to="/login" state={{ from: `${location.pathname}${location.search}${location.hash}` }} />;
  }

  return <Outlet />;
}
