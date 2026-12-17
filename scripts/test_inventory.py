"""Offline film inventory and guarded membership changes."""
import copy
import runpy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

M = runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.py"))


def local(sid="8", key="abc", seconds=1200):
    return {"id": sid, "title": "A long journey", "files":[{"duration": seconds}],
            "urls":["https://theporndb.net/scenes/" + key] if key else [],
            "groups":[{"group":{"id":"99"},"scene_index":4}]}


class Inventory(unittest.TestCase):
    def test_catalog_scope(self):
        import json
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/"toolkit.py"
            path.touch()
            result={"full":[],"unplaced":[{"id":"19","seconds":7059},{"id":"20","seconds":42}]}
            with patch.dict(M["cache_split_catalog"].__globals__,splitter_path=lambda:path):
                M["cache_split_catalog"](result,self.movie)
            row,short=result["unplaced"]
            assert "catalogTicket" not in short
            assert json.loads((path.parent/"candidate-cache"/row["catalogTicket"]).read_text())=={"identity":"group-file:19","data":self.movie}

    def setUp(self):
        self.group = {"id":"3", "name":"Test", "members":{}, "urls":["https://theporndb.net/movies/test"]}
        self.movie = {"id":"1","duration":6000,"title":"Test","scenes":[
            {"title":"A long journey","ids":["abc"],"duration":1200},
            {"title":"Finale","ids":["def"],"duration":1250}]}

    def result(self,*rows):
        return M["match_inventory"](self.group,self.movie,rows)

    def test_partial(self):
        self.group["members"] = {"8":1}
        result = self.result(local(),local("9","def",1250))
        self.assertEqual(result["linked"],1)
        self.assertTrue(result["rows"][1]["canLink"])

    def test_ambiguity(self):
        for rows in [(local(),local("9")), (local(seconds=2000),), (local(key=""),), (local(key="other"),)]:
            self.assertFalse(self.result(*rows)["rows"][0]["canLink"])
        self.group["members"] = {"10":1}
        self.assertFalse(self.result(local())["rows"][0]["canLink"])

    def test_full_and_unlisted(self):
        self.group["members"] = {"8":None}
        result=self.result(local(key="",seconds=6000))
        self.assertEqual(result["linked"],0)
        self.assertEqual(result["full"][0]["id"],"8")
        self.movie["scenes"]=[]
        self.assertEqual(self.result()["rows"],[])

    def test_bonus_and_crossed_ids(self):
        self.group["members"] = {"8":1}
        self.movie["scenes"][0]["title"]="BTS - Test"
        result=self.result(local(seconds=1250),local("9","def",1250))
        self.assertTrue(result["rows"][0]["bonus"])
        self.assertTrue(result["rows"][1]["hits"][0]["durationOnly"])
        self.assertFalse(result["rows"][1]["canLink"])
        row=local()
        row["urls"].append("https://theporndb.net/scenes/def")
        self.assertEqual(self.result(row)["linked"],0)

    def test_inferred_parent_is_preview_only(self):
        self.group.update(urls=[],members={"8":1})
        st=Mock()
        st.scenes.return_value={"8":local()}
        ctx={"tpdb_get_movie":lambda *_:self.movie,"audit_group":lambda *_:self.group,
             "scene_catalog":lambda *_:{"state":"linked","total":1,"films":[{"key":"example"}]},
             "library_pages":lambda *_:[local(),local("9","def",1250)]}
        with patch.dict(M["reconcile"].__globals__,ctx):
            result=M["reconcile"](st,{"group":"3","action":"preview"})
            self.assertFalse(result["rows"][1]["canLink"])
            with self.assertRaises(ValueError):
                M["reconcile"](st,{"group":"3","action":"link","token":result["token"]})
        st.q.assert_not_called()

    def test_confirmation(self):
        st=Mock()
        scene=local()
        st.scenes.return_value={"8":scene}
        cmd={"group":"3","action":"preview"}
        def write(query, args):
            self.assertEqual(args["i"], {"id":"8","groups":[{"group_id":"99","scene_index":4},{"group_id":"3","scene_index":1}]})
            self.group["members"]["8"]=1
        st.q.side_effect=write
        with tempfile.TemporaryDirectory() as st.plugin_dir, patch.dict(M["reconcile"].__globals__,{
                "tpdb_get_movie":lambda *_:self.movie,"audit_group":lambda *_:copy.deepcopy(self.group),
                "library_pages":lambda *_:[scene]}):
            out=M["reconcile"](st,cmd)
            st.q.assert_not_called()
            cmd.update(action="link",number=1,scene="8",token="obsolete")
            with self.assertRaises(ValueError):
                M["reconcile"](st,cmd)
            st.q.assert_not_called()
            cmd["token"]=out["token"]
            self.assertEqual(M["reconcile"](st,cmd),{"linked":"8"})
            with self.assertRaises(ValueError):
                M["reconcile"](st,cmd)
            st.q.assert_called_once()
            st.patch_batch.assert_called_once()


if __name__=="__main__":
    unittest.main()
