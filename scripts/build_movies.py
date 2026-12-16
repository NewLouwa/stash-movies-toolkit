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
manifest = git("show", ref + ":plugins/Movies/Movies.yml").decode()
version = re.search(r"^version: (\S+)", manifest, re.M)[1]
date = git("show", "-s", "--format=%ci", ref).decode()[:19]
package = out / ("Movies-" + ref[:12] + ".zip")
with zipfile.ZipFile(package, "w", zipfile.ZIP_DEFLATED) as z:
    for name in ["Movies.yml", "Movies.py", "Movies.js", "README.md"]:
        z.writestr(zipfile.ZipInfo("Movies/" + name), git("show", ref + ":plugins/Movies/" + name),
                   compress_type=zipfile.ZIP_DEFLATED)
    z.writestr(zipfile.ZipInfo("Movies/LICENSE"), git("show", ref + ":LICENSE"))
sha = hashlib.sha256(package.read_bytes()).hexdigest()
index = [{"id": "Movies", "name": "Movies Toolkit", "version": version,
          "path": package.name, "date": date, "sha256": sha,
          "metadata": {"description": "Movies Toolkit build " + ref[:12]}}]
(out / "index.yml").write_text(json.dumps(index, indent=2), encoding="utf-8")
print(package.name, sha)
