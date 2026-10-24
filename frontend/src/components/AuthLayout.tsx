import React from "react";
import logo from "@/assets/logo1.png";

// ログイン・新規登録・パスワード再設定の画面の枠。上に彩士館のロゴとアプリ名を出す
export default function AuthLayout({ title, subtitle, footer, children }: any) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <img src={logo} alt="剣道コミュニティ 彩士館" className="mx-auto h-24 sm:h-28 w-auto object-contain" />
          <div className="mt-2 text-xl font-bold tracking-widest text-foreground">剣道AIコーチ</div>
          <h1 className="mt-5 text-2xl font-bold tracking-tight text-foreground">{title}</h1>
          {subtitle && <p className="text-muted-foreground mt-2">{subtitle}</p>}
        </div>
        <div className="bg-card rounded-2xl shadow-sm border border-border p-8">
          {children}
        </div>
        {footer && (
          <p className="text-center text-sm text-muted-foreground mt-6">{footer}</p>
        )}
      </div>
    </div>
  );
}
