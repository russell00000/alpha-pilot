#!/usr/bin/env python3
"""
Builds the scroll-film frames for the homepage intro (src/components/intro/ScrollFilm.tsx).

  python3 scripts/build-intro-sequence.py clip-1.mp4 clip-2.mp4 clip-3.mp4:3.4

A ':seconds' suffix trims a clip. The pipeline:
  1. Joins the clips, dropping each clip's first frame (it repeats the previous clip's last frame).
  2. Evens out the grade: each frame's colour statistics (LAB mean/std) are pulled toward a heavily
     smoothed curve, so light shifts happen gradually instead of jumping at clip joins.
  3. Measures camera motion per frame (optical flow) and writes motion.json: the cumulative,
     smoothed motion curve. The player maps scroll to motion, not to frame number, so the camera
     travels at a constant perceived speed through eases, joins and fast moves.
  4. Writes WebP frames (20 fps) for desktop (1440 px) and phones (860 px), the final still and a short
     ping-pong loop of the closing frames for the homepage background.
"""
import json, os, subprocess, sys
import cv2
import numpy as np
from scipy.ndimage import gaussian_filter1d
from PIL import Image

OUT = "public/intro/seq"
DESKTOP_W, MOBILE_W = 1440, 860


TARGET_FPS = 20


def frames_of(specs):
    """Yields (clip index, frame) for the joined film, sampled to TARGET_FPS, skipping each later clip's first frame."""
    for k, spec in enumerate(specs):
        path, _, end = spec.partition(":")
        cap = cv2.VideoCapture(path)
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        limit = int(float(end) * fps) if end else None
        i = 0; acc = 0.0
        while True:
            ok, f = cap.read()
            if not ok or (limit is not None and i >= limit):
                break
            if not (k > 0 and i == 0):
                acc += TARGET_FPS / fps
                if acc >= 1:
                    acc -= 1
                    yield f
            i += 1


def main(specs):
    fps = TARGET_FPS
    # pass 1: statistics and motion on small frames
    small, mean, std = [], [], []
    for f in frames_of(specs):
        s = cv2.resize(f, (480, 270), interpolation=cv2.INTER_AREA)
        lab = cv2.cvtColor(s, cv2.COLOR_BGR2LAB).astype(np.float32).reshape(-1, 3)
        mean.append(lab.mean(0)); std.append(lab.std(0) + 1e-3)
        small.append(cv2.cvtColor(cv2.resize(s, (320, 180)), cv2.COLOR_BGR2GRAY))
    n = len(small); mean, std = np.array(mean), np.array(std)
    print(f"{n} frames at {fps} fps")
    sigma = fps * 0.9
    mean_s = gaussian_filter1d(mean, sigma, axis=0, mode="nearest")
    std_s = gaussian_filter1d(std, sigma, axis=0, mode="nearest")
    motion = [0.0]
    for a, b in zip(small, small[1:]):
        flow = cv2.calcOpticalFlowFarneback(a, b, None, 0.5, 3, 15, 3, 5, 1.2, 0)
        motion.append(float(np.linalg.norm(flow, axis=2).mean()))
    m = gaussian_filter1d(np.array(motion), fps * 0.25, mode="nearest")
    m = np.maximum(m, 0.25 * np.median(m))          # near-still moments still advance a little
    cum = np.cumsum(m); cum = (cum - cum[0]) / (cum[-1] - cum[0])

    # pass 2: grade each frame toward the smoothed curve and write it out
    for d in ("d", "m"):
        os.makedirs(f"{OUT}/{d}", exist_ok=True)
        for f in os.listdir(f"{OUT}/{d}"):
            os.remove(f"{OUT}/{d}/{f}")
    strength = 0.85
    tail = []
    for i, f in enumerate(frames_of(specs)):
        f = cv2.resize(f, (DESKTOP_W, round(DESKTOP_W * f.shape[0] / f.shape[1])), interpolation=cv2.INTER_AREA)
        lab = cv2.cvtColor(f, cv2.COLOR_BGR2LAB).astype(np.float32)
        t = (lab - mean[i]) / std[i] * std_s[i] + mean_s[i]
        g = cv2.cvtColor(np.clip(lab * (1 - strength) + t * strength, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
        img = Image.fromarray(cv2.cvtColor(g, cv2.COLOR_BGR2RGB))
        img.save(f"{OUT}/d/f{i+1:04d}.webp", quality=58, method=5)
        img.resize((MOBILE_W, round(MOBILE_W * img.height / img.width)), Image.LANCZOS).save(f"{OUT}/m/f{i+1:04d}.webp", quality=52, method=5)
        if i >= n - int(fps * 1.5):
            tail.append(g)
    with open(f"{OUT}/motion.json", "w") as fh:
        json.dump([round(float(c), 5) for c in cum], fh)
    Image.fromarray(cv2.cvtColor(tail[-1], cv2.COLOR_BGR2RGB)).save("public/intro/skyline-hd.webp", quality=88)
    loop = tail[::-1] + tail                         # starts on the film's last frame, drifts back and returns
    h, w = loop[0].shape[:2]
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", str(fps / 3),
                          "-i", "-", "-vf", "minterpolate=fps=30:mi_mode=blend", "-c:v", "libx264", "-preset", "veryfast",
                          "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "public/intro/skyline-loop.mp4"], stdin=subprocess.PIPE)
    for f in loop:
        p.stdin.write(f.tobytes())
    p.stdin.close(); p.wait()
    size = lambda d: sum(os.path.getsize(f"{OUT}/{d}/{f}") for f in os.listdir(f"{OUT}/{d}")) / 1e6
    print(f"frames: {n}  desktop: {size('d'):.1f} MB  phones: {size('m'):.1f} MB")


if __name__ == "__main__":
    main(sys.argv[1:])
