import { useEffect, lazy, Suspense } from 'react';
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, Navigate, Outlet } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';

import ScrollToTop from './components/ScrollToTop';
import ProtectedRoute from '@/components/ProtectedRoute';
import { runMigration } from '@/lib/migrate';
import AppLayout from '@/components/kendo/AppLayout';
import Login from '@/pages/Login';
import Register from '@/pages/Register';
const ForgotPassword = lazy(() => import('@/pages/ForgotPassword'));
const ResetPassword = lazy(() => import('@/pages/ResetPassword'));
// ホームは、ログインしたあと最初に出るので、最初から読みこんでおく（あとから読むと表示が遅れる）
import Home from '@/pages/Home';
const VideoUpload = lazy(() => import('@/pages/VideoUpload'));
const ReferenceVideos = lazy(() => import('@/pages/ReferenceVideos'));
const AnalysisList = lazy(() => import('@/pages/AnalysisList'));
const AnalysisDetail = lazy(() => import('@/pages/AnalysisDetail'));
const Players = lazy(() => import('@/pages/Players'));
const Kengo = lazy(() => import('@/pages/Kengo'));
const Trivia = lazy(() => import('@/pages/Trivia'));
const ByAge = lazy(() => import('@/pages/ByAge'));
// ページは、開いたときにそのページの分だけ読みこむ（React.lazy）。最初に全部を読みこまないので速い
// 「成長推移」ページは「分析一覧」に統合済み（/progress は互換のためリダイレクト）
const Chat = lazy(() => import('@/pages/Chat'));
const Admin = lazy(() => import('@/pages/Admin'));
const Family = lazy(() => import('@/pages/Family'));
const Tutorial = lazy(() => import('@/pages/Tutorial'));
const Karte = lazy(() => import('@/pages/Karte'));
const Label = lazy(() => import('@/pages/Label'));
const LabelStrikes = lazy(() => import('@/pages/LabelStrikes'));
const LabelTracking = lazy(() => import('@/pages/LabelTracking'));
const LabelCheck = lazy(() => import('@/pages/LabelCheck'));
const LabelYoutube = lazy(() => import('@/pages/LabelYoutube'));
const LabelTeacher = lazy(() => import('@/pages/LabelTeacher'));
const LabelFix = lazy(() => import('@/pages/LabelFix'));
const LabelMerge = lazy(() => import('@/pages/LabelMerge'));
const LabelPositions = lazy(() => import('@/pages/LabelPositions'));
const LabelShinai = lazy(() => import('@/pages/LabelShinai'));
const LabelPeople = lazy(() => import('@/pages/LabelPeople'));
const LabelMen = lazy(() => import('@/pages/LabelMen'));
const LabelGuide = lazy(() => import('@/pages/LabelGuide'));
const LabelTutorial = lazy(() => import('@/pages/LabelTutorial'));
const GroundTruth = lazy(() => import('@/pages/GroundTruth'));
const GroundTruthCheck = lazy(() => import('@/pages/GroundTruthCheck'));
const GroundTruthAll = lazy(() => import('@/pages/GroundTruthAll'));
const Proposals = lazy(() => import('@/pages/Proposals'));
const MyData = lazy(() => import('@/pages/MyData'));
const Terms = lazy(() => import('@/pages/Legal').then((m) => ({ default: m.Terms })));
const Privacy = lazy(() => import('@/pages/Legal').then((m) => ({ default: m.Privacy })));
import ConsentGate from '@/components/ConsentGate';
import { isGuestMode } from '@/lib/guestMode';

// 最初はログイン画面。ログインしていればホームへ（チュートリアルはサイドの「チュートリアル」から）。
const GuideRedirect = () => {
  const { isAuthenticated } = useAuth();
  return <Navigate to={isAuthenticated || isGuestMode() ? '/home' : '/login'} replace />;
};

// ページを読みこんでいる間に出す、小さなくるくる
export const PageLoading = () => (
  <div className="flex justify-center py-16" aria-label="読みこみ中">
    <div className="w-7 h-7 border-4 border-stone-200 border-t-stone-700 rounded-full animate-spin"></div>
  </div>
);

