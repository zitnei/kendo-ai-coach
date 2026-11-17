import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { ImageSegmenter, FilesetResolver } from '@mediapipe/tasks-vision';
import { Play, Pause } from 'lucide-react';
import type { Frame, Pose } from '@/lib/types';

// 3Dで見る（デモ）: 確認した2人を、動画から切り抜いて3Dの試合場に立たせる。VRゴーグルでは中に入って見られる。
// 2人の場所は骨格（足の位置と体の大きさ）から推し量る。見た目は動画の切り抜き（板）なので、横から見ると平たい。
// 動画は端末の中だけで扱い、外には送らない（人の切り抜きAIはブラウザの中で動く）。

const FPS = 10;
const MP_VERSION = '0.10.14';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}/wasm`;
const SEG_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const REAL_H = 1.75;     // 面をかぶった人の高さ（m）のめやす
const FOCAL = 1.4;       // 画面の高さを1としたときのカメラの焦点距離（縦の画角 約40度）
const CW = 192, CH = 384; // 切り抜き1人ぶんの絵の大きさ
const COLORS = ['#e04848', '#3b6fe0'];
// 切り抜きを、その人の骨格のまわりだけに絞る（後ろの観客や相手を混ぜない）
const LIMBS: [string, string][] = [
  ['left_shoulder', 'right_shoulder'], ['left_hip', 'right_hip'], ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'],
  ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'], ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
  ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'], ['right_hip', 'right_knee'], ['right_knee', 'right_ankle'],
  ['left_shoulder', 'right_hip'], ['right_shoulder', 'left_hip'],
];
const bodyMask = document.createElement('canvas'); bodyMask.width = CW; bodyMask.height = CH;

function poseAt(frames: Frame[], t: number, r: number): Pose | null {
  const f = frames[Math.min(frames.length - 1, Math.max(0, Math.round(t * FPS)))];
  return (f?.poses?.[r] as Pose) || null;
}

// 骨格から、その人の枠（動画の0〜1の座標）と足の位置・体の高さ
function bodyBox(p: Pose | null) {
  if (!p) return null;
  const pts = Object.values(p).filter((j: any) => j && (j.visibility ?? 1) > 0.2) as any[];
  if (pts.length < 5) return null;
  const xs = pts.map((j) => j.x), ys = pts.map((j) => j.y);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const h = Math.max(0.02, bottom - top);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  return { cx, foot: bottom, h: h * 1.12 };   // 頭の上（面）の分を少し足す
}

export default function Arena3D({ videoUrl, skeleton }: { videoUrl: string; skeleton: Frame[] }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [cutout, setCutout] = useState<'loading' | 'on' | 'off'>('loading');

  useEffect(() => {
    const mount = mountRef.current, video = videoRef.current;
    if (!mount || !video) return;
    let disposed = false;
    let segmenter: ImageSegmenter | null = null;

    // ---- 場面 ----
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.xr.enabled = true;
    mount.appendChild(renderer.domElement);
    const vrBtn = VRButton.createButton(renderer);
    vrBtn.style.position = 'absolute';
    mount.appendChild(vrBtn);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#2a2622');
    scene.fog = new THREE.Fog('#2a2622', 14, 30);
    const camera = new THREE.PerspectiveCamera(55, mount.clientWidth / mount.clientHeight, 0.05, 100);
    camera.position.set(0, 1.7, 5);
    const rig = new THREE.Group();     // VRで立つ位置（試合場の外、正面）
    rig.position.set(0, 0, 4.5);
    scene.add(rig);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1, 0);
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 1.5; controls.maxDistance = 14;
    controls.update();
    renderer.xr.addEventListener('sessionstart', () => { rig.add(camera); camera.position.set(0, 0, 0); });
    renderer.xr.addEventListener('sessionend', () => { rig.remove(camera); camera.position.set(0, 1.7, 5); controls.update(); });

    scene.add(new THREE.HemisphereLight('#fff6e8', '#5a4630', 1.2));
    const sun = new THREE.DirectionalLight('#ffffff', 0.8); sun.position.set(3, 8, 4); scene.add(sun);

    // 床（板張り）と試合場の白線（一辺11m、中心の×、開始線）
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: '#b98a55', roughness: 0.7 }));
    floor.rotation.x = -Math.PI / 2; scene.add(floor);
    const lineMat = new THREE.MeshBasicMaterial({ color: '#f4f1ea' });
    const line = (w: number, d: number, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lineMat);
      m.rotation.x = -Math.PI / 2; m.position.set(x, 0.002, z); scene.add(m);
    };
    const S = 11, T = 0.06;
    line(S, T, 0, -S / 2); line(S, T, 0, S / 2); line(T, S, -S / 2, 0); line(T, S, S / 2, 0);
    line(0.3, T, 0, 0); line(T, 0.3, 0, 0);
    line(T, 0.7, -0.7, 0); line(T, 0.7, 0.7, 0);

    // ---- 2人（動画の切り抜きを貼った板）----
    const players = [0, 1].map((r) => {
      const canvas = document.createElement('canvas'); canvas.width = CW; canvas.height = CH;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide }));
      mesh.visible = false; scene.add(mesh);
      // 足元の色の輪（①赤・②青）
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.42, 40), new THREE.MeshBasicMaterial({ color: COLORS[r], transparent: true, opacity: 0.85 }));
      ring.rotation.x = -Math.PI / 2; ring.visible = false; scene.add(ring);
      return { canvas, ctx, tex, mesh, ring, pos: null as THREE.Vector3 | null, lastFrame: -1 };
    });

    // 動画の中の位置 → 試合場の位置。2人の真ん中が試合場の中心に来るように、動画全体でずらす
    const toWorld = (b: { cx: number; foot: number; h: number }, aspect: number) => {
      const z = FOCAL * REAL_H / b.h;
      const x = (b.cx - 0.5) * aspect * z / FOCAL;
      return new THREE.Vector3(x, 0, -z);
    };
    let center = new THREE.Vector3(0, 0, -6);
    const computeCenter = (aspect: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < skeleton.length; i += 5) for (const r of [0, 1]) {
        const b = bodyBox((skeleton[i]?.poses?.[r] as Pose) || null);
        if (b) pts.push(toWorld(b, aspect));
      }
      if (!pts.length) return;
      const med = (a: number[]) => a.sort((p, q) => p - q)[Math.floor(a.length / 2)];
      center = new THREE.Vector3(med(pts.map((p) => p.x)), 0, med(pts.map((p) => p.z)));
    };

    // 人の切り抜き（ブラウザの中で動くAI。読めなければ楕円でぼかす）
    (async () => {
      try {
        const files = await FilesetResolver.forVisionTasks(WASM_URL);
        const s = await ImageSegmenter.createFromOptions(files, {
          baseOptions: { modelAssetPath: SEG_MODEL, delegate: 'GPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
        });
        if (disposed) { s.close(); return; }
        segmenter = s; setCutout('on'); players.forEach((p) => { p.lastFrame = -1; });
      } catch { if (!disposed) setCutout('off'); }
    })();

    const drawCutout = (pl: typeof players[number], b: { cx: number; foot: number; h: number }, pose: Pose) => {
      const vw = video.videoWidth, vh = video.videoHeight;
      const hpx = b.h * vh * 1.08, wpx = hpx * (CW / CH);
      const sx = b.cx * vw - wpx / 2, sy = b.foot * vh - hpx * 0.97;
      const { ctx, canvas } = pl;
      ctx.clearRect(0, 0, CW, CH);
      ctx.drawImage(video, sx, sy, wpx, hpx, 0, 0, CW, CH);
      // 骨格のまわり（太い線・頭は大きめの丸）をぼかした絵 → この人の範囲
      const mctx = bodyMask.getContext('2d', { willReadFrequently: true })!;
      mctx.clearRect(0, 0, CW, CH);
      const P = (n: string) => { const j: any = (pose as any)[n]; return j && (j.visibility ?? 1) > 0.2 ? [(j.x * vw - sx) / wpx * CW, (j.y * vh - sy) / hpx * CH] : null; };
      const lw = CH * 0.16;
      mctx.filter = 'blur(6px)'; mctx.strokeStyle = '#000'; mctx.fillStyle = '#000'; mctx.lineCap = 'round'; mctx.lineWidth = lw;
      for (const [a, c] of LIMBS) { const pa = P(a), pc = P(c); if (pa && pc) { mctx.beginPath(); mctx.moveTo(pa[0], pa[1]); mctx.lineTo(pc[0], pc[1]); mctx.stroke(); } }
      const nose = P('nose') || P('left_shoulder');
      if (nose) { mctx.beginPath(); mctx.arc(nose[0], nose[1] - CH * 0.02, CH * 0.1, 0, Math.PI * 2); mctx.fill(); }
      for (const n of ['left_ankle', 'right_ankle']) { const q = P(n); if (q) { mctx.beginPath(); mctx.arc(q[0], q[1] + CH * 0.01, CH * 0.06, 0, Math.PI * 2); mctx.fill(); } }
      mctx.filter = 'none';
      const body = mctx.getImageData(0, 0, CW, CH).data;
      if (segmenter) {
        try {
          const res = segmenter.segment(canvas);
          const m = res.confidenceMasks?.[0];
          if (m) {
            const a = m.getAsFloat32Array(), mw = m.width, mh = m.height;
            const img = ctx.getImageData(0, 0, CW, CH);
            for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
              const v = a[Math.floor(y * mh / CH) * mw + Math.floor(x * mw / CW)];
              const k = y * CW + x;
              img.data[k * 4 + 3] = Math.max(0, Math.min(255, (v - 0.25) * 2 * body[k * 4 + 3]));
            }
            ctx.putImageData(img, 0, 0);
          }
          res.close();
          return;
        } catch { /* 切り抜けなければ楕円 */ }
      }
      // 切り抜きAIが無いときは、骨格のまわりだけ残す
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(bodyMask, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    };

    const onMeta = () => { setDur(video.duration || 0); computeCenter(video.videoWidth / Math.max(1, video.videoHeight)); };
    video.addEventListener('loadedmetadata', onMeta);
    if (video.readyState >= 1) onMeta();

    const camPos = new THREE.Vector3();
    renderer.setAnimationLoop(() => {
      if (video.readyState >= 2 && video.videoWidth) {
        const aspect = video.videoWidth / video.videoHeight;
        const t = video.currentTime;
        const fi = Math.round(t * FPS);
        players.forEach((pl, r) => {
          const pose = poseAt(skeleton, t, r);
          const b = bodyBox(pose);
          if (!b) { pl.mesh.visible = false; pl.ring.visible = false; return; }
          const target = toWorld(b, aspect).sub(center);
          pl.pos = pl.pos ? pl.pos.lerp(target, 0.35) : target;
          const hM = REAL_H * 1.08;   // 板の高さ（m）: 切り抜きの高さ（体の1.08倍）を実際の大きさに
          pl.mesh.scale.set(hM * CW / CH, hM, 1);
          pl.mesh.position.set(pl.pos.x, hM / 2 - hM * 0.03, pl.pos.z);
          pl.ring.position.set(pl.pos.x, 0.004, pl.pos.z);
          if (fi !== pl.lastFrame) { drawCutout(pl, b, pose!); pl.tex.needsUpdate = true; pl.lastFrame = fi; }
          // 見ている人の方へ向ける（縦の軸だけ回す）
          (renderer.xr.isPresenting ? camera.getWorldPosition(camPos) : camPos.copy(camera.position));
          pl.mesh.rotation.y = Math.atan2(camPos.x - pl.pos.x, camPos.z - pl.pos.z);
          pl.mesh.visible = true; pl.ring.visible = true;
        });
      }
      if (!renderer.xr.isPresenting) controls.update();
      renderer.render(scene, camera);
    });

    const onResize = () => {
      camera.aspect = mount.clientWidth / mount.clientHeight; camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
    };
    const ro = new ResizeObserver(onResize); ro.observe(mount);

    return () => {
      disposed = true;
      ro.disconnect();
      renderer.setAnimationLoop(null);
      video.removeEventListener('loadedmetadata', onMeta);
      segmenter?.close();
      players.forEach((p) => { p.tex.dispose(); p.mesh.geometry.dispose(); (p.mesh.material as THREE.Material).dispose(); });
      renderer.dispose();
      while (mount.firstChild) mount.removeChild(mount.firstChild);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoUrl, skeleton]);

  const toggle = () => {
    const v = videoRef.current; if (!v) return;
    if (v.paused) { v.play(); setPlaying(true); } else { v.pause(); setPlaying(false); }
  };

  return (
    <div className="space-y-2">
      <div ref={mountRef} className="relative w-full aspect-video rounded-xl overflow-hidden bg-stone-900 [&>button]:!bottom-3 [&>button]:!left-auto [&>button]:!right-3 [&>button]:!w-auto [&>button]:!px-3" />
      <video ref={videoRef} src={videoUrl} muted playsInline loop preload="auto" className="hidden"
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} />
      <div className="flex items-center gap-3">
        <button onClick={toggle} className="grid h-9 w-9 place-items-center rounded-full bg-stone-900 text-white" aria-label={playing ? '止める' : '再生'}>
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <input type="range" min={0} max={dur || 0} step={0.1} value={time} className="flex-1 accent-stone-800"
          onChange={(e) => { const v = videoRef.current; if (v) v.currentTime = Number(e.target.value); }} aria-label="再生位置" />
        <span className="text-xs tabular-nums text-stone-500 w-20 text-right">{time.toFixed(1)} / {dur.toFixed(0)}秒</span>
      </div>
      <p className="text-[11px] text-stone-500 leading-relaxed">
        指（マウス）でドラッグすると回り込めます。ゴーグル（Quest など）のブラウザでは右下の「ENTER VR」で中に入れます。
        2人の場所は骨格から推し量っています。見た目は動画の切り抜きなので、真横から見ると平たく見えます。
        {cutout === 'off' && '（人の切り抜きAIを読めなかったため、ぼかしで表示しています）'}
      </p>
    </div>
  );
}
