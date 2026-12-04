"""Rebuild a clean 24 fps 1080p clip from an AI upscale that was padded to 30 fps with made-up frames.

The upscaler turned each 24 fps 720p original into 30 fps by inventing in-between frames that move only half a
step; those frames are what made the intro judder and wobble. This keeps only the upscaled frames that are real
(they match an original frame), places them at that original's moment, and fills any original moment with no
real upscaled frame by optical-flow interpolation between the real frames either side.

  python3 scripts/clean-upscale.py ORIGINAL_720P.mp4 UPSCALED_1080P.mp4 OUT.mp4
"""
import subprocess
import sys

import cv2
import numpy as np
from scipy.ndimage import minimum_filter1d, gaussian_filter1d

SMALL = (320, 180)


def read(path, size=None):
    cap = cv2.VideoCapture(path)
    out = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        out.append(cv2.resize(f, size, interpolation=cv2.INTER_AREA) if size else f)
    return out


def main(orig, up, out):
    A = [a.astype(np.float32) for a in read(orig, SMALL)]
    B = read(up)
    Bs = [cv2.resize(b, SMALL, interpolation=cv2.INTER_AREA).astype(np.float32) for b in B]
    ratio = len(A) / len(B)
    match, err = [], []
    for j, b in enumerate(Bs):
        k0 = int(round(j * ratio))
        ks = range(max(0, k0 - 2), min(len(A), k0 + 3))
        e = [(float(np.abs(b - A[k]).mean()), k) for k in ks]
        best = min(e)
        err.append(best[0]); match.append(best[1])
    err = np.array(err)
    base = gaussian_filter1d(minimum_filter1d(err, 9), 4)
    real = {}
    for j in range(len(B)):
        if err[j] <= base[j] * 1.12:
            k = match[j]
            if k not in real or err[j] < err[real[k]]:
                real[k] = j
    keys = sorted(real)
    print(f"{len(keys)} of {len(A)} original moments have a real upscaled frame")

    h, w = B[0].shape[:2]
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    gy, gx = np.mgrid[0:h, 0:w].astype(np.float32)
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", "24",
                            "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "12", "-pix_fmt", "yuv420p", out],
                           stdin=subprocess.PIPE)
    for k in range(len(A)):
        if k in real:
            enc.stdin.write(B[real[k]].tobytes())
            continue
        lo = max([q for q in keys if q < k], default=None)
        hi = min([q for q in keys if q > k], default=None)
        if lo is None or hi is None:
            enc.stdin.write(B[real[lo if hi is None else hi]].tobytes())
            continue
        a, b = B[real[lo]], B[real[hi]]
        t = np.float32((k - lo) / (hi - lo))
        ga = cv2.cvtColor(cv2.resize(a, (w // 2, h // 2)), cv2.COLOR_BGR2GRAY)
        gb = cv2.cvtColor(cv2.resize(b, (w // 2, h // 2)), cv2.COLOR_BGR2GRAY)
        fl = cv2.resize(dis.calc(ga, gb, None), (w, h)) * np.float32(2)
        wa = cv2.remap(a, gx - fl[..., 0] * t, gy - fl[..., 1] * t, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        wb = cv2.remap(b, gx + fl[..., 0] * (1 - t), gy + fl[..., 1] * (1 - t), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        enc.stdin.write(cv2.addWeighted(wa, float(1 - t), wb, float(t), 0).tobytes())
    enc.stdin.close(); enc.wait()


if __name__ == "__main__":
    main(*sys.argv[1:4])