/** スタッフと管理者だけが入れる場所（正解データ作り）。ほかの人には案内だけ出す */
const StaffOnly = () => {
  const { user } = useAuth();
  if (user && (user.role === 'admin' || user.role === 'staff')) return <Outlet />;
  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="max-w-sm text-center space-y-3">
        <h1 className="text-xl font-bold text-stone-900">このページはスタッフ専用です</h1>
        <p className="text-sm text-stone-600">正解データ作りは、社内のスタッフと管理者のアカウントで使えます。</p>
        <a href="/home" className="inline-block text-sm font-semibold text-brand-700 underline">ホームへ戻る</a>
      </div>
    </div>
  );
};

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, isAuthenticated } = useAuth();

  // ログイン後に一度だけ、この端末に残っている旧データ（localStorage）をサーバーへ移す
  useEffect(() => { if (isAuthenticated) runMigration(); }, [isAuthenticated]);

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-stone-200 border-t-stone-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  // Render the main app（メニューのない画面のぶんの読みこみ中表示。メニューのある画面は AppLayout の中で出す）
  return (
    <Suspense fallback={<PageLoading />}>
    <ConsentGate>
    <Routes>
      <Route path="/" element={<GuideRedirect />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      {/* アプリ本体と印刷・共有画面はログイン必須。門をレイアウトの外に置き、
          未ログイン時はヘッダーや各ページの処理も読みこまない。 */}
      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route path="/home" element={<Home />} />
          <Route path="/tutorial" element={<Tutorial />} />
          <Route path="/upload" element={<VideoUpload />} />
          <Route path="/reference-videos" element={<ReferenceVideos />} />
          <Route path="/players" element={<Players />} />
          <Route path="/analyses" element={<AnalysisList />} />
          <Route path="/analysis/:id" element={<AnalysisDetail />} />
          <Route path="/progress" element={<Navigate to="/analyses" replace />} />
          <Route path="/kengo" element={<Kengo />} />
          <Route path="/trivia" element={<Trivia />} />
          <Route path="/proposals" element={<Proposals />} />
          <Route path="/by-age" element={<ByAge />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/my-data" element={<MyData />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/ground-truth" element={<GroundTruth />} />
          <Route path="/ground-truth/check" element={<GroundTruthCheck />} />
          <Route path="/ground-truth/all" element={<GroundTruthAll />} />
          <Route path="/family" element={<Family />} />
        </Route>
        {/* 選手1人の心技体の結果。アプリのメニューを出さない別の画面（印刷・共有用） */}
        <Route path="/karte" element={<Karte />} />
        <Route path="*" element={<PageNotFound />} />
      </Route>
      {/* 正解データ作り（印付け）。社内のスタッフと管理者だけが使う（ログイン必須）。
          動画と骨格はその人のPCの中で開くだけで、サーバーには送らない。送るのは印（JSON）だけ */}
      <Route element={<ProtectedRoute />}>
        <Route element={<StaffOnly />}>
          <Route path="/label" element={<Label />} />
          <Route path="/label/strikes" element={<LabelStrikes />} />
          <Route path="/label/tracking" element={<LabelTracking />} />
          <Route path="/label/check" element={<LabelCheck />} />
          <Route path="/label/youtube" element={<LabelYoutube />} />
          <Route path="/label/teacher" element={<LabelTeacher />} />
          <Route path="/label/fix" element={<LabelFix />} />
          <Route path="/label/merge" element={<LabelMerge />} />
          <Route path="/label/positions" element={<LabelPositions />} />
          <Route path="/label/shinai" element={<LabelShinai />} />
          <Route path="/label/people" element={<LabelPeople />} />
          <Route path="/label/men" element={<LabelMen />} />
          <Route path="/label/guide" element={<LabelGuide />} />
          <Route path="/label/tutorial" element={<LabelTutorial />} />
        </Route>
      </Route>
    </Routes>
    </ConsentGate>
    </Suspense>
  );
};


function App() {

  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <Router>
          <ScrollToTop />
          <AuthenticatedApp />
        </Router>
        <Toaster />
      </QueryClientProvider>
    </AuthProvider>
  )
}

export default App
