# /// script
# dependencies = ["numpy"]
# ///
"""Median fundamental frequency of each audio file (autocorrelation), to sanity-check voice casting."""
import subprocess, sys, numpy as np
SR = 16000
for f in sys.argv[1:]:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.int16).astype(float) / 32768
    f0 = []
    for i in range(0, len(x) - 640, 320):
        w = x[i:i + 640] - x[i:i + 640].mean()
        if np.sqrt((w * w).mean()) < 0.02: continue
        ac = np.correlate(w, w, "full")[len(w) - 1:]
        lo, hi = SR // 450, SR // 70
        k = lo + int(np.argmax(ac[lo:hi]))
        if ac[k] > 0.35 * ac[0]: f0.append(SR / k)
    print(f.rsplit("/", 1)[-1].removesuffix(".mp3"), int(np.median(f0)) if f0 else 0)
