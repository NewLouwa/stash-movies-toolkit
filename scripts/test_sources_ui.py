"""Exercise scene suggestions and confirmation with synthetic data."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
js = (root / "plugins/Movies/Movies.js").read_text(encoding="utf8").replace(
    "if(hasPage)setTimeout(filmNav,0);", "window.demo={S,render,jobFor,groupCand,buildCandidates};")
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page()
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", lambda route: route.fulfill(content_type="text/html",
        body='<style>*{box-sizing:border-box}body{background:#1f2b34;color:white;font:16px system-ui}</style><div id="app"></div>'))
    page.goto("http://demo.invalid/movies?tab=full")
    page.evaluate("""()=>{
        window.PluginApi={register:{route:(p,f)=>window.mount=f},React:{
            useRef:()=>({current:document.querySelector('#app')}),useEffect:f=>f(),createElement:()=>null}};
        window.fetch=async()=>({ok:true,json:async()=>({data:{}})});
    }""")
    page.evaluate("localStorage.setItem('movies.ui.language','fr')")
    page.add_script_tag(content=js)
    page.evaluate("""()=>{
      window.mount();
      const {S,render,jobFor,groupCand,buildCandidates}=demo;
      const scenes=[1,2,3].map(i=>({id:String(i),title:"Orbite Scene "+i,urls:[],groups:[],
        files:[{duration:1200,path:"/data/Studio.Alpha.Orbite.2026/a.mp4",basename:"Orbite Scene "+i+" 1080p.mp4"}]}));
      S.tab="find"; S.filter="all"; S.groups=[]; S.cands=buildCandidates(scenes,[]); S.scenes=scenes; S.readAt=Date.now();
      S.setup={scrapers:[],stashdb:true,tpdbKey:true}; S.server={checked:true,ok:true,version:"2.2.0"};
      const c=S.cands[0]; S.open.add(c.key);
      const x={title:"Orbite",studio:"Studio Alpha",date:"2025-01-01",src:"tpdb_scene",url:"https://theporndb.net/scenes/orbite",score:.8,probable:true,
        evidence:["Titre exact","Studio reconnu depuis le dossier","Durée cumulée compatible · écart de 3,78 s","Année différente · 2025 / 2026","Correspondance individuelle des scènes à vérifier"]};
      S.look.set(c.key,{state:"ok",choices:[{...x,title:"Orbite B",score:.3999,weak:false,probable:false,url:"https://theporndb.net/scenes/b"},x]});
      S.groups=[{id:"88",name:"Orbite II",scenes:[{id:"99"}]}];
      let marked=[];
      window.fetch=async(u,o)=>{
        const {variables,query}=JSON.parse(o.body);
        const args=variables.a;
        const ok=data=>({ok:true,json:async()=>({data})});
        if(args?.mode==="manualDone"){
          const key=args.group?"review:"+args.group:JSON.parse(args.ids).sort().join(",");
          marked=marked.filter(k=>k!==key);
          if(args.done===(args.group?"no":"yes"))marked.push(key);
          return ok({runPluginOperation:{marked}});
        }
        if(args?.mode==="editionReview"){
          return ok({runPluginOperation:{rows:{"1":[{names:["Alex"],source:"StashDB",proof:["oshash","phash"]}]},
           metadata:{"1":{links:[],ids:[],title:"Test A",date:"2026-01-03",studio:"Studio Test",strong:true,details:"Test details"}},
           local:{"1":{updated_at:"v1",files:["7"],performers:[]}},failed:[],covers:{},comparison:{common:1,expected:1,verified:3,extra:0,url:args.url}}});
        }
        if(query.includes("findScene("))return ok({findScene:{id:"1",updated_at:"v1",title:"Existing",files:[{id:"7"}],performers:[]}});
        if(query.includes("sceneUpdate(")){window.saved=variables.i;return ok({sceneUpdate:{id:"1"}});}

        if(args?.mode!=="lookup")return {ok:true,json:async()=>({data:{}})};
        const cand=JSON.parse(args.cand);
        window.payload=cand;
        const result={pick:cand.pick,choices:[],movie:{title:"Orbite",studio:"Studio Alpha",sceneSource:true,scenes:[],duration:3600,synopsis:"Voyage spatial"}};
        return {ok:true,json:async()=>({data:{runPluginOperation:result}})};
      };
      render();
    }""")
    assert not page.locator('[data-act="edition-review"]').count()
    assert "39.99 %" in page.locator(".mv-weak").text_content()
    page.evaluate("""()=>{const {S,render}=demo;const x=S.look.get(S.cands[0].key).choices[0];x.score=.40;x.weak=true;render()}""")
    assert not page.locator(".mv-weak").count()
    assert "40 %" in page.locator(".mv-choices").first.inner_text()
    page.evaluate("""()=>{const {S,render}=demo;S.look.get(S.cands[0].key).choices[0].score=.3999;render()}""")
    page.on("pageerror", lambda e: print(str(e)))
    page.click("[data-mark=yes]")
    page.wait_for_selector("[data-open]",state="detached")
    page.click("[data-filter=manual]")
    assert not page.locator("[data-act=make]").count()
    assert page.locator("a[href$='?g=88']").count()==1
    page.click("[data-act=group-review][data-back=no]")
    page.wait_for_selector("[data-act=group-review][data-back=yes]")
    assert not page.locator("[data-act=make]").count()
    page.click("[data-act=group-review][data-back=yes]")
    page.wait_for_selector("[data-act=group-review]",state="detached")
    page.click("[data-filter=manual]")
    assert page.locator("[data-act=group-review]").count()==1
    page.click("[data-mark=no]")
    page.click("[data-open]")
    page.wait_for_selector("[data-act=scene-meta]")
    assert "90 %" in page.locator(".mv-probable").inner_text()
    page.click("[data-act=scene-meta]")
    assert "Titre" not in page.locator("dialog").inner_text()
    page.click("dialog [value=cancel]")
    assert not page.evaluate("window.saved")
    page.click("[data-act=scene-meta]")
    page.check("dialog input[value='0']")
    page.click("dialog [value=ok]")
    page.wait_for_function("() => !!window.saved")
    assert page.evaluate("window.saved")=={"id":"1","date":"2026-01-03"}
    assert not page.locator("[data-compare='0']").is_visible()
    page.click("[data-ignore='1']")
    page.click("[data-restore]")
    page.click("[data-compare='1']")
    page.wait_for_selector("[data-field=synopsis]")
    assert page.evaluate("payload.scenes[0].files[0].folder")=="Studio.Alpha.Orbite.2026"
    page.click("[data-create='1'][data-usepick$='|1']")
    page.wait_for_selector(".mv-sheet")
    assert page.evaluate("demo.S.sheet.kind")=="make" and not errors, errors
    browser.close()
    print("Scene metadata preview, ignore, restore and confirmation OK")
