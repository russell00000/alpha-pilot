#!/usr/bin/env python3
"""Current intro (one continuous take, no joins):
  FILM_NATIVE=1 FILM_GRADE=0 FILM_CRF=24 python3 scripts/build-intro-film.py media-src/intro/oneshot/oneshot-h3.mp4
Older three-clip build steps: first `python3 scripts/clean-upscale.py <720p> <1080p> media-src/intro/clip-N-clean.mp4` for each clip
(the 1080p upscales contain made-up half-step frames), then run this on the three clean clips.

Renders the homepage intro film as one smooth video (src/components/intro/FilmIntro.tsx).

  python3 scripts/build-intro-film.py clip-1.mp4 clip-2.mp4 clip-3.mp4:3.4

A ':seconds' suffix trims a clip. Steps:
  1. Join the clips (dropping each later clip's first frame, a duplicate of the previous clip's last).
  2. Even the grade: pull each frame's LAB statistics toward a heavily smoothed curve so light changes
     gradually through the joins.
  3. Measure camera motion per frame (optical flow) and retime the film so the camera moves at a steady
     cruise: slower on the approach to the door, a gentle ease-in at the start and ease-out at the end.
  4. Synthesise in-between frames from optical flow (no duplicated or skipped frames) and encode
     60 fps for desktop and 30 fps for phones, plus the welcome loop, final still and homepage loop.
"""
import os, subprocess, sys, tempfile
import cv2
import numpy as np
from scipy.ndimage import gaussian_filter1d

W, H = 1600, 900          # desktop master
MW, MH = 960, 540         # phones
OUT_FPS = 60
DURATION = 15.0           # seconds of film after "Step inside"
DOOR_END_S = 4.6          # source seconds (clip 1) by which the camera is through the door
DOOR_SLOW = 1.15          # the approach to the door takes this much longer per unit of motion
EASE = 0.09               # share of the film spent easing in, and again easing out
STRENGTH = float(os.environ.get("FILM_GRADE", "0.85"))  # grade smoothing strength (0 for the single take)
NATIVE = os.environ.get("FILM_NATIVE") == "1"  # play the source at its own timing (the single continuous take)
STAB_MOVE_S = 0.4         # camera path smoothing (translation/zoom), seconds: removes steps and jolts
STAB_ROLL_S = 4.0         # roll smoothing, seconds: removes the side-to-side tilting
STABILISE = False         # warping onto a smoothed path made parallax-heavy shots wobble; keep off
MAX_CROP = 1.12           # most we zoom in to hide the stabilised edges
# pace per stretch of source (start..end seconds of the joined source, multiplier < 1 = quicker)
PACE = [(3.3, 6.0, 0.5),    # light flare in the doorway (flow under-reads the glow, so this stays modest)
        (6.0, 7.4, 0.62),   # street
        (7.4, 12.0, 0.6),   # climb
        (12.0, 99, 1.35)]   # over the skyline: stay as gentle as the hand-over, then settle
PACE_BLEND_S = 1.0          # neighbouring stretches blend over about this long, so speed never steps
JOIN_EASE = [0.9, 1.4]            # at each clip join the camera eases to 1/(1+JOIN_EASE) of cruise speed ...
JOIN_EASE_S = 0.65          # ... over about this long either side, turning during the dissolve


# Joins where the shots are framed differently: an A->B similarity [[s,0,tx],[0,s,ty]] at 1600x900, from landmarks
# (One World Trade Center spire tip and roof: climb end (1060,55)/(1060,140) -> dusk (1053,35)/(1052,95)).
JOIN_ALIGN = {1: (0.705, 305.7, -3.8)}
RELAX = 50  # frames after a dissolve over which the incoming shot eases from the matched framing to its own
XF = [20, 30]  # cross-dissolve frames at each join (street->climb, rooftops->dusk)


def skyline_align(a, b):
    """Similarity (scale, angle, shift about the centre) that lines frame a up with frame b on the upper half of
    the picture (the skyline), or None if the two do not match well enough."""
    sift = cv2.SIFT_create(3000)
    mask = np.zeros(a.shape[:2], np.uint8); mask[: int(a.shape[0] * 0.58)] = 255
    ka, da = sift.detectAndCompute(cv2.cvtColor(a, cv2.COLOR_BGR2GRAY), mask)
    kb, db = sift.detectAndCompute(cv2.cvtColor(b, cv2.COLOR_BGR2GRAY), mask)
    if da is None or db is None:
        return None
    good = [x for x, y in cv2.BFMatcher().knnMatch(da, db, k=2) if x.distance < 0.75 * y.distance]
    if len(good) < 40:
        return None
    pa = np.float32([ka[g.queryIdx].pt for g in good]); pb = np.float32([kb[g.trainIdx].pt for g in good])
    M, inl = cv2.estimateAffinePartial2D(pa, pb, ransacReprojThreshold=4, maxIters=5000)
    if M is None or inl.sum() < 30:
        return None
    c = np.array([a.shape[1] / 2, a.shape[0] / 2])
    sc = np.hypot(M[0, 0], M[1, 0]); th = np.arctan2(M[1, 0], M[0, 0]); sh = M[:, :2] @ c + M[:, 2] - c
    print(f"join aligned on skyline: scale {sc:.3f}, angle {np.degrees(th):.2f} deg, shift {sh.round(1)}")
    return sc, th, sh, c


