const fs = require("node:fs"), assert = require("node:assert/strict");
const code = fs.readFileSync(require("node:path").join(__dirname, "../plugins/Movies/Movies.js"),"utf8");
const window = {__MOVIES_TEST__:true};
new Function("window",code)(window);
const T = window.__MoviesTest;
const slice = code.slice(code.indexOf("  function auditRows("),code.indexOf("  function auditButton("));
const audit = new Function("movieKeyOf","sceneNumberOf","hasCover","norm",slice+";return auditRows;")(
    T.movieKeyOf,T.sceneNumberOf,T.hasCover,s=>s.toLowerCase().replace(/[^a-z0-9]/g,""));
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
