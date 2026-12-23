"""Download the Pakistan Code snapshot (federal laws and the Constitution) used to build the chunks."""
import urllib.request
from pathlib import Path

URL = "https://huggingface.co/datasets/endomorphosis/ipfs_pakistan_laws/resolve/main/data/laws.parquet"
out = Path(__file__).resolve().parents[1] / "data/raw/laws.parquet"
out.parent.mkdir(parents=True, exist_ok=True)
urllib.request.urlretrieve(URL, out)
print(f"saved {out} ({out.stat().st_size / 1e6:.1f} MB)")
