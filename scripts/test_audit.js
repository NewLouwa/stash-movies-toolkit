const fs = require("node:fs"), assert = require("node:assert/strict");
const code = fs.readFileSync(require("node:path").join(__dirname, "../plugins/Movies/Movies.js"),"utf8");
const window = {__MOVIES_TEST__:true};
new Function("window",code)(window);
const T = window.__MoviesTest;
const slice = code.slice(code.indexOf("  function auditRows("),code.indexOf("  function auditButton("));
const audit = new Function("uiText","movieKeyOf","sceneNumberOf","hasCover","norm",slice+";return auditRows;")(
    (en,fr)=>fr,T.movieKeyOf,T.sceneNumberOf,T.hasCover,s=>s.toLowerCase().replace(/[^a-z0-9]/g,""));
const scene = (id,groups) => ({id,files:[{basename:"Series 2 - Different subtitle Scene "+id+".mp4"}],
  groups:groups.map(g=>({group:{id:g},scene_index:+id}))});
const member = scene("11",["1","2"]);
const group = (id,scenes)=>({id,name:"Series 2",scenes,urls:["https://theporndb.net/movies/example-series-2"]});
const library = [group("1",[member]),group("2",[member]),group("3",[scene("12",["3"])])];
const rows=audit(library);
assert.equal(rows.filter(r=>r.twins.length).length,2);
assert.equal(rows.filter(r=>r.conflicts.size).length,3);
assert.equal(rows.find(r=>r.g.id==="3").twins.length,0);
assert.equal(T.candidateState(T.buildCandidates([member],library)[0]),"done");
assert.equal(T.tabFromUrl("?tab=audit").tab,"audit");
console.log("Audit UI: exact duplicates, edition conflict, replay and routing OK");

const web={...scene("54",["8"]),urls:["https://www.data18.com/scenes/54","https://theporndb.net/scenes/test"]};
const isolated={...group("8",[web]),urls:["https://www.iafd.com/title.rme/id=example"]};
const warns=g=>audit([g])[0].issues.some(i=>i.includes("film à confirmer"));
assert(warns(isolated));
assert(!warns(group("8",[web])));
assert(!warns({...isolated,scenes:[web,scene("55",["8"])]}));
assert(!warns({...isolated,scenes:[{...web,urls:[]}]}));
console.log("Web scene vs film and multi-scene DVD OK");

const tpdbId=stash_id=>({endpoint:"https://theporndb.net/graphql",stash_id});
const logged={before:{urls:["old"],stash_ids:[tpdbId("old")]},after:{urls:["new"],stash_ids:[tpdbId("new")]},fields:["urls","stash_ids"]};
const kept={endpoint:"https://stashdb.org/graphql",stash_id:"kept"};
const reverted=T.undoInput(logged,{urls:["new","later"],stash_ids:[tpdbId("new"),kept]});
assert.deepEqual(reverted.input.urls,["later","old"]);
assert.deepEqual(reverted.input.stash_ids,[kept,tpdbId("old")]);
console.log("Undo restores TPDB and preserves unrelated links");

// The full file and numbered clips already form one complete, unlinked movie.
const members=Array.from({length:11},(_,i)=>scene(String(i+1),["85"]));
const existing={id:"85",name:"Series II (2008)",urls:[],scenes:members};
const completed=T.buildCandidates(members,[existing])[0];
assert.equal(T.candidateState(completed),"done");
assert.equal(T.scanList([completed],new Map(),true).length,0);
const collection={...existing,scenes:[...members,scene("42",["85"])]};
assert(T.visible(T.buildCandidates(members,[collection])[0]));
const remaining={...completed,key:"pending",group:null,scenes:completed.scenes.map(x=>({...x,inGroup:false}))};
const run={results:[completed,remaining].map(c=>({key:c.key,status:"failed"}))};
const counts=T.pendingScan(run,[completed,remaining],()=>"names");
assert.equal(counts.todo,1);
assert.deepEqual(counts.results.map(x=>x.key),["pending"]);
assert.equal(T.pendingScan(run,[completed,remaining],()=>"pick").results.length,0);
console.log("Completed film, larger collection, retry list and current counts OK");
