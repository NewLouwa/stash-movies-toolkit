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
conflict = score(studio="Different")
assert not conflict["weak"] and not conflict["probable"]
assert score(studio="Different", versions=[], date="")["weak"]
boundary = score(studio="Different", versions=[], date="2026")
assert boundary["score"]==.4 and not boundary["weak"]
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
assert len(hit["scenes"])==1 and hit["scenes"][0]["title"]=="Chapter 4" and hit["scenes"][0]["duration"]==1200
assert matched["score"]>film["score"]
assert not score(src="tpdb")["castEvidence"]["available"]
ctx["castRows"][0]["performers"].append({"id":"10","name":"Other","alias_list":["Stage alias"]})
assert not score(src="tpdb",_scenes=credits)["castEvidence"]["matches"]
person["stash_ids"]=[{"endpoint":"https://theporndb.net/graphql","stash_id":"abc"}]
assert score(src="tpdb",_credits=[{"name":"Different","uuid":"abc"}])["castEvidence"]["matches"][0]["via"]=="id"
assert not score(src="tpdb",_credits=[{"name":"Lisa Ann","uuid":"xyz"}])["castEvidence"]["matches"]
print("Performer evidence, ambiguous alias, scene detail and conflicting ID OK")

# Synthetic chapter lengths and credits. Only the DVD lengths and local duration
# reproduce the comparison screen. This fixture cannot establish a real edition.
local={"id":"41","studio":{"name":"Adam & Eve Pictures"},"files":[{"duration":2747.58}],
       "performers":[{"id":"9","name":"Lisa Ann"}]}
ctx=m["evidence_context"](st,{"scenes":[local]},"Superstar MILFs")
ctx["studioAliases"]={"adamandevepictures":"7","adamandeve":"7"}
def dvd(studio,seconds,cast="Lisa Ann",copies=1):
    return m["rank_edition"]("Superstar MILFs",dict(src="tpdb",title="Superstar MILFs",
        studio=studio,duration=7930 if studio=="Adam & Eve" else 6870,
        _scenes=[dict(title=f"Credit {i}",duration=seconds,performers=[{"name":cast}]) for i in range(copies)]),ctx)
a=dvd("Adam & Eve",2748)
b=dvd("Hustler",2748)
assert a["score"]>b["score"] and not a["probable"] and a["points"]["duration"]==20
assert a["castEvidence"]["pairs"][0]["delta"]==0.42
assert not b["castEvidence"]["pairs"][0]["unique"]
assert not dvd("Adam & Eve",2748,copies=2)["points"]["duration"]
assert not dvd("Adam & Eve",2400)["points"]["duration"]
assert not dvd("Adam & Eve",2748,"Another performer")["points"]["duration"]
ctx["studioAliases"]={}
assert not dvd("Adam & Eve",2748)["points"]["duration"]
ctx["castRows"].append(dict(local,id="42",performers=[{"name":"Another performer"}]))
ctx["castRows"][0]["files"]=[{"duration":1234}]
assert not dvd("Adam & Eve Pictures",2748)["points"]["duration"]
print("Synthetic partial DVD comparison OK", a["score"], b["score"])

# Two versions of one credit must not count as two separate scenes.
endpoint="https://stashdb.org/graphql"
st.setup.return_value={"stashdb":endpoint}
st.q.return_value={"scrapeSingleScene":[dict(title="Orbit sc4 - Alex",duration=1269,
    studio={"name":"Alpha Pictures"},remote_site_id="credit",performers=[{"name":"Alex"}])]}
copies=[dict(id=str(i),files=[dict(duration=d)],performers=[dict(id="a",name="Alex")],
             stash_ids=[dict(endpoint=endpoint,stash_id="credit")],studio={"name":"Alpha Pictures"})
        for i,d in enumerate([1269.59,1477.99])]
ctx=m["evidence_context"](st,{"scenes":copies},"Orbit")
ctx["studioAliases"]={"alpha":"7","alphapictures":"7"}
m["stashdb_hints"](st,"Orbit",[],ctx)
proof=score(src="tpdb",studio="Alpha",duration=7930,versions=[],performers=["Alex"])
assert [r["unique"] for r in proof["castEvidence"]["pairs"]]==[True,False]
assert proof["points"]["duration"]==10 and not proof["probable"]
assert not score(src="tpdb",studio="Beta")["castEvidence"]["pairs"]
