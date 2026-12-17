"""Validate a release directly against committed source blobs."""
from pathlib import Path
import hashlib
import json
import re
import subprocess
import sys
import zipfile

root = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=root)


entry, = json.loads(git("show", "HEAD:index.yml"))
version = entry["version"]
assert re.fullmatch(r"\d+\.\d+\.\d+", version)
assert entry["id"] == "MoviesToolkit"
if len(sys.argv) == 2:
    assert sys.argv[1] == "v" + version
package = entry["path"]
assert re.fullmatch(r"MoviesToolkit-[0-9a-f]{12}\.zip", package)
assert hashlib.sha256((root / package).read_bytes()).hexdigest() == entry["sha256"]
expected = {"MoviesToolkit/" + x for x in ("Movies.py", "Movies.js", "MoviesToolkit.yml", "README.md", "fr/README.md", "LICENSE")}
with zipfile.ZipFile(root / package) as z:
    assert len(z.namelist()) == len(expected) and set(z.namelist()) == expected
    for name in expected:
        data = z.read(name)
        source = "LICENSE" if name.endswith("/LICENSE") else "plugins/Movies/" + name.split("/",1)[1]
        assert data == git("show", "HEAD:" + source), name
        if name.endswith((".py", ".js", ".yml")):
            assert version.encode() in data
    for lang in ("en", "fr"):
        js = json.dumps({"args":{"mode":"ping","uiLanguage":lang}})
        result = subprocess.check_output([sys.executable, "-I", "-S", "-B", "Movies.py"],
                                         cwd=root / "plugins/Movies", input=js.encode())
        ping = json.loads(result)["output"]
        assert ping["ok"] and ping["version"] == version

for file in git("ls-files").decode().splitlines():
    assert not re.search(r"(^|/)(\.env(?:\..*)?|config\.yml|results\.json|\.audit-repair|.*\.(?:pem|key|sqlite|log))($|/)",file), file
    if file.endswith((".zip",".png")):
        continue
    text = git("show", "HEAD:" + file).decode("utf8")
    assert not re.search(r"gh[pousr]_[a-zA-Z0-9]{30,}|glpat-[a-zA-Z0-9_-]{18,}|-----BEGIN [A-Z ]+PRIVATE KEY-----",text), file
    if file.endswith(".md"):
        for link in re.findall(r"\]\(([^)\s]+)\)",text):
            if not link.startswith(("https://","http://","#","mailto:")):
                assert (root / file).parent.joinpath(link.split("#")[0]).exists(), (file,link)
print("Verified", version, package, entry["sha256"])
