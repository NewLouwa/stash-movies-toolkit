"""Offline checks for studio reuse, ambiguity and verified creation."""
from pathlib import Path
import runpy

m = runpy.run_path(str(Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.py"))
verify = m["verified_studio"]
endpoint = "https://stashdb.org/graphql"
uid = "12345678-1111-2222-3333-123456789abc"
ref = {"endpoint":endpoint, "stash_id":uid}
studio = {"id":"7","name":"Orbit Media","aliases":["Orbit Video"],"stash_ids":[ref]}
entry = {"name":"New Name","remote_site_id":uid,"image":"https://stashdb.org/images/test"}


class Fake:
    def __init__(self, studios, remote=None):
        self.cache = {}
        self.studios = studios
        self.remote = remote

    def setup(self):
        return {"stashdb":endpoint}

    def q(self, query, variables=None):
        if "findStudios" in query:
            return {"findStudios":{"studios":self.studios}}
        assert "scrapeSingleStudio" in query
        if self.remote is None:
            raise RuntimeError("offline")
        return {"scrapeSingleStudio":self.remote}


for name in ["OrbitMedia.com","www.orbitmedia.com","https://orbitmedia.com/",
             "OrbitMedia . com","Orbit Media","Orbit_Video"]:
    assert verify(Fake([studio]),name)==("7",None)
assert verify(Fake([studio],[entry]),"New Name")==("7",None)
assert verify(Fake([studio,dict(studio,id="8")]),"Orbit Video")== (None,None)
for rows in [None, [], [entry,entry], [dict(entry,remote_site_id="")], [dict(entry,name="Other")]]:
    assert verify(Fake([],rows),"New Name")== (None,None)
assert verify(Fake([],[dict(entry,name="random.com")]),"random.com")== (None,None)
sid, payload=verify(Fake([],[entry]),"New Name")
assert sid is None and payload["stash_ids"]==[ref] and payload["image"]==entry["image"]
print("Verified studios: reuse, aliases, domains, ambiguity, outages and creation OK")
