"""Build a Movies-only file repository from committed Git blobs."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
def git(*args):
    return subprocess.check_output(["git", *args], cwd=root)


ref = git("rev-parse", "HEAD").decode().strip()
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
manifest = git("show", ref + ":plugins/Movies/MoviesToolkit.yml").decode()
version = re.search(r"^version: (\S+)", manifest, re.M)[1]
date = git("show", "-s", "--format=%ci", ref).decode()[:19]
source = git("rev-parse", ref + ":plugins/Movies").decode().strip()
package = out / ("MoviesToolkit-" + source[:12] + ".zip")
with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as z:
    for name in ["MoviesToolkit.yml", "Movies.py", "Movies.js", "README.md", "fr/README.md"]:
        z.writestr(zipfile.ZipInfo("MoviesToolkit/" + name), git("show", ref + ":plugins/Movies/" + name),
                   compress_type=zipfile.ZIP_DEFLATED)
    z.writestr(zipfile.ZipInfo("MoviesToolkit/LICENSE"), git("show", ref + ":LICENSE"))
sha = hashlib.sha256(package.read_bytes()).hexdigest()
index = [{"id": "MoviesToolkit", "name": "Movies Toolkit", "version": version,
          "path": package.name, "date": date, "sha256": sha,
          "metadata": {"description": "Play movies in scene order, compare editions and repair groups. Optional Ember playlist. English and French."}}]
(out / "index.yml").write_text(json.dumps(index, indent=2), encoding="utf-8")
print(package.name, sha)
