// パスワードの入力らん。右の「目」のボタンで、入れた文字を見せる／かくすを切りかえる。
// Caps Lock がオンのときと、全角の文字が入ったときは、下に知らせる（ログインできない原因になりやすいため）
import React, { useState } from 'react';
import { Eye, EyeOff, AlertTriangle } from 'lucide-react';
import { Input } from '@/components/ui/input';

type Props = Omit<React.ComponentProps<typeof Input>, 'type'>;

export default function PasswordInput({ className = '', onKeyDown, onKeyUp, ...props }: Props) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const value = String(props.value ?? '');
  const wide = /[^\x20-\x7e]/.test(value);   // 半角の英数字・記号以外（全角など）
  const checkCaps = (e: React.KeyboardEvent<HTMLInputElement>) => setCaps(e.getModifierState?.('CapsLock') ?? false);
  return (
    <>
      <div className="relative">
        <Input {...props} type={show ? 'text' : 'password'} className={`${className} pr-12`}
          onKeyDown={(e) => { checkCaps(e); onKeyDown?.(e); }}
          onKeyUp={(e) => { checkCaps(e); onKeyUp?.(e); }} />
        <button type="button" onClick={() => setShow((v) => !v)}
          aria-label={show ? 'パスワードをかくす' : 'パスワードを表示する'} aria-pressed={show}
          title={show ? 'かくす' : '表示する'}
          className="absolute right-1 top-1/2 -translate-y-1/2 h-10 w-10 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
          {show ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
        </button>
      </div>
      {(caps || wide) && (
        <p role="status" className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-amber-700">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {caps && 'Caps Lock がオンです（大文字と小文字が逆になります）。'}
            {wide && '全角の文字が入っています。日本語入力をオフにして、半角で入れてください。'}
          </span>
        </p>
      )}
    </>
  );
}
