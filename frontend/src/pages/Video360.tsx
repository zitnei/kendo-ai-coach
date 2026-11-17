import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { Play, Pause, Upload, Trash2 } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { putLocalVideo, getLocalVideoUrl, deleteLocalVideo } from '@/lib/localStore';

// 選んだ360度動画は、この端末の中（IndexedDB）に残して、次から選び直さなくても見られるようにする
type Saved = { id: string; name: string; at: string };
const LIST_KEY = 'vr360:list';
const readList = (): Saved[] => { try { return JSON.parse(localStorage.getItem(LIST_KEY) || '[]'); } catch { return []; } };
const writeList = (l: Saved[]) => { try { localStorage.setItem(LIST_KEY, JSON.stringify(l)); } catch { /* 保存できなくても見るのはできる */ } };

// 360度動画を見る（デモ・管理者だけ）。360度カメラ（Insta360 など）で撮った動画（正距円筒＝横:縦が2:1）を、
// 自分のまわり全体に貼って、その場にいるように見回す。VRゴーグルでは顔を向けた方が見える。
// 動画はこの端末の中だけで読み・残し、サーバーには送らない。

export default function Video360() {
  const { isAdmin } = useAuth();
  const mountRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [ratioWarn, setRatioWarn] = useState(false);
  const [saved, setSaved] = useState<Saved[]>(readList);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [note, setNote] = useState('');

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  useEffect(() => {
    const mount = mountRef.current, video = videoRef.current;
    if (!mount || !video || !url) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.xr.enabled = true;
    mount.appendChild(renderer.domElement);
    const vrBtn = VRButton.createButton(renderer);
    mount.appendChild(vrBtn);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, mount.clientWidth / mount.clientHeight, 0.1, 100);
    camera.position.set(0, 0, 0.01);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableZoom = false; controls.enablePan = false; controls.rotateSpeed = -0.35;
    controls.target.set(0, 0, 0); controls.update();

    const tex = new THREE.VideoTexture(video);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.SphereGeometry(50, 64, 32);
    geo.scale(-1, 1, 1);            // 内側から見る
    const sphere = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }));
    scene.add(sphere);

    renderer.setAnimationLoop(() => {
      if (!renderer.xr.isPresenting) controls.update();
      renderer.render(scene, camera);
    });
    const ro = new ResizeObserver(() => {
      camera.aspect = mount.clientWidth / mount.clientHeight; camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
    });
    ro.observe(mount);
    return () => {
      ro.disconnect(); renderer.setAnimationLoop(null);
      tex.dispose(); geo.dispose(); (sphere.material as THREE.Material).dispose(); renderer.dispose();
      while (mount.firstChild) mount.removeChild(mount.firstChild);
    };
  }, [url]);

  if (!isAdmin) return <p className="p-6 text-sm text-stone-500">このページは管理者だけが見られます。</p>;

  const show = (u: string, n: string, id: string | null) => {
    if (url) URL.revokeObjectURL(url);
    setUrl(u); setName(n); setCurrentId(id); setPlaying(false); setTime(0);
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    const id = 'vr360-' + Date.now();
    show(URL.createObjectURL(f), f.name, id);
    try {
      await putLocalVideo(id, f);
      const l = [{ id, name: f.name, at: new Date().toISOString() }, ...readList()];
      writeList(l); setSaved(l); setNote('この端末に残しました。次からは下の一覧から開けます。');
    } catch { setNote('この端末に残せませんでした（空き容量が足りない可能性）。今回は見られます。'); }
  };
  const open = async (s: Saved) => {
    const u = await getLocalVideoUrl(s.id).catch(() => null);
    if (!u) { setNote('この動画はもうこの端末にありません。'); const l = readList().filter((x) => x.id !== s.id); writeList(l); setSaved(l); return; }
    setNote(''); show(u, s.name, s.id);
  };
  const remove = async (s: Saved) => {
    if (!window.confirm(`「${s.name}」をこの端末から消しますか？（元のファイルは消えません）`)) return;
    await deleteLocalVideo(s.id).catch(() => {});
    const l = readList().filter((x) => x.id !== s.id); writeList(l); setSaved(l);
    if (currentId === s.id) { if (url) URL.revokeObjectURL(url); setUrl(null); setName(''); setCurrentId(null); }
  };
  const toggle = () => {
    const v = videoRef.current; if (!v) return;
    if (v.paused) v.play(); else v.pause();
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-4">
      <div>
        <h1 className="text-xl font-bold text-stone-900">360度で見る <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 align-middle">デモ・管理者だけ</span></h1>
        <p className="text-sm text-stone-500 mt-1">360度カメラで撮った動画を選ぶと、その場に立っているように見回せます。一度選んだ動画はこの端末に残るので、次からは一覧から開けます（サーバーには送りません）。</p>
      </div>

      <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stone-300 bg-white p-4 text-sm text-stone-600 cursor-pointer hover:border-stone-400">
        <Upload className="h-4 w-4" /> {name ? `見ている動画: ${name}（新しく選ぶ）` : '360度動画を選ぶ（mp4）'}
        <input type="file" accept="video/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {note && <p className="text-xs text-stone-600">{note}</p>}

      {saved.length > 0 && (
        <div className="rounded-xl border border-stone-200 bg-white divide-y divide-stone-100">
          <p className="px-3 py-2 text-xs font-semibold text-stone-500">この端末に残した360度動画</p>
          {saved.map((s) => (
            <div key={s.id} className={`flex items-center gap-2 px-3 py-2 ${currentId === s.id ? 'bg-stone-50' : ''}`}>
              <button onClick={() => void open(s)} className="flex-1 text-left text-sm text-stone-800 hover:underline truncate">{s.name}</button>
              <span className="text-[11px] text-stone-400 shrink-0">{new Date(s.at).toLocaleDateString('ja-JP')}</span>
              <button onClick={() => void remove(s)} className="p-1 text-stone-400 hover:text-red-600" aria-label="この端末から消す"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}

      {url && (
        <div className="space-y-2">
          <div ref={mountRef} className="relative w-full aspect-video rounded-xl overflow-hidden bg-black cursor-grab [&>button]:!bottom-3 [&>button]:!left-auto [&>button]:!right-3 [&>button]:!w-auto [&>button]:!px-3" />
          <video ref={videoRef} src={url} playsInline loop preload="auto" crossOrigin="anonymous" className="hidden"
            onLoadedMetadata={(e) => { const v = e.currentTarget; setDur(v.duration || 0); setRatioWarn(Math.abs(v.videoWidth / Math.max(1, v.videoHeight) - 2) > 0.1); }}
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
          <div className="flex items-center gap-3">
            <button onClick={toggle} className="grid h-9 w-9 place-items-center rounded-full bg-stone-900 text-white" aria-label={playing ? '止める' : '再生'}>
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
            <input type="range" min={0} max={dur || 0} step={0.1} value={time} className="flex-1 accent-stone-800" aria-label="再生位置"
              onChange={(e) => { const v = videoRef.current; if (v) v.currentTime = Number(e.target.value); }} />
            <span className="text-xs tabular-nums text-stone-500 w-20 text-right">{time.toFixed(0)} / {dur.toFixed(0)}秒</span>
          </div>
          {ratioWarn && <p className="text-xs text-amber-700">この動画は横:縦が2:1ではありません。360度カメラの「360度動画（正距円筒）」で書き出した動画を選んでください。</p>}
          <p className="text-[11px] text-stone-500">ドラッグ（スマホは指でなぞる）で見回せます。ゴーグル（Quest など）のブラウザでは右下の「ENTER VR」で中に入れます。</p>
        </div>
      )}
    </div>
  );
}