def partial(al, w):
    """Matrix for fraction w (0..1, may be negative) of an alignment, about the centre."""
    sc, th, sh, c = al
    k = sc ** w; a = th * w
    R = np.array([[k * np.cos(a), -k * np.sin(a)], [k * np.sin(a), k * np.cos(a)]])
    return np.hstack([R, (c - R @ c + sh * w)[:, None]]).astype(np.float32)


def frames_of(specs):
    """Joined, resized source frames as (frame, fps, in_dissolve). Each clip hands over to the next with an
    cross-dissolve, so a join is never a cut that the tracker or the in-betweens would misread."""
    pending = []
    for k, spec in enumerate(specs):
        path, _, end = spec.partition(":")
        cap = cv2.VideoCapture(path)
        fps = cap.get(cv2.CAP_PROP_FPS) or 30
        limit = int(float(end) * fps) if end else None
        i, held = 0, []
        while True:
            ok, f = cap.read()
            if not ok or (limit is not None and i >= limit):
                break
            f = cv2.resize(f, (W, H), interpolation=cv2.INTER_AREA)
            if k > 0 and i == 0:
                if k - 1 in JOIN_ALIGN:
                    sc_, tx_, ty_ = JOIN_ALIGN[k - 1]; c_ = np.array([W / 2, H / 2])
                    al = (sc_, 0.0, sc_ * c_ + np.array([tx_, ty_]) - c_, c_)
                else:
                    al = skyline_align(pending[-1], f) if pending else None
            if k > 0 and al is not None and i < len(pending) + RELAX:
                # keep both shots registered: the incoming shot starts at the outgoing framing and eases to its own
                u = (i + 1) / (len(pending) + RELAX + 1); u = u * u * (3 - 2 * u)
                f = cv2.warpAffine(f, partial(al, u - 1), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
            if k > 0 and i < len(pending):
                w = (i + 1) / (len(pending) + 1); w = w * w * (3 - 2 * w)
                a_ = pending[i]
                if al is not None:
                    a_ = cv2.warpAffine(a_, partial(al, u), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
                f = cv2.addWeighted(a_, 1 - w, f, w, 0); flag = True
            else:
                flag = False
            held.append((f, fps, flag))
            if len(held) > (XF[k] if k < len(XF) else 0):
                yield held.pop(0)
            i += 1
        last = k == len(specs) - 1
        if last:
            yield from held
        else:
            pending = [h[0] for h in held]


def ffmpeg_writer(path, w, h, fps, crf, extra=()):
    return subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", str(fps),
                             "-i", "-", *extra, "-c:v", "libx264", "-preset", "slow", "-crf", str(crf), "-pix_fmt", "yuv420p",
                             "-movflags", "+faststart", path], stdin=subprocess.PIPE)


