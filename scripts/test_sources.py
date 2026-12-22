"""Offline ranking and ambiguity checks."""
import runpy
from pathlib import Path
from unittest.mock import Mock

m = runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.py"))
st = Mock(cache={})
st.q.return_value = {"findStudios":{"studios":[{"id":"7","name":"Studio Alpha","aliases":["Alpha Films"]}]}}
for folder in ["StudioAlpha", "Studio Alpha", "Studio.Alpha", "Studio_Alpha", "Alpha Films"]:
    cand = {"scenes":[{"files":[{"duration":d, "folder":folder+".Orbit.2026"}]} for d in (1200,1196.22,1200)]}
    ctx = m["evidence_context"](st,cand,"Orbit")
    assert ctx["folderStudio"]=="Studio Alpha"
assert st.q.call_count==1
lengths = m["versions"]({"duration":1200,"hashes":[{"type":"PHASH","hash":"abcd","duration":3600}]})
row = dict(src="tpdb_scene", title="Orbit", date="2025", studio="Studio Alpha", versions=lengths)
def score(**kw):
    return m["rank_edition"]("Orbit",dict(row,**kw),ctx)
assert score()["score"]==.8 and score()["delta"]==3.78 and score()["probable"]
assert score(title="Orbit North",studio="Studio Beta")["score"]<.15
assert score(studio="Different")["weak"]
ctx["performers"]=["Alex"]
assert score(date="2026",performers=["Alex"],count=3)["score"]==1
cand["scenes"][0]["files"].append({"duration":1200})
assert m["evidence_context"](st,cand,"Orbit")["total"] is None
st.cache.clear()
st.q.return_value["findStudios"]["studios"].append({"name":"Studio.Alpha","id":"8"})
assert m["studio_ref"](st,"StudioAlpha")== (None,None)
print("Folder aliases, ambiguous studio, fingerprint durations, conflicts and weights OK")

# A single local scene is a subset of the DVD, not its entire cast.
person = {"id":"9","name":"Lisa Ann","alias_list":["Stage alias"]}
ctx=m["evidence_context"](st,{"scenes":[{"id":"12","performers":[person]}]},"Orbit")
film=score(src="tpdb", performers=["Lisa Ann","Other","Guest"])
assert film["points"]["cast"]==4 and film["castEvidence"]["matches"][0]["scenes"]==[]
credits=[{"title":"Chapter 4","duration":1200,"performers":[{"name":"Stage alias"}]}]
matched=score(src="tpdb",_scenes=credits)
hit=matched["castEvidence"]["matches"][0]
assert hit["name"]=="Lisa Ann" and hit["via"]=="alias" and hit["local"]==["12"]
assert hit["scenes"]==[{"title":"Chapter 4","duration":1200}]
assert matched["score"]>film["score"]
assert not score(src="tpdb")["castEvidence"]["available"]
ctx["castRows"][0]["performers"].append({"id":"10","name":"Other","alias_list":["Stage alias"]})
assert not score(src="tpdb",_scenes=credits)["castEvidence"]["matches"]
person["stash_ids"]=[{"endpoint":"https://theporndb.net/graphql","stash_id":"abc"}]
assert score(src="tpdb",_credits=[{"name":"Different","uuid":"abc"}])["castEvidence"]["matches"][0]["via"]=="id"
assert not score(src="tpdb",_credits=[{"name":"Lisa Ann","uuid":"xyz"}])["castEvidence"]["matches"]
print("Performer evidence, ambiguous alias, scene detail and conflicting ID OK")
