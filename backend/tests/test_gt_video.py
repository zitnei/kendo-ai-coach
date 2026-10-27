"""Tiny synthetic-video smoke test for the streaming storage path."""
import asyncio
import os
import tempfile
from pathlib import Path

import cv2
import numpy as np
from starlette.datastructures import Headers, UploadFile


def main():
    with tempfile.TemporaryDirectory(prefix="kendo-video-test-") as tmp:
        os.environ["KENDO_DATA_DIR"] = str(Path(tmp) / "data")
        os.environ["KENDO_EVAL_DIR"] = str(Path(tmp) / "eval")
        os.environ["KENDO_EVAL_MIN_FREE_GB"] = "0"
        os.environ["KENDO_EVAL_QUOTA_GB"] = "1"
        source = Path(tmp) / "tiny.avi"
        writer = cv2.VideoWriter(str(source), cv2.VideoWriter_fourcc(*"MJPG"), 5, (32, 24))
        for value in (0, 80, 160):
            writer.write(np.full((24, 32, 3), value, dtype=np.uint8))
        writer.release()
        import sys
        sys.path.insert(0, str(Path(__file__).parents[1]))
        import ground_truth
        with source.open("rb") as stream:
            upload = UploadFile(stream, filename="tiny.avi", headers=Headers({"content-type": "video/x-msvideo"}))
            result = asyncio.run(ground_truth.upload_video(upload, "true", "テスト会場", "2026-10-27", {"id": "admin"}))
        assert result["bytes"] > 0 and len(result["sha256"]) == 64
        rows = ground_truth._video_rows()
        assert len(rows) == 1 and "stored_name" not in rows[0]
        stored = list((Path(tmp) / "eval" / result["sha256"]).iterdir())
        assert len(stored) == 1 and stored[0].name != "tiny.avi"
    print("GT synthetic video storage: OK")


if __name__ == "__main__":
    main()
