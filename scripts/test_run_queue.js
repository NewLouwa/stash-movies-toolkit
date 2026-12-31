const assert = require("node:assert/strict");
const code = require("node:fs").readFileSync(require("node:path").join(__dirname, "../plugins/Movies/Movies.js"), "utf8");
const part = (start, end) => code.slice(code.indexOf(start), code.indexOf(end, code.indexOf(start)));
async function check(kind) {
  let settings = {}, writes = 0;
  const S = {look:new Map(), pick:new Map(), sheet:{kind:"make", opts:{}}};
  const cand = {key:"m", title:"Example"};
  const job = {cand, look:{choices:[{}]}};
  const mocks = {
    S, PLUGIN_ID:"Movies", TASK_NAME:"Run", render(){}, setPref(){}, setTimeout(){}, pollRun(){},
    runActive:()=>false, serverScan:()=>true, blankRun:()=>({done:0}), sheetItems:()=>[cand], jobFor:()=>job,
    scanPlanOf:()=>({id:"r1", label:"Scan", kind}), uiText:en=>en, plural:()=>"1 movie",
    updateConfig:fn=>{writes++; settings=fn(settings);},
    gql:(query,vars)=>{
      assert.match(query,/description: \$desc/);
      assert.equal(settings.runJob,vars.desc);
      const initial=JSON.parse(settings.run);
      assert.equal(initial.id,JSON.parse(vars.a.plan).id);
      // A very fast worker finishes before the browser gets the task ID.
      settings={...settings,run:JSON.stringify({...initial,finishedAt:42,done:1}),log:"history"};
      return {runPluginTask:834};
    }
  };
  const api = new Function(...Object.keys(mocks),
    part("  async function enqueuePlan", "  // A background run's progress") +
    part("  function startSheet(", "  // ── Find:") +
    "return {queuedRun,startSheet,startScan};")(...Object.values(mocks));
  if(kind==="scan") await api.startScan([cand], false);
  else {
    api.startSheet("bg");
    assert.match(S.msg,/Choose an edition/);
    assert.equal(writes,0);
    S.sheet={kind,opts:{}};
    job.look.pick={url:"selected"};
    await api.startSheet("bg");
  }
  assert.equal(writes,1);
  assert.equal(JSON.parse(settings.run).finishedAt,42);
  assert.equal(settings.log,"history");
  const queue=[{id:834,description:"Running plugin task: "+settings.runJob}];
  assert.ok(api.queuedRun(queue,settings.runJob));
  assert.ok(api.queuedRun(queue,"834"));
  assert.ok(!api.queuedRun(queue,settings.runJob+"x"));
  assert.ok(!api.queuedRun([],settings.runJob));
}
Promise.all(["make","scan"].map(check)).then(()=>console.log("Fast task, history, edition choice and queue tracking OK"));
