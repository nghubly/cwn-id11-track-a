import sys
from pathlib import Path

AI = Path(__file__).resolve().parents[1]
for sub in ("", "eval", "serve", "train", "loadgen"):
    p = str(AI / sub) if sub else str(AI)
    if p not in sys.path:
        sys.path.insert(0, p)
