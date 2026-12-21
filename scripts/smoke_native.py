"""Offline test of native upgrades using two local copies of the catalog."""
import json
import shutil
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from smoke_stash import plugins, q, run, verify

def publish(folder):
    target = Path("v2")
    target.mkdir(exist_ok=True)
    index = json.loads((Path(folder) / "index.yml").read_text())
    entry, = index
    assert entry["id"] == "MoviesToolkit"
    rel = "packages/MoviesToolkit-" + entry["version"] + ".zip"
    (target / "packages").mkdir(exist_ok=True)
    shutil.copyfile(Path(folder) / entry["path"], target / rel)
    entry["path"] = rel
    (target / "index.yml").write_text(json.dumps(index))

def settings():
    return q("{configuration{plugins}}")["configuration"]["plugins"]["moviestoolkit"]

if __name__ == "__main__":
    assert not plugins()
    server = ThreadingHTTPServer(("127.0.0.1",8811), SimpleHTTPRequestHandler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    publish("baseline")
    run("install","v2","MoviesToolkit")
    assert plugins()[0]["version"] == "2.0.0"
    q('mutation{configurePlugin(plugin_id:"MoviesToolkit",input:{disableChapterKey:true})}')
    assert settings()["disableChapterKey"] is True
    publish("candidate")
    run("update","v2","MoviesToolkit")
    verify()
    assert settings()["disableChapterKey"] is True
    print("Setting preserved")
    run("uninstall","v2","MoviesToolkit")
    assert not plugins()
    run("install","v2","MoviesToolkit")
    verify()