def main(specs):
    tmp = tempfile.mkdtemp()
    # 1+2. read once into a disk-backed array, collecting grade statistics
    n = sum(1 for _ in frames_of(specs)); src_fps = next(frames_of(specs))[1]
    store = np.lib.format.open_memmap(os.path.join(tmp, "f.npy"), mode="w+", dtype=np.uint8, shape=(n, H, W, 3))
    mean, std = [], []
    blend = np.zeros(n, bool)
    for i, (f, _, fl) in enumerate(frames_of(specs)):
        store[i] = f; blend[i] = fl
        lab = cv2.cvtColor(cv2.resize(f, (480, 270)), cv2.COLOR_BGR2LAB).astype(np.float32).reshape(-1, 3)
        mean.append(lab.mean(0)); std.append(lab.std(0) + 1e-3)
    mean, std = np.array(mean), np.array(std)
    mean_s = gaussian_filter1d(mean, src_fps * 0.9, axis=0, mode="nearest")
    std_s = gaussian_filter1d(std, src_fps * 0.9, axis=0, mode="nearest")
    for i in range(n):
        lab = cv2.cvtColor(store[i], cv2.COLOR_BGR2LAB).astype(np.float32)
        t = (lab - mean[i]) / std[i] * std_s[i] + mean_s[i]
        store[i] = cv2.cvtColor(np.clip(lab * (1 - STRENGTH) + t * STRENGTH, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
    print(f"{n} source frames at {src_fps:.0f} fps, graded")

    # 3. camera tracking + stabilisation: estimate the camera move between frames (about the centre), smooth the
    # path, and warp each frame onto the smooth path. Removes roll wobble, judder steps and the jolt at clip joins.
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    sw, sh = W // 2, H // 2
    gyp, gxp = np.mgrid[6:sh:12, 6:sw:12]
    pts = np.stack([gxp.ravel(), gyp.ravel()], 1).astype(np.float32)
    cpt = pts - np.float32([sw / 2, sh / 2])
    steps = [np.zeros(4)]  # tx, ty (full-res px), log scale, rotation (rad)
    prev = cv2.cvtColor(cv2.resize(store[0], (sw, sh)), cv2.COLOR_BGR2GRAY)
    for i in range(1, n):
        cur = cv2.cvtColor(cv2.resize(store[i], (sw, sh)), cv2.COLOR_BGR2GRAY)
        d = dis.calc(prev, cur, None)[pts[:, 1].astype(int), pts[:, 0].astype(int)]
        M, _ = cv2.estimateAffinePartial2D(cpt, cpt + d, ransacReprojThreshold=1.0, maxIters=4000)
        if M is None: M = np.float32([[1, 0, 0], [0, 1, 0]])
        steps.append([M[0, 2] * 2, M[1, 2] * 2, np.log(np.hypot(M[0, 0], M[1, 0])), np.arctan2(M[1, 0], M[0, 0])])
        prev = cur
    steps = np.array(steps)
    # inside a dissolve the two shots disagree, so the estimate is noise: bridge it linearly instead
    idx = np.arange(n); bad = blend | np.roll(blend, -1)
    for c in range(4):
        steps[bad, c] = np.interp(idx[bad], idx[~bad], steps[~bad, c])
    path = np.cumsum(steps, axis=0)
    smooth = np.column_stack([gaussian_filter1d(path[:, c], src_fps * (STAB_ROLL_S if c == 3 else STAB_MOVE_S), mode="nearest") for c in range(4)])
    corr = smooth - path
    def corr_mat(c, z):
        a, ls = c[3], c[2]; k = np.exp(ls) * z
        R = np.array([[k * np.cos(a), -k * np.sin(a)], [k * np.sin(a), k * np.cos(a)]])
        ctr = np.array([W / 2, H / 2])
        return np.hstack([R, (ctr - R @ ctr + c[:2] * z)[:, None]]).astype(np.float32)
    corners = np.float32([[0, 0], [W, 0], [0, H], [W, H]])
    def fits(z):
        for c in corr:
            inv = cv2.invertAffineTransform(corr_mat(c, z))
            q = corners @ inv[:, :2].T + inv[:, 2]
            if q.min() < 0 or (q[:, 0] > W).any() or (q[:, 1] > H).any(): return False
        return True
    zoom = 1.0
    while STABILISE and zoom < MAX_CROP and not fits(zoom): zoom += 0.005
    if not STABILISE: corr[:] = 0; zoom = 1.0
    for i in range(n if STABILISE else 0):
        store[i] = cv2.warpAffine(np.asarray(store[i]), corr_mat(corr[i], zoom), (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
    print(f"stabilised, crop zoom {zoom:.3f}, max roll fixed {np.degrees(np.abs(corr[:, 3]).max()):.2f} deg")

    # 4. flow for in-between frames, and the retiming curve from the SMOOTHED camera path
    flows = np.lib.format.open_memmap(os.path.join(tmp, "flow.npy"), mode="w+", dtype=np.float16, shape=(n - 1, H // 2, W // 2, 2))
    raw = np.zeros(n)
    prev = cv2.cvtColor(cv2.resize(store[0], (sw, sh)), cv2.COLOR_BGR2GRAY)
    for i in range(1, n):
        cur = cv2.cvtColor(cv2.resize(store[i], (sw, sh)), cv2.COLOR_BGR2GRAY)
        fl = dis.calc(prev, cur, None); flows[i - 1] = fl.astype(np.float16)
        raw[i] = float(np.linalg.norm(fl, axis=2).mean())
        prev = cur
    # retime on the RAW per-frame motion of the steadied frames: the generated clips step unevenly (full step,
    # half step), so moving the same distance every output frame removes that judder
    raw[0] = raw[1]
    m = np.maximum(raw, 0.3 * gaussian_filter1d(raw, src_fps * 0.5, mode="nearest"))
    t_src = np.arange(n) / src_fps
    pace = np.ones(n)
    for a, b, f in PACE: pace[(t_src >= a) & (t_src < b)] = f
    pace = gaussian_filter1d(pace, src_fps * PACE_BLEND_S, mode="nearest")
    runs = np.flatnonzero(np.diff(np.r_[0, blend.astype(int), 0]))
    for jn, (a0, b0) in enumerate(zip(runs[::2], runs[1::2])):
        tj = (a0 + b0 - 1) / 2 / src_fps
        pace *= 1 + JOIN_EASE[jn] * np.exp(-0.5 * ((t_src - tj) / JOIN_EASE_S) ** 2)
    slow = np.where(np.arange(n) < DOOR_END_S * src_fps, DOOR_SLOW, 1.0)
    slow = gaussian_filter1d(slow, src_fps * 0.6, mode="nearest")        # no sudden change of pace
    cost = np.cumsum(m * slow * pace); cost = (cost - cost[0]) / (cost[-1] - cost[0])   # 0..1 "time budget" per source frame

    def ramp(u):  # ease in / cruise / ease out, continuous speed
        e = EASE
        if u < e:      return (u * u / (2 * e)) / (1 - e)
        if u > 1 - e:  v = 1 - u; return 1 - (v * v / (2 * e)) / (1 - e)
        return (u - e / 2) / (1 - e)

    if NATIVE:  # one continuous take with its own eased camera move: keep its timing, only add in-between frames
        n_out = int((n - 1) / src_fps * OUT_FPS)
        src_pos = [min(k * src_fps / OUT_FPS, n - 1.001) for k in range(n_out)]
    else:
        n_out = int(DURATION * OUT_FPS)
        src_pos = []
        for k in range(n_out):
            c = ramp(k / (n_out - 1))
            j = int(np.clip(np.searchsorted(cost, c) - 1, 0, n - 2))
            span = cost[j + 1] - cost[j]
            src_pos.append(j + (c - cost[j]) / span if span > 0 else j)

    # 5. synthesise frames with flow-based interpolation and encode
    gy, gx = np.mgrid[0:H, 0:W].astype(np.float32)
    def between(j, t):
        if t < 0.01: return np.asarray(store[j])
        if t > 0.99: return np.asarray(store[j + 1])
        t = np.float32(t)
        fl = cv2.resize(flows[j].astype(np.float32), (W, H)) * np.float32(2.0)          # flow j→j+1 at full size
        a = cv2.remap(np.asarray(store[j]), gx - fl[..., 0] * t, gy - fl[..., 1] * t, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        b = cv2.remap(np.asarray(store[j + 1]), gx + fl[..., 0] * (1 - t), gy + fl[..., 1] * (1 - t), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        return cv2.addWeighted(a, float(1 - t), b, float(t), 0)

    os.makedirs("public/intro", exist_ok=True)
    desk = ffmpeg_writer("public/intro/film-1600.mp4", W, H, OUT_FPS, int(os.environ.get("FILM_CRF", "24")))
    mob = ffmpeg_writer("public/intro/film-960.mp4", MW, MH, OUT_FPS, 26)
    last = None
    for k, s in enumerate(src_pos):
        # light motion blur: average this instant with one a third of a frame later (shutter ~120 degrees)
        s2 = src_pos[min(k + 1, n_out - 1)]; s2 = s + (s2 - s) / 3
        j = min(int(s), n - 2); j2 = min(int(s2), n - 2)
        fr = cv2.addWeighted(between(j, s - j), 0.5, between(j2, s2 - j2), 0.5, 0)
        desk.stdin.write(fr.tobytes())
        if True:
            mob.stdin.write(cv2.resize(fr, (MW, MH), interpolation=cv2.INTER_AREA).tobytes())
        last = fr
    desk.stdin.close(); mob.stdin.close(); desk.wait(); mob.wait()

    # welcome loop: the first second, slowed and played forward then back
    idle = [store[i] for i in range(int(src_fps * 1.0))]
    w = ffmpeg_writer("public/intro/door-idle.mp4", W, H, src_fps * 0.4, 23, ("-r", "30"))
    for f in idle + idle[::-1]:
        w.stdin.write(f.tobytes())
    w.stdin.close(); w.wait()
    cv2.imwrite("public/intro/door-poster.webp", store[0], [cv2.IMWRITE_WEBP_QUALITY, 84])
    cv2.imwrite("public/intro/skyline-hd.webp", last, [cv2.IMWRITE_WEBP_QUALITY, 88])
    # homepage loop: starts on the film's last frame, drifts back slowly and returns
    tail = [store[i] for i in range(n - int(src_fps * 1.2), n)]
    w = ffmpeg_writer("public/intro/skyline-loop.mp4", W, H, src_fps / 3, 22, ("-vf", "minterpolate=fps=30:mi_mode=blend"))
    for f in tail[::-1] + tail:
        w.stdin.write(f.tobytes())
    w.stdin.close(); w.wait()
    for f in ("film-1600.mp4", "film-960.mp4", "door-idle.mp4", "skyline-loop.mp4"):
        print(f, round(os.path.getsize(f"public/intro/{f}") / 1e6, 1), "MB")


if __name__ == "__main__":
    main(sys.argv[1:])
