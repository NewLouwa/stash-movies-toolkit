// Run with Node. All writes go to this in-memory fixture.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const code = fs.readFileSync(require("node:path").join(__dirname, "../plugins/Movies/Movies.js"), "utf8");
const logic = code.slice(code.indexOf("  const castBusy ="), code.indexOf("  const reviews ="));
const scene = {id:"1", updated_at:"0", files:[{id:"8"}],performers:[{id:"9",name:"Existing"}]};
const profiles = [{id:"2",name:"Candidate"}];
let writes = 0, errors = [], confirm = true, picked = [];
async function gql(query, args) {
  if (query.includes("findScene(")) return {findScene:structuredClone(scene)};
  if (query.includes("findPerformer(")) return {findPerformer:profiles.find(p=>p.id === args.id)};
  if (query.includes("findPerformers(")) return {findPerformers:{count:profiles.filter(p=>p.name===args.q).length}};
  if (query.includes("performerCreate(")) {
    assert.equal(args.i.stash_ids[0].stash_id, "remote");
    profiles.push({name:args.i.name,id:"3"});
    return {performerCreate:{id:"3"}};
  }
  assert.ok(query.includes("bulkSceneUpdate("));
  assert.deepEqual(args.i.ids,["1"]);
  const {mode,ids}=args.i.performer_ids;
  assert.ok(["ADD","REMOVE"].includes(mode));
  if (mode==="ADD") scene.performers.push(...profiles.filter(p=>ids.includes(p.id)));
  else scene.performers=scene.performers.filter(p=>!ids.includes(p.id));
  scene.updated_at=String(++writes);
  return {bulkSceneUpdate:[{id:"1"}]};
}
const memory = new Map();
const localStorage = {getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
const window = {confirm:()=>confirm,alert:s=>errors.push(s)};
const run = new Function('uiText',"gql","localStorage","window","S","render","pick",
  logic+"\nchooseCast=pick; return castAction;")((en,fr)=>fr,gql,localStorage,window,{},()=>{},async()=>picked);
const c = {scenes:[{id:"1",scene:{}}]};
const known = {name:"Candidate",local:"2"};
const fresh = {name:"New",gender:"FEMALE",remote_site_id:"remote",endpoint:"https://example.test/graphql"};
const v = {local:{1:structuredClone(scene)},options:{1:[known,fresh]}};
const ids = () => scene.performers.map(p=>p.id);
(async()=>{
  await run(c,v,"1",false);
  assert.equal(writes,0);
  picked=[known,fresh]; confirm=false;
  await run(c,v,"1",false);
  assert.equal(profiles.length,1);
  assert.equal(writes,0);
  confirm=true;
  await run(c,v,"1",false);
  assert.deepEqual(ids(),["9","2","3"]);
  assert.equal(errors.length,0);
  await run(c,v,"1",true);
  assert.deepEqual(ids(),["9"]);
  assert.equal(profiles.length,2);
  assert.equal(memory.size,0);
  picked=[known];
  await run(c,v,"1",false);
  scene.updated_at="someone else";
  await run(c,v,"1",true);
  await run(c,v,"1",false);
  assert.equal(errors.length,2);
  assert.equal(writes,3);
  assert.deepEqual(ids(),["9","2"]);
  console.log("OK: cancel, confirm, link, create, undo, preserve, stale guards");
})().catch(e=>{console.error(e);process.exitCode=1;});
