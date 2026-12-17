"""Verify ambiguous releases and missing/contradictory metadata offline."""
import runpy
from pathlib import Path
from unittest.mock import Mock

m = runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.py"))
hit = dict(title="Orbit", studio="Alpha Studio", date="2025-11-03", details="",
           names=["Alex","Sam"], proof=["oshash","phash"], source="StashDB",
           id="11111111-2222-3333-4444-555555555555", endpoint="https://stashdb.org/graphql")
row = dict(title="Orbit", slug="alpha-orbit", site={"name":"Alpha.Studio"},
           performers=[{"name":"Sam"},{"name":"Alex"}], description="Orbit synopsis")
match = m["matching_release"]
assert match(hit, [row]) == row
assert match(hit, [row,dict(row,slug="alpha-orbit-alt")]) is None
for bad in (dict(date="2024-01-02"), dict(site={"name":"Beta"}), dict(title="Orbit 2"),
            dict(performers=[{"name":"Alex"}])):
    assert match(hit, [dict(row,**bad)]) is None
st = Mock(cache={"studio_index":{}})
st.setup.return_value={"key":True}
st.tpdb.side_effect=[[row],row]
v = m["scene_metadata"](st, {"rows":{"8":[hit],"2":[dict(hit,proof=["phash"])]},
                            "conflicts":[]}, "https://theporndb.net/scenes/orbit")
assert v["comparison"]["common"]==2 and v["comparison"]["verified"]==1
assert v["metadata"]["8"]["details"]=="Orbit synopsis"
assert len(v["metadata"]["8"]["ids"])==1
assert not v["metadata"]["2"]["strong"] and not v["metadata"]["2"]["ids"]
print("Scene metadata: ambiguity, collisions, partial evidence and film credits OK")
