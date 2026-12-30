"""Offline test of native upgrades using two local copies of the catalog."""

import json
import time
import shutil
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from smoke_stash import plugins, q, run, verify


def publish(folder):
    target = Path("v2")
    target.mkdir(exist_ok=True)
    index = json.loads((Path(folder) / "index.yml").read_text())
    (entry,) = index
    assert entry["id"] == "MoviesToolkit"
    rel = "packages/MoviesToolkit-" + entry["version"] + ".zip"
    (target / "packages").mkdir(exist_ok=True)
    shutil.copyfile(Path(folder) / entry["path"], target / rel)
    entry["path"] = rel
    (target / "index.yml").write_text(json.dumps(index))


def settings():
    return q("{configuration{plugins}}")["configuration"]["plugins"]["MoviesToolkit"]


if __name__ == "__main__":
    assert not plugins()
    server = ThreadingHTTPServer(("127.0.0.1", 8811), SimpleHTTPRequestHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    publish("baseline")
    run("install", "v2", "MoviesToolkit")
    assert plugins()[0]["version"] == json.loads(Path("baseline/index.yml").read_bytes())[0]["version"]
    q(
        'mutation{configurePlugin(plugin_id:"MoviesToolkit",input:{disableChapterKey:true})}'
    )
    assert settings()["disableChapterKey"] is True
    (manifest,) = Path("/tmp").rglob("MoviesToolkit.yml")
    print("Install path", manifest, flush=True)
    state = manifest.with_name(".movies-done.json")
    state.write_text('["1","review:2"]')
    time.sleep(1.1)  # HTTP Last-Modified has second precision
    publish("candidate")
    run("update", "v2", "MoviesToolkit")
    verify()
    assert settings()["disableChapterKey"] is True
    assert state.read_text() == '["1","review:2"]'
    print("Setting and local state preserved")
    run("uninstall", "v2", "MoviesToolkit")
    assert not plugins()
    run("install", "v2", "MoviesToolkit")
    verify()


    # Exercise the installed Python client against a real Stash validation error.
    import runpy
    module = runpy.run_path(str(next(Path("/tmp/plugins").rglob("Movies.py"))))
    bad = Path("v2/unavailable.html")
    bad.write_text("<html>Unavailable</html>")
    client = module["Stash"]({})
    notes = []
    data = {"name":"Fixture 5", "synopsis":"Must survive",
            "back_image":"http://127.0.0.1:8811/v2/unavailable.html"}
    module["save_group"](client, "mutation($i:GroupCreateInput!){groupCreate(input:$i){id}}", data, notes)
    groups = q("{findGroups{count groups{name synopsis}}}")["findGroups"]
    assert notes and groups == {"count":1,"groups":[{"name":"Fixture 5","synopsis":"Must survive"}]}, groups
    print("HTML back cover skipped, exactly one group, synopsis preserved")
