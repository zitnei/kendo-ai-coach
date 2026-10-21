// パスワードの入力らん。右の「目」のボタンで、入れた文字を見せる／かくすを切りかえる
import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/input';

type Props = Omit<React.ComponentProps<typeof Input>, 'type'>;

export default function PasswordInput({ className = '', ...props }: Props) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={show ? 'text' : 'password'} className={`${className} pr-12`} />
      <button type="button" onClick={() => setShow((v) => !v)}
        aria-label={show ? 'パスワードをかくす' : 'パスワードを表示する'} aria-pressed={show}
        title={show ? 'かくす' : '表示する'}
        className="absolute right-1 top-1/2 -translate-y-1/2 h-10 w-10 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground">
        {show ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
      </button>
    </div>
  );
}
