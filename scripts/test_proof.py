"""TPDB correction tests with a simulated library and real plugin functions."""
from pathlib import Path
import copy
import runpy
import tempfile
import unittest
from unittest.mock import patch

M = runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.py"))
TP = "https://theporndb.net/graphql"
OTHER = {"endpoint":"https://stashdb.org/graphql","stash_id":"kept"}


class Fake:
    def __init__(self):
        self.log = {"scenes":[]}
        self.group = {"id":"7","name":"Example","urls":["https://theporndb.net/movies/example"],"members":{"1":1}}
        self.fps = [{"type":kind,"value":str(n)*16} for n,kind in enumerate(("phash","oshash"),1)]
        hashes = [{"type":x["type"].upper(),"hash":x["value"],"duration":1200} for x in self.fps]
        self.remote = {"id":"123","title":"Example","scenes":[
            {"id":"bonus","title":"BTS","slug":"bts"},
            {"id":"correct","title":"Chapter","slug":"chapter","duration":1201,"hashes":hashes}]}
        self.s = {"id":"1","updated_at":"initial","title":"Local","performers":[{"name":"A"}],
                  "files":[{"duration":1200.6,"fingerprints":self.fps}],
                  "urls":["https://theporndb.net/scenes/bts","https://example.org/source"],
                  "stash_ids":[OTHER,{"endpoint":TP,"stash_id":"bonus"}]}
        self.writes = []

    def setup(self):
        return {"endpoint":TP}

    def tpdb(self, path):
        return self.remote

    def scenes(self, ids):
        return {"1":copy.deepcopy(self.s)}

    def ensure_batch(self,*args):
        pass

    def patch_batch(self,bid,fn):
        self.log = fn(self.log)

    def q(self, query, variables):
        if "findScenes" in query:
            return {"findScenes":{"scenes":[copy.deepcopy(self.s)]}}
        assert "sceneUpdate" in query
        self.writes.append(variables["i"])
        self.s.update(variables["i"])


class TestProof(unittest.TestCase):
    def setUp(self):
        self.st=Fake()
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.st.plugin_dir=folder.name
        mock=patch.dict(M["check_associations"].__globals__,{"audit_group":lambda st,g:st.group})
        mock.start()
        self.addCleanup(mock.stop)

    def invoke(self,token=None):
        return M["check_associations"](self.st,{"group":"7","action":"apply" if token else "preview","token":token})

    def test_preview_write_replay(self):
        result=self.invoke()
        self.assertEqual(self.st.writes,[])
        self.assertEqual(result["count"],1)
        self.assertEqual(result["rows"][0]["number"],2)
        self.assertEqual(self.invoke(result["token"])["count"],0)
        self.assertEqual(self.st.s["stash_ids"],[OTHER,{"endpoint":TP,"stash_id":"correct"}])
        self.assertEqual(self.st.s["urls"],["https://example.org/source","https://theporndb.net/scenes/chapter"])
        self.assertEqual(set(self.st.writes[0]),{"id","stash_ids","urls"})
        self.assertEqual(self.st.log["scenes"][0]["before"]["stash_ids"][1]["stash_id"],"bonus")
        with self.assertRaises(ValueError):
            self.invoke(result["token"])
        self.assertEqual(len(self.st.writes),1)

    def test_stale(self):
        token=self.invoke()["token"]
        self.st.s["updated_at"]="new"
        with self.assertRaises(ValueError):
            self.invoke(token)
        self.assertFalse(self.st.writes)

    def test_uncertain(self):
        self.st.remote["scenes"].append(copy.deepcopy(self.st.remote["scenes"][1]))
        self.assertEqual(self.invoke()["count"],0)
        self.st.remote["scenes"].pop()
        self.st.fps.pop()
        self.assertEqual(self.invoke()["count"],0)
        self.st.s["files"][0]["duration"]=1250
        self.assertEqual(self.invoke()["rows"][0]["state"],"unknown")

    def test_scrape_uses_identity_not_local_number(self):
        movie=M["tpdb_movie"](self.st.remote)
        self.assertIsNone(M["scrape_target"](self.st.s,movie))
        self.invoke(self.invoke()["token"])
        self.assertEqual(M["scrape_target"](self.st.s,movie)["title"],"Chapter")
        self.st.s["urls"].append("https://theporndb.net/scenes/bts")
        self.assertIsNone(M["scrape_target"](self.st.s,movie))


if __name__=="__main__":
    unittest.main()
