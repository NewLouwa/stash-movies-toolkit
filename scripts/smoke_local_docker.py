from pathlib import Path
import sys, shlex
import io, subprocess, tarfile, json

data = io.BytesIO()
with tarfile.open(fileobj=data, mode="w:gz") as tar:
    for folder, src in [("baseline", Path(sys.argv[1])), ("candidate", Path("."))]:
        entries = json.loads((src / "index.yml").read_bytes())
        for n in ("index.yml", entries[0]["path"]):
            assert Path(n).name == n and n not in (".", "..")
            tar.add(src / n, arcname=folder + "/" + n)
    for n in ["smoke_stash.py", "smoke_native.py"]:
        tar.add("scripts/" + n, arcname=n)
    config = b"""database: /tmp/db.sqlite
generated: /tmp/generated
metadata: /tmp/metadata
cache: /tmp/cache
blobs_path: /tmp/blobs
plugins_path: /tmp/plugins
scrapers_path: /tmp/scrapers
stash:
  - path: /tmp/videos
plugins:
  package_sources:
    - name: Stash-Plugins
      url: http://127.0.0.1:8811/v2/index.yml
      local_path: stash-plugins
"""
    item = tarfile.TarInfo("config.yml")
    item.size = len(config)
    tar.addfile(item, io.BytesIO(config))
cmd = """docker run --rm -i --network none --cpus=2 --memory=1g -e MT_DISPOSABLE=yes -e STASH_CONFIG_FILE=/tmp/config.yml --entrypoint sh stashapp/stash:v0.32.1 -ec 'cd /tmp; tar xzf -; mkdir -p plugins videos generated metadata cache blobs scrapers; stash --config /tmp/config.yml --nobrowser > /tmp/server.log 2>&1 & sleep 4; python -B smoke_native.py 2>&1 || { echo failure; exit 1; }'"""
subprocess.run(shlex.split(cmd), input=data.getvalue(), check=True, timeout=180)
