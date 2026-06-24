import React from 'react';
import { Link } from 'react-router-dom';
import { Upload, Video, BarChart3, Brain, Target, Zap, ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

const FEATURES = [
  {
    icon: Upload,
    title: '動画アップロード',
    desc: '複数の練習動画をまとめてアップロード',
  },
  {
    icon: Brain,
    title: 'AI骨格解析',
    desc: '動画から骨格座標を自動抽出し、フォームを数値化',
  },
  {
    icon: Target,
    title: 'お手本比較',
    desc: '8段範士のお手本動画とDTWで動作同期・比較',
  },
  {
    icon: BarChart3,
    title: '6指標スコア',
    desc: '左手・引き手・体幹・左足・タイミング・残心を100点評価',
  },
  {
    icon: Zap,
    title: 'AIコーチコメント',
    desc: '良い点と改善点を具体的な練習方法とともにフィードバック',
  },
  {
    icon: Video,
    title: '骨格オーバーレイ',
    desc: '動画上に骨格を重ねて表示し、動きの違いを可視化',
  },
];

export default function Home() {
  return (
    <div className="space-y-16">
      {/* Hero */}
      <section className="text-center pt-8 pb-4">
        <div className="inline-flex items-center gap-2 bg-blue-50 text-blue-700 text-xs font-medium px-3 py-1 rounded-full mb-6">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
          AI剣道フォーム分析
        </div>
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-gray-900 mb-4">
          Kendo AI Coach
        </h1>
        <p className="text-lg text-gray-500 max-w-2xl mx-auto leading-relaxed mb-8">
          練習動画をアップロードするだけで、お手本動画と自動比較。
          <br className="hidden sm:block" />
          AIが骨格を解析し、面打ちのフォームを6つの指標でスコアリングします。
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link to="/upload">
            <Button size="lg" className="gap-2 bg-blue-600 hover:bg-blue-700 px-6">
              <Upload className="h-4 w-4" />
              動画をアップロード
            </Button>
          </Link>
          <Link to="/reference-videos">
            <Button size="lg" variant="outline" className="gap-2 px-6">
              <Video className="h-4 w-4" />
              お手本動画を見る
            </Button>
          </Link>
        </div>
      </section>

      {/* How it works */}
      <section>
        <div className="text-center mb-10">
          <h2 className="text-2xl font-bold text-gray-900 mb-2">分析の流れ</h2>
          <p className="text-gray-500">3ステップでフォーム分析が完了します</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            { step: '01', title: '動画アップロード', desc: '練習動画（MP4）を複数まとめてアップロードします。30秒以内の動画を推奨。' },
            { step: '02', title: 'AI解析', desc: '骨格抽出→正規化→DTW同期→フェーズ推定→スコア計算を自動実行します。' },
            { step: '03', title: '結果確認', desc: 'スコアカード、レーダーチャート、骨格オーバーレイ、AIコメントを確認できます。' },
          ].map(item => (
            <div key={item.step} className="relative bg-white rounded-2xl border border-gray-100 p-6 hover:shadow-lg transition-shadow">
              <span className="text-5xl font-black text-gray-100 absolute top-4 right-4">{item.step}</span>
              <h3 className="text-lg font-semibold text-gray-900 mb-2">{item.title}</h3>
              <p className="text-sm text-gray-500 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section>
        <div className="text-center mb-10">
          <h2 className="text-2xl font-bold text-gray-900 mb-2">主な機能</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map(f => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="bg-white rounded-xl border border-gray-100 p-5 hover:shadow-md transition-shadow">
                <div className="w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center mb-3">
                  <Icon className="h-5 w-5 text-blue-600" />
                </div>
                <h3 className="font-semibold text-gray-900 mb-1">{f.title}</h3>
                <p className="text-sm text-gray-500">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* CTA */}
      <section className="bg-gradient-to-r from-blue-600 to-indigo-700 rounded-2xl p-8 sm:p-12 text-center text-white">
        <h2 className="text-2xl sm:text-3xl font-bold mb-3">さっそく分析を始めましょう</h2>
        <p className="text-blue-100 mb-6 max-w-lg mx-auto">
          お手本動画を登録し、練習動画をアップロードするだけ。AIがあなたの剣道を分析します。
        </p>
        <Link to="/upload">
          <Button size="lg" className="bg-white text-blue-700 hover:bg-blue-50 gap-2 px-6">
            始める <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
      </section>
    </div>
  );
}