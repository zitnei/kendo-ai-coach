"""3Dモデルから描いた竹刀を、実際の道場の映像に合成して学習データを作る。

正解（竹刀がどこにあるか）は合成した時点で分かっているので、
人手で印を付ける作業がいらない。これが3Dモデルを使う最大の利点。

作るもの: 128x128の切り出し画像 と、同じ大きさの「竹刀の位置」マスク。
背景は実際の試合映像から取るので、床の木目・観客・防具といった
本番と同じ紛らわしさを含んだ状態で学習できる。
"""
import json, math, os, random, sys
import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import paths

sys.stdout.reconfigure(encoding='utf-8')
SPRITE = paths.SPRITE
VIDEOS = paths.videos()
OUT = paths.DATA_DIR

CROP = 224
# スプライト上の位置（描画結果から実測）
SP_TIP_X = 11        # 剣先
SP_GRIP_X = 1420     # 両手で握る位置（鍔のうしろ、柄の中ほど）
SP_BUTT_X = 1590     # 柄頭


def load_sprite():
    img = cv2.imdecode(np.fromfile(SPRITE, dtype=np.uint8), cv2.IMREAD_UNCHANGED)
    return img[..., :3], img[..., 3]


def grab_backgrounds(n_per_video=400):
    """実映像から背景の切り出しを集める。床・壁・観客・防具などが入る。"""
    bgs = []
    for path in VIDEOS:
        if not os.path.exists(path):
            continue
        cap = cv2.VideoCapture(path)
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        for k in range(n_per_video):
            cap.set(cv2.CAP_PROP_POS_FRAMES, random.randrange(max(1, total)))
            ok, fr = cap.read()
            if not ok:
                continue
            h, w = fr.shape[:2]
            s = random.randint(CROP, min(h, w) // 2)
            x = random.randint(0, w - s)
            y = random.randint(0, h - s)
            bgs.append(cv2.resize(fr[y:y + s, x:x + s], (CROP, CROP)))
        cap.release()
    return bgs


def make_sample(sprite_bgr, sprite_a, bg):
    """背景に竹刀を1本合成し、(画像, マスク, 角度, 長さ) を返す。"""
    img = bg.copy().astype(np.float32)
    H = W = CROP
    # 手の位置は中央付近（本番でも手首を中心に切り出すため）
    gx = W / 2 + random.uniform(-6, 6)
    gy = H / 2 + random.uniform(-6, 6)
    # 竹刀の見かけの長さ。切り出し窓は竹刀の実寸に合わせるので、
    # 真横を向いていれば窓の 0.6〜0.9 を占める。こちらを向くほど短く見える。
    # 窓は「握り→剣先」の2倍強を取るので、真横向きでも窓の半分弱に収まる
    full = random.uniform(0.40, 0.60) * CROP
    # 奥行き方向の縮み。以前は 0.28〜1.0 を一様に選んでいたが、それだと学習データの
    # 竹刀の長さが中央値で肩〜腰の1.66倍にしかならず、実物より短かった。
    # 実映像を窓9倍で切り出して剣先を実測したところ、握り→剣先は肩〜腰の
    # 2.2〜3.5倍（4コマ: 2.2 / 2.6 / 2.8 / 3.5）。試合を横から撮った映像では
    # 竹刀はほぼ画面と平行に写るので、大きく縮むのは正面を向いた瞬間などの例外。
    # モデルが実映像で竹刀を途中までしか出さないのは、この偏りが原因だった。
    fore = random.uniform(0.75, 1.0) if random.random() < 0.8 else random.uniform(0.30, 0.75)
    length = max(18.0, full * fore)
    ang = random.uniform(0, 360)
    thick = random.uniform(0.7, 1.4)

    sp_len = SP_GRIP_X - SP_TIP_X
    s = length / sp_len                               # 握り→剣先が length になる倍率
    sh, sw = sprite_a.shape
    # スプライトを縮小し、握り位置を原点にして回転、手の位置へ置く
    small_w = max(2, int(sw * s))
    small_h = max(2, int(sh * s * thick))
    sb = cv2.resize(sprite_bgr, (small_w, small_h), interpolation=cv2.INTER_AREA)
    sa = cv2.resize(sprite_a, (small_w, small_h), interpolation=cv2.INTER_AREA)
    gx_s, gy_s = SP_GRIP_X * s, small_h / 2.0
    tip_s = SP_TIP_X * s

    ca, sa_ = math.cos(math.radians(ang)), math.sin(math.radians(ang))
    M = np.array([[ca, -sa_, gx - (ca * gx_s - sa_ * gy_s)],
                  [sa_, ca, gy - (sa_ * gx_s + ca * gy_s)]], np.float32)
    warp = cv2.warpAffine(sb, M, (W, H), flags=cv2.INTER_LINEAR, borderValue=(0, 0, 0))
    mask = cv2.warpAffine(sa, M, (W, H), flags=cv2.INTER_LINEAR, borderValue=0)

    # 明るさ・色・コントラストを背景になじませる。
    # 実映像の竹刀は遠く小さく写り、はっきりした色は出ないので、
    # 合成でも十分に淡くしておかないと本番で見つけられない。
    gain = random.uniform(0.45, 1.15)
    tint = np.array([random.uniform(0.85, 1.12) for _ in range(3)], np.float32)
    warp = warp.astype(np.float32) * gain * tint
    fade = random.uniform(0.35, 1.0)                  # 背景に溶け込む度合い
    bg_mean = bg.astype(np.float32).mean((0, 1))
    warp = warp * fade + bg_mean * (1 - fade)
    if random.random() < 0.55:                        # 振りの速さによるぶれ
        k = random.choice([3, 5, 7, 9])
        ker = np.zeros((k, k), np.float32)
        cv2.line(ker, (0, k // 2), (k - 1, k // 2), 1.0, 1)
        ker = cv2.warpAffine(ker, cv2.getRotationMatrix2D((k / 2, k / 2), -ang, 1.0), (k, k))
        ssum = ker.sum()
        if ssum > 0:
            ker /= ssum
            warp = cv2.filter2D(warp, -1, ker)
            mask = cv2.filter2D(mask, -1, ker)

    a3 = (mask.astype(np.float32) / 255.0)[..., None]
    img = warp * a3 + img * (1 - a3)

    # 一部が体や相手に隠れる場面を作る
    if random.random() < 0.45:
        n = random.randint(1, 2)
        for _ in range(n):
            rw = random.randint(12, 46)
            rh = random.randint(12, 46)
            rx = random.randint(0, W - rw)
            ry = random.randint(0, H - rh)
            patch = bg[ry:ry + rh, rx:rx + rw].astype(np.float32)
            img[ry:ry + rh, rx:rx + rw] = patch
            mask[ry:ry + rh, rx:rx + rw] = 0

    img = np.clip(img, 0, 255).astype(np.uint8)
    # 実映像は動画圧縮とピント・動きのぼけで細い竹刀がにじむ。
    # 合成が鮮明なままだと、本番で竹刀を見つけられない（実測で確認）。
    if random.random() < 0.8:
        f = random.uniform(0.45, 0.9)
        small = cv2.resize(img, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
        img = cv2.resize(small, (CROP, CROP), interpolation=cv2.INTER_LINEAR)
    if random.random() < 0.8:
        img = cv2.GaussianBlur(img, (3, 3), random.uniform(0.4, 1.6))
    if random.random() < 0.8:                          # 動画圧縮のノイズ
        q = random.randint(28, 72)
        ok, enc = cv2.imencode('.jpg', img, [cv2.IMWRITE_JPEG_QUALITY, q])
        if ok:
            img = cv2.imdecode(enc, 1)
    m = (mask > 60).astype(np.uint8) * 255
    # 剣先の位置（正解）
    tipx = gx + math.cos(math.radians(ang)) * (gx_s - tip_s)
    tipy = gy + math.sin(math.radians(ang)) * (gx_s - tip_s)
    return img, m, ang, length, (gx, gy), (tipx, tipy)


def main(n=24000):
    os.makedirs(OUT, exist_ok=True)
    random.seed(7)
    sb, sa = load_sprite()
    print('背景を集めています...')
    bgs = grab_backgrounds()
    print('背景 %d 枚' % len(bgs))
    X = np.zeros((n, CROP, CROP, 3), np.uint8)
    Y = np.zeros((n, CROP, CROP), np.uint8)
    meta = np.zeros((n, 4), np.float32)
    for i in range(n):
        img, m, ang, length, grip, tip = make_sample(sb, sa, random.choice(bgs))
        X[i] = img
        Y[i] = m
        meta[i] = (math.cos(math.radians(ang)), math.sin(math.radians(ang)),
                   length / CROP, 1.0)
        if (i + 1) % 4000 == 0:
            print('  %d / %d' % (i + 1, n))
    np.savez_compressed(os.path.join(OUT, 'train.npz'), X=X, Y=Y, meta=meta)
    print('保存しました', os.path.join(OUT, 'train.npz'))
    # 目視確認用に何枚か出す
    for k in range(8):
        img, m, ang, length, grip, tip = make_sample(sb, sa, random.choice(bgs))
        vis = img.copy()
        vis[m > 0] = (0.4 * vis[m > 0] + 0.6 * np.array([0, 255, 255])).astype(np.uint8)
        cv2.circle(vis, (int(tip[0]), int(tip[1])), 4, (0, 0, 255), -1)
        cv2.imencode('.png', cv2.resize(vis, (256, 256), interpolation=cv2.INTER_NEAREST))[1] \
            .tofile(os.path.join(OUT, 'sample%d.png' % k))


if __name__ == '__main__':
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 24000)
