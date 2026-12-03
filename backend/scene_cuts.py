"""映像の切り替え（カット）・暗転・スロー再生を見つける。打突を数えてはいけない場面に印を付けるため。

- カット: 続く2コマで絵が大きく変わった（小さく縮めた白黒の絵の差の平均 > CUT_DIFF）。
  放送で別のカメラに切り替わると、選手の位置が飛び、拳の動きが打突に見えてしまう。
- 暗転: 画面がほとんど黒（明るさの平均 < DARK_MEAN）。題字・フェードの場面。
- スロー再生: 同じ絵を2回ずつ出す作り方のスロー（差が「ほぼ0・ふつう」と交互になる）。
  ※高速カメラで撮ったスローは絵が重ならないので、この方法では見つからない。

使い方: w = SceneWatch(); 元動画の全コマで w.feed(frame); 骨格を取るコマで w.mark() → そのコマの印。
最後に w.finish() で、スローの区間をコマの印に反映した一覧を返す。
"""
import numpy as np
import cv2

CUT_DIFF = 35.0      # 64×36 の白黒の差の平均（0〜255）。八段戦の放送でカメラ切り替え2か所をすべて拾い、ほかは0
DARK_MEAN = 22.0     # これより暗い絵は暗転・黒味
DUP_REL = 0.15       # 前後のふつうの差に比べて、これ未満の差なら「同じ絵の繰り返し」
SLOW_WIN = 15        # スローかを見る幅（元動画のコマ数、約0.5秒）
SLOW_FRAC = 0.35     # その幅で「同じ絵の繰り返し」がこの割合を超え、しかも交互ならスロー
MIN_MOTION = 0.4     # 前後の差がこれ未満の静かな場面は、繰り返しかどうかを決めない
SLOW_GAP = 30        # スローとスローの間がこのコマ数（約1秒）以内なら、間もスローとする


class SceneWatch:
    def __init__(self):
        self.prev = None
        self.diffs = []          # 元動画のコマごとの差
        self.cut_since = False
        self.dark = False
        self.marks = []          # 骨格を取るコマごとの印 {"cut", "dark"} と、元動画のコマ番号

    def feed(self, frame):
        g = cv2.cvtColor(cv2.resize(frame, (64, 36), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY).astype(np.float32)
        d = float(np.abs(g - self.prev).mean()) if self.prev is not None else 0.0
        self.diffs.append(d)
        if d > CUT_DIFF:
            self.cut_since = True
        self.dark = float(g.mean()) < DARK_MEAN
        self.prev = g

    def mark(self):
        m = {"cut": self.cut_since, "dark": self.dark, "src": len(self.diffs) - 1}
        self.cut_since = False
        self.marks.append(m)
        return m

    def slow_mask(self):
        """元動画のコマごとに、スロー再生（同じ絵の繰り返し）の中か"""
        d = np.array(self.diffs, np.float32)
        n = len(d)
        if n < SLOW_WIN * 2:
            return np.zeros(n, bool)
        # 前後3コマの「ふつうの差」（大きい方の中央値）と比べて、ほぼ0か
        dup = np.zeros(n, bool)
        for i in range(1, n):
            nb = d[max(1, i - 3):min(n, i + 4)]
            ref = float(np.median(nb[nb >= np.median(nb)]))
            if ref >= MIN_MOTION and d[i] < DUP_REL * ref:
                dup[i] = True
        slow = np.zeros(n, bool)
        for i in range(0, n - SLOW_WIN):
            w = dup[i:i + SLOW_WIN]
            frac = w.mean()
            if frac < SLOW_FRAC:
                continue
            # 交互（繰り返しが2つ続かない）であること。止まった絵が続くだけの場面と分ける
            runs = np.sum(w[1:] & w[:-1])
            if runs <= 1:
                slow[i:i + SLOW_WIN] = True
        # スローの中の静かな所（動きが小さくて決められない所）は、前後がスローなら1秒まで埋める
        idx = np.flatnonzero(slow)
        for a, b in zip(idx[:-1], idx[1:]):
            if 1 < b - a <= SLOW_GAP:
                slow[a:b] = True
        return slow

    def finish(self):
        slow = self.slow_mask()
        out = []
        for m in self.marks:
            s = m["src"]
            out.append({"cut": bool(m["cut"]), "dark": bool(m["dark"]), "slow": bool(slow[s]) if s < len(slow) else False})
        return out


def summary(marks):
    return {"cuts": sum(m["cut"] for m in marks), "dark": sum(m["dark"] for m in marks), "slow": sum(m["slow"] for m in marks)}
