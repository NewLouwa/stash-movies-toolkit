"""Synthetic tests: no API, network or library required."""
import copy
import os
import runpy
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

M = runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.py"))
URL = "https://theporndb.net/movies/example-series-2"


class QueueTests(unittest.TestCase):
    def test_queue_reference(self):
        desc = "Movies Toolkit · Scan [r123]"
        queue = [dict(id="834", description="Running plugin task: "+desc)]
        for ref in ("834", desc):
            settings = dict(run='{"id":"r123"}', runJob=ref)
            self.assertTrue(M["run_busy"](settings, queue))
            self.assertFalse(M["run_busy"](settings, [dict(id="835", description=desc+"x")]))
            settings["run"] = '{"finishedAt":42}'
            self.assertFalse(M["run_busy"](settings, queue))


class Library:
    def __init__(self, path):
        self.plugin_dir = path
        self.groups = {k: dict(id=k, name="Series 2", aliases="", date="2020-01-01",
                              studio=None, tags=[], urls=[URL], synopsis="", director="",
                              custom_fields={}, containing_groups=[], sub_groups=[],
                              front_image_path="", back_image_path="", duration=1,
                              rating100=None, updated_at="first") for k in ("1", "2")}
        self.rows = {i: {"id": i, "files": [{"basename": "Series 2 - Subtitle Scene " + i + ".mp4"}],
                         "groups": [{"group": {"id": k}, "scene_index": int(i)} for k in self.groups]}
                     for i in ("11","12")}

    def scenes(self, ids):
        return {i: copy.deepcopy(self.rows[i]) for i in ids}

    def q(self, query, variables=None):
        data = (variables or {}).get("i", {})
        if "findGroups(" in query:
            return {"findGroups": {"groups": list(self.groups.values())}}
        if "findGroup(" in query:
            key = variables["id"]
            group = copy.deepcopy(self.groups[key])
            group["scenes"] = [s for s in self.rows.values() if any(x["group"]["id"] == key for x in s["groups"])]
            return {"findGroup": group}
        if "groupDestroy" in query:
            self.groups.pop(data["id"])
            for s in self.rows.values():
                s["groups"] = [x for x in s["groups"] if x["group"]["id"] != data["id"]]
            return {"groupDestroy": True}
        if "groupCreate" in query:
            self.groups["3"] = {**self.groups["1"], **data, "id": "3"}
            return {"groupCreate": {"id": "3"}}
        if "sceneUpdate" in query:
            self.rows[data["id"]]["groups"] = [{"group":{"id":x["group_id"]},"scene_index":x["scene_index"]} for x in data["groups"]]
            return {}
        if "groupUpdate" in query:
            self.groups[data["id"]].update(data)
            return {}
        raise AssertionError(query)


class AuditTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.st = Library(tmp.name)
        self.merge = {"action":"merge", "id":"2", "keep":"1"}
        self.edit = {"action":"edit", "id":"2", "patch":{"name":"Corrected"}}

    def op(self, cmd):
        return M["audit_operation"](self.st, cmd)

    def test_strict_merge_undo(self):
        p = self.op(self.merge)
        self.assertEqual(len(self.st.groups), 2)
        log = self.op(dict(self.merge, token=p["token"]))
        self.assertEqual(list(self.st.groups), ["1"])
        self.assertEqual(len(self.st.rows), 2)
        self.op({"action":"undo", "key":log["key"]})
        self.assertEqual(list(self.st.groups), ["1","3"])
        for row in self.st.rows.values():
            self.assertEqual([x["scene_index"] for x in row["groups"]], [int(row["id"])]*2)
        with self.assertRaises(ValueError):
            self.op({"action":"undo", "key":log["key"]})

    def test_repair_undo(self):
        log = self.op(dict(self.edit, token=self.op(self.edit)["token"]))
        self.assertEqual(self.st.groups["2"]["name"], "Corrected")
        self.op({"action":"undo", "key":log["key"]})
        self.assertEqual(self.st.groups["2"]["name"],"Series 2")

    def test_changed_after_preview(self):
        token = self.op(self.merge)["token"]
        self.st.groups["1"]["updated_at"] = "changed"
        with self.assertRaises(ValueError):
            self.op(dict(self.merge, token=token))
        self.assertEqual(len(self.st.groups), 2)

    def test_edition_or_order(self):
        self.st.rows["11"]["groups"][1]["scene_index"] = 99
        with self.assertRaises(ValueError):
            self.op(self.merge)
        self.st.rows["11"]["groups"].pop()
        with self.assertRaises(ValueError):
            self.op(self.merge)

    def test_extra_metadata(self):
        for k,v in [("tags",[{"id":"12"}]),("custom_fields",{"x":1}),("synopsis","different"),("sub_groups",[1])]:
            with patch.dict(self.st.groups["2"], {k:v}):
                with self.assertRaises(ValueError):
                    self.op(self.merge)

    def test_single_streaming_release(self):
        self.st.groups.clear()
        row = self.st.rows["11"]
        row.update(groups=[], urls=["https://theporndb.net/scenes/example", "https://www.data18.com/scenes/11"])
        job = {"cand":{"title":"Example","scenes":[{"id":"11"}]}}
        look = {"scraped":{"name":"Example","urls":["https://www.iafd.com/title.rme/id=example"]}}
        for seconds in (2820, 7800):
            row["files"][0]["duration"] = seconds
            self.assertIn("confirm movie", M["movie_guard"](self.st,job,look))
        self.assertIsNone(M["movie_guard"](self.st,job,dict(look,movie={"url":URL})))
        catalog = M["scene_catalog"]
        with patch.object(self.st, "tpdb", create=True) as api:
            api.return_value = {"movies": []}
            self.assertEqual(catalog(self.st,row)["state"],"none")
            api.return_value = {}
            self.assertEqual(catalog(self.st,row)["state"],"unknown")
            api.side_effect = [{"movies":[{"id":"7"}]}, {"title":"Example","scenes":[{"slug":"other"},{"slug":"example"}]}]
            film = catalog(self.st,row)["films"][0]
            self.assertEqual((film["count"],film["number"]),(2,2))
        matched = {"scenes":[{"ids":["other"]},{"ids":["example"]}]}
        self.assertIsNone(M["movie_guard"](self.st,job,dict(look,movie=matched)))
        row["urls"] = []
        self.assertIsNone(M["movie_guard"](self.st,job,look))

    def test_manual_review(self):
        rows=list(self.st.rows.values())
        args={"ids":'["12","11"]',"done":"yes"}
        M["manual_done"](self.st,args)
        marked=M["manual_done"](self.st)
        self.assertEqual(marked,{"11,12"})
        review = M["manual_done"]
        review(self.st,{"group":"1","done":"no"})
        self.assertEqual(review(self.st),marked | {"review:1"})
        self.assertEqual(review(self.st,{"group":"1","done":"yes"}),marked)
        with self.assertRaises(ValueError):
            review(self.st,{"group":"bad","done":"no"})
        self.assertIsNone(M["server_plan"](rows,[],{},1,True,marked))
        self.assertTrue(M["server_plan"](rows+[dict(rows[0],id="13")],[],{},1,True,marked))
        M["manual_done"](self.st,dict(args,done="no"))
        self.assertTrue(M["server_plan"](rows,[],{},1,True,M["manual_done"](self.st)))

    def test_partial_provider_failure(self):
        plan = {"id":"test","items":[{"key":"with-choice"},{"key":"without-choice"}]}
        notes = ["Adult Empire: unavailable"]
        def lookup(st, cand):
            return {"notes":notes,"choices":[{"title":"Orbit"}] if cand["key"]=="with-choice" else []}
        self.st.update_config=lambda fn:fn({})
        self.st.config=lambda:None
        self.st.stops=[]
        with patch.dict(M["run_scan"].__globals__,lookup=lookup,say=lambda *args:None):
            result=M["run_scan"](self.st,plan)
        self.assertEqual((result["pick"],result["failed"],result["notfound"]),(1,1,0))
        self.assertEqual(set(M["read_results"](M["results_path"](self.st))),{"with-choice"})

    def test_exact_unlinked_group(self):
        rows = list(self.st.rows.values())
        group = dict(id="1",name="Series II (2008)",urls=[],scenes=rows)
        self.st.groups={"1":group}
        self.assertIsNone(M["server_plan"](rows,[group],{},1,True))
        job={"cand":{"title":"Series 2", "scenes":rows}}
        self.assertIn("#1",M["movie_guard"](self.st,job,{}))
        group["scenes"]=rows+[{"id":"99"}]
        self.assertTrue(M["server_plan"](rows,[group],{},1,True))

    def test_replay(self):
        found = M["build_candidates"](list(self.st.rows.values()),list(self.st.groups.values()))
        self.assertEqual([M["candidate_state"](c) for c in found], ["done"])
        job = {"cand":{"title":"Series 2 - Subtitle", "scenes":list(self.st.rows.values())},
               "look":{"movie":{"title":"Other Name","url":URL}}}
        for linked in (True,False):
            if not linked:
                for s in self.st.rows.values():
                    s["groups"] = []
            self.assertEqual(M["guarded_apply"](self.st,job,{},"test")["status"],"skipped")
        self.assertEqual(len(self.st.groups),2)
        self.st.groups.clear()
        self.assertIsNone(M["movie_guard"](self.st,job,job["look"]))


if __name__ == "__main__":
    unittest.main()
