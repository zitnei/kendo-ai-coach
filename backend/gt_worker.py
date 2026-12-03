"""Persistent single-thread evaluation worker for Phase A."""
import gzip
import json
import os
import threading
import time
import uuid
from pathlib import Path

import accounts
import gt_eval

_stop = threading.Event()
_thread = None


def available_memory_mb():
    try:
        with open("/proc/meminfo", encoding="ascii") as f:
            values = {p[0]: int(p[1].split()[0]) for line in f if (p := line.split(":", 1))}
        return values.get("MemAvailable", 10**9) / 1024
    except Exception:
        return 10**9


def enqueue(sha256):
    with accounts.db() as c:
        exists = c.execute("SELECT 1 FROM gt_jobs WHERE sha256=? AND status IN ('queued','running')", (sha256,)).fetchone()
        if not exists:
            c.execute("INSERT INTO gt_jobs(id,kind,sha256,status,progress,created) VALUES(?,?,?,?,?,?)",
                      (uuid.uuid4().hex, "evaluate", sha256, "queued", 0, accounts.now_iso()))


def enqueue_tune():
    with accounts.db() as c:
        exists = c.execute("SELECT id FROM gt_jobs WHERE kind='tune' AND status IN ('queued','running')").fetchone()
        if exists:
            return exists["id"]
        job_id = uuid.uuid4().hex
        c.execute("INSERT INTO gt_jobs(id,kind,sha256,status,progress,created) VALUES(?,?,?,?,?,?)",
                  (job_id, "tune", "__all__", "queued", 0, accounts.now_iso()))
        return job_id


def _labels(sha):
    out = {}
    with accounts.db() as c:
        for row in c.execute("""SELECT kind,data FROM gt_labels WHERE sha256=? AND complete=1
            AND id IN (SELECT id FROM gt_labels g2 WHERE g2.sha256=gt_labels.sha256
              AND g2.kind=gt_labels.kind AND g2.created_by=gt_labels.created_by AND g2.complete=1
              ORDER BY created_date DESC LIMIT 1) ORDER BY created_date""", (sha,)):
            if row["kind"] in ("positions", "strikes", "people"):
                out[row["kind"]] = json.loads(row["data"])
    return out


def _save_skeleton(folder, mode, result):
    """答え合わせ画面で見せるため、アプリの骨格（①②）を動画の横に保存する。失敗しても評価は続ける。"""
    try:
        keep = ("poses", "status", "source_time_sec")
        frames = [{k: f[k] for k in keep if k in f} for f in result.get("frames", [])]
        data = json.dumps({"frames": frames, "pose_fps": result.get("pose_fps", 10)}, ensure_ascii=False, separators=(",", ":"))
        tmp = folder / f"skeleton_{mode}.json.gz.tmp"
        with gzip.open(tmp, "wt", encoding="utf-8") as fh:
            fh.write(data)
        os.replace(tmp, folder / f"skeleton_{mode}.json.gz")
    except Exception as e:
        print(f"[gt_worker] skeleton save failed: {e}", flush=True)


def _process(row):
    import main
    with accounts.db() as c:
        video = c.execute("SELECT stored_name FROM gt_videos WHERE sha256=?", (row["sha256"],)).fetchone()
    if not video:
        raise RuntimeError("動画がありません")
    labels = _labels(row["sha256"])
    if not labels:
        raise RuntimeError("対応する正解データがありません")
    path = str(Path(os.environ.get("KENDO_EVAL_DIR", "/root/kendo-eval")) / row["sha256"] / video["stored_name"])
    for mode in ("auto", "tap"):
        if mode == "tap" and not labels.get("positions"):
            continue
        def progress(done, total):
            pct = int(((0 if mode == "auto" else 50) + (done / max(total, 1) * 50)))
            with accounts.db() as c:
                c.execute("UPDATE gt_jobs SET progress=? WHERE id=?", (min(pct, 99), row["id"]))
        result, metrics, _ = gt_eval.run_evaluation(path, labels, mode, progress)
        _save_skeleton(Path(path).parent, mode, result)
        git_hash = os.environ.get("KENDO_GIT_HASH", "")
        git_file = Path(__file__).with_name("GIT_HASH")
        if not git_hash and git_file.exists():
            git_hash = git_file.read_text().strip()
        with accounts.db() as c:
            c.execute("INSERT INTO gt_runs(id,config_version,git_hash,model_tier,schema_version,sha256,mode,metrics_json,created) VALUES(?,?,?,?,?,?,?,?,?)",
                      (uuid.uuid4().hex, "current", git_hash or None, main.DEFAULT_TIER, gt_eval.SCHEMA_VERSION,
                       row["sha256"], mode, json.dumps(metrics, ensure_ascii=False), accounts.now_iso()))


def _process_tune(row):
    import gt_tune
    def progress(value):
        with accounts.db() as c:
            c.execute("UPDATE gt_jobs SET progress=? WHERE id=?", (value, row["id"]))
    gt_tune.run(row["id"], progress)


def _loop():
    import main
    last_cleanup = 0
    while not _stop.wait(2):
        if time.time() - last_cleanup > 86400:
            import ground_truth
            ground_truth.cleanup_expired()
            last_cleanup = time.time()
        if main.user_analysis_running() or available_memory_mb() < float(os.environ.get("KENDO_EVAL_MIN_MEMORY_MB", "600")):
            continue
        with accounts.db() as c:
            # 利用者解析の次に通常評価、最後に重い tune を処理する。
            row = c.execute("SELECT * FROM gt_jobs WHERE status='queued' ORDER BY CASE kind WHEN 'evaluate' THEN 0 ELSE 1 END, created LIMIT 1").fetchone()
            if row:
                c.execute("UPDATE gt_jobs SET status='running',started=?,error=NULL WHERE id=?", (accounts.now_iso(), row["id"]))
        if not row:
            continue
        try:
            _process_tune(row) if row["kind"] == "tune" else _process(row)
            with accounts.db() as c:
                c.execute("UPDATE gt_jobs SET status='done',progress=100,finished=? WHERE id=?", (accounts.now_iso(), row["id"]))
        except Exception as exc:
            with accounts.db() as c:
                # 管理画面へ実パスや subprocess のコマンドを漏らさない。
                c.execute("UPDATE gt_jobs SET status='error',error=?,finished=? WHERE id=?",
                          (f"{type(exc).__name__}: 評価処理に失敗しました", accounts.now_iso(), row["id"]))


def start():
    global _thread
    with accounts.db() as c:
        c.execute("UPDATE gt_jobs SET status='queued',started=NULL WHERE status='running'")
    if not _thread or not _thread.is_alive():
        _stop.clear()
        _thread = threading.Thread(target=_loop, name="gt-eval-worker", daemon=True)
        _thread.start()


def stop():
    _stop.set()
