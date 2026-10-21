import { useEffect } from 'react';
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, Navigate } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';

import ScrollToTop from './components/ScrollToTop';
import ProtectedRoute from '@/components/ProtectedRoute';
import { runMigration } from '@/lib/migrate';
import AppLayout from '@/components/kendo/AppLayout';
import Login from '@/pages/Login';
import Register from '@/pages/Register';
import ForgotPassword from '@/pages/ForgotPassword';
import ResetPassword from '@/pages/ResetPassword';
import Home from '@/pages/Home';
import VideoUpload from '@/pages/VideoUpload';
import ReferenceVideos from '@/pages/ReferenceVideos';
import AnalysisList from '@/pages/AnalysisList';
import AnalysisDetail from '@/pages/AnalysisDetail';
import Players from '@/pages/Players';
import Kengo from '@/pages/Kengo';
import Trivia from '@/pages/Trivia';
import ByAge from '@/pages/ByAge';
// 「成長推移」ページは「分析一覧」に統合済み（/progress は互換のためリダイレクト）
import Chat from '@/pages/Chat';
import Admin from '@/pages/Admin';
import Family from '@/pages/Family';
import Tutorial from '@/pages/Tutorial';
import Karte from '@/pages/Karte';
import Label from '@/pages/Label';
import LabelStrikes from '@/pages/LabelStrikes';
import LabelTracking from '@/pages/LabelTracking';
import LabelCheck from '@/pages/LabelCheck';
import LabelYoutube from '@/pages/LabelYoutube';
import LabelTeacher from '@/pages/LabelTeacher';
import LabelFix from '@/pages/LabelFix';
import Proposals from '@/pages/Proposals';

// 最初はログイン画面。ログインしていればホームへ（チュートリアルはサイドの「チュートリアル」から）。
const GuideRedirect = () => {
  const { isAuthenticated } = useAuth();
  return <Navigate to={isAuthenticated ? '/home' : '/login'} replace />;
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

  // Render the main app
  return (
    <Routes>
      <Route path="/" element={<GuideRedirect />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      {/* ログインは任意。未ログインでも一通り使えるようにする（保存先は端末内）。
          道場で「まず使ってみる」ができないと、その場で試していただけないため。
          ログインするとサーバー保存に切り替わり、端末内の分は migrate.ts が移す。 */}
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
          <Route path="/admin" element={<Admin />} />
          <Route path="/family" element={<Family />} />
      </Route>
      {/* 選手1人の心技体の結果。アプリのメニューを出さない別の画面（印刷・共有用） */}
      <Route path="/karte" element={<Karte />} />
      {/* 正解データ作り（印付け）。大学生のPCでも使えるよう、ログイン不要・メニューなし。
          動画と骨格はその人のPCの中で開くだけで、サーバーには送らない */}
      <Route path="/label" element={<Label />} />
      <Route path="/label/strikes" element={<LabelStrikes />} />
      <Route path="/label/tracking" element={<LabelTracking />} />
      <Route path="/label/check" element={<LabelCheck />} />
      <Route path="/label/youtube" element={<LabelYoutube />} />
      <Route path="/label/teacher" element={<LabelTeacher />} />
      <Route path="/label/fix" element={<LabelFix />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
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