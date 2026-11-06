// 利用規約・プライバシーポリシーへの同意の記録。この端末に残す。
// 規約の中身を変えたときは TERMS_VERSION を上げる（同意をもう一度とる）。
export const TERMS_VERSION = '2026-11-02';

const KEY = 'kendo_consent';

export interface ConsentRecord {
  version: string;
  at: string;
  /** 18歳未満の選手が含まれる場合の、保護者の同意 */
  guardian: boolean;
}

export function loadConsent(): ConsentRecord | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ConsentRecord) : null;
  } catch {
    return null;
  }
}

export function saveConsent(guardian: boolean): void {
  const rec: ConsentRecord = { version: TERMS_VERSION, at: new Date().toISOString(), guardian };
  try { localStorage.setItem(KEY, JSON.stringify(rec)); } catch { /* 記録できなくても使える */ }
}

export function hasCurrentConsent(): boolean {
  const c = loadConsent();
  return !!c && c.version === TERMS_VERSION;
}
