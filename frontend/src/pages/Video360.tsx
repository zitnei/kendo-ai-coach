import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { Play, Pause, Upload } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';

// 360度動画を見る（デモ・管理者だけ）。360度カメラ（Insta360 など）で撮った動画（正距円筒＝横:縦が2:1）を、
// 自分のまわり全体に貼って、その場にいるように見回す。VRゴーグルでは顔を向けた方が見える。
// 動画はこの端末の中だけで読み、サーバーには送らない。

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

  const pick = (f: File | undefined) => {
    if (!f) return;
    if (url) URL.revokeObjectURL(url);
    setUrl(URL.createObjectURL(f)); setName(f.name); setPlaying(false); setTime(0);
  };
  const toggle = () => {
    const v = videoRef.current; if (!v) return;
    if (v.paused) v.play(); else v.pause();
  };

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-4">
      <div>
        <h1 className="text-xl font-bold text-stone-900">360度で見る <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 align-middle">デモ・管理者だけ</span></h1>
        <p className="text-sm text-stone-500 mt-1">360度カメラで撮った動画を選ぶと、その場に立っているように見回せます。動画はこの端末の中だけで使い、送りません。</p>
      </div>

      <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-stone-300 bg-white p-4 text-sm text-stone-600 cursor-pointer hover:border-stone-400">
        <Upload className="h-4 w-4" /> {name ? `選んだ動画: ${name}（選び直す）` : '360度動画を選ぶ（mp4）'}
        <input type="file" accept="video/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </label>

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
