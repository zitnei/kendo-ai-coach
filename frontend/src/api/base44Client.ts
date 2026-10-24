// もとは Base44 の SDK だった。ログインとデータの保存を VPS（backend/accounts.py）に移したので、
// 今までの呼び出し（base44.entities.X.list など）がそのまま動くよう、同じ形の入れ物を VPS につなぐ。
// 新しく書く所は '@/lib/api' を直接使うこと。
import { auth, entities, uploadFile } from '@/lib/api';

export const base44 = {
  entities,
  auth: {
    me: auth.me,
    logout: async (redirectTo?: string) => {
      await auth.logout();
      if (redirectTo) window.location.href = redirectTo;
    },
    redirectToLogin: (_from?: string) => { window.location.href = '/login'; },
  },
  integrations: { Core: { UploadFile: ({ file }: { file: File }) => uploadFile(file) } },
};
