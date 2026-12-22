"""Exercise the real group screen and pass its job to the Python merger offline."""
import runpy
from pathlib import Path
from unittest.mock import Mock
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
backend = runpy.run_path(str(root / "plugins/Movies/Movies.py"))
js = (root / "plugins/Movies/Movies.js").read_text(encoding="utf8").replace(
    "if(hasPage)setTimeout(filmNav,0);", "window.demo={S,render,jobFor,groupCand,matches,castClues};")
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
        window.fetch=async()=>({ok:true,json:async()=>({data:{runPluginOperation:{ok:true,splitter:true,version:"2.2.0"}}})});
    }""")
    page.evaluate("localStorage.setItem('movies.ui.language','fr')")
    page.add_script_tag(content=js)
    preview=page.evaluate("""()=>demo.castClues({known:1,available:true,pairs:[{unique:true,seconds:2748,people:["Lisa Ann"],delta:0.42,title:"Chapter 4",local:"12",studio:"Demo",sameStudio:true}],matches:[
       {name:'Lisa Ann',via:'alias',local:['12'],scenes:[{title:'Chapter 4 <test>',duration:1200}]}]})""")
    assert "0.42 s" in preview and "Lisa Ann" in preview and "/scenes/12" in preview and "Chapter 4 &lt;test&gt;" in preview

    page.evaluate("""()=>{
      window.mount();
      const {S,render,jobFor,groupCand}=demo;
      const g={id:"12",name:"Orbite",tags:[],urls:["https://theporndb.net/movies/orbite"],scenes:[],director:"Alex"};
      S.tab="movies"; S.groups=[g]; S.gopen=g.id; S.cands=[]; S.scenes=[];
      S.setup={scrapers:[],stashdb:true,tpdbKey:true}; S.server={splitter:true,checked:true,ok:true,version:"2.2.0"};
      S.look.set("g:12",{state:"ok",scraped:{name:"Orbite",date:"2001-02-03",studio:{name:"Alpha",stored_id:"1"}},
        movie:{title:"Orbite",date:"2020-04-04",studio:"Beta",studio_id:"2",scenes:[],director:"Lou"}});
      window.job=()=>jobFor(groupCand(g),"fill");
      window.fetch=async(u,o)=>{
        const args=JSON.parse(o.body).variables.a;
        if(args?.mode==="mediaIndexer"){
          (window.splitCalls??=[]).push([args.action,args.scene]);
          if(args.action==="inspect" && JSON.parse(args.request).catalogTicket==="catalog" && !window.hasCuts){
            const groups=[1207,899,1401,1334,134,1134].map((duration,i)=>({number:i+1,options:[{title:"Chapter "+(i+1),sources:["TPDB"],studio:"Alpha",performers:["Artist"],duration,linked:true}]}));
            return {ok:true,json:async()=>({data:{runPluginOperation:{titles:[{title:"Orbite"}],sets:[],duration:7059,identity:"x",linkedCatalog:{film:{title:"Orbite",ticket:"film"},catalog:{groups,notes:[],ticket:"tracks"}}}}})};
          }
          const result=args.action==="inspect"?{titles:[{source:"Stash",title:"Orbite"}],sets:[],identity:"x",duration:7059,review:window.hasCuts?{cuts:[{},{}]}:null}:{html:"<h1>Review</h1>"};
          return {ok:true,json:async()=>({data:{runPluginOperation:result}})};
        }
        if(args?.mode==="checkAssociations"){
          const cmd=JSON.parse(args.command);
          window.proofAction=cmd.action;
          const result={film:"Orbite",token:"test",count:1,rows:[{id:"8",slot:1,title:"Orbite",remote:"Chapitre 2",duration:1234,
            seconds:1235,cast:["Camille"],people:["Alex"],number:2,proof:["phash","oshash"],fromSlots:[1],state:"fix",fields:["stash_ids","urls"]}]};
          return {ok:true,json:async()=>({data:{runPluginOperation:result}})};
        }
        if(args?.mode==="reconcile"){
          const cmd=JSON.parse(args.command);
          window.lastAction=cmd.action;
          const result={film:"Orbite",duration:4500,token:"ok",linked:0,full:[],unplaced:[{id:"19",seconds:7059,catalogTicket:"catalog"},{id:"20",seconds:60}],rows:[
            {number:1,title:"Orbite",seconds:1234,hits:[{id:"8",title:"Orbite",seconds:1234,exact:true}],occupied:[],canLink:true}]};
          return {ok:true,json:async()=>({data:{runPluginOperation:result}})};
        }
        if(args?.mode!=="lookup")return {ok:true,json:async()=>({data:{}})};
        const cand=JSON.parse(args.cand);
        const result=cand.links.length?{scraped:{name:"Orbite",date:"2004-01-02",synopsis:"Voyage spatial",back_image:"data:image/png;base64,AAAA",front_image:"data:image/png;base64,AAAA"}}:
            {choices:[{title:"Orbite",date:"2004",src:"adm",url:"https://www.adultdvdmarketplace.com/dvd_view_12345.html",score:0.87}]};
        return {ok:true,json:async()=>({data:{runPluginOperation:result}})};
      };
      render();
    }""")
    assert not page.locator('[data-field=director],[data-field=name]').count()
    page.click("[data-search='1'][data-edition]")
    page.click("[data-compare='0']")
    page.click("[data-field=date][data-source=extra]")
    page.click("[data-field=studio_name][data-source=movie]")
    page.click("[data-field=front_image][data-source=extra]")
    assert page.locator("[data-field=date][aria-pressed=true]").inner_text().endswith("2004-01-02")
    page.click("[data-field=back_image][data-source=extra]")
    page.click("[data-field=synopsis][data-source=extra]")
    page.click(".mv-recap summary")
    assert "Voyage spatial" in page.inner_text(".mv-recap") and "Verso" in page.inner_text(".mv-recap")
    job = page.evaluate("job()")
    assert job["supplement"]["scraped"]["front_image"] == "1"
    st = Mock()
    st.scrape_group.return_value = {"name":"Orbite","front_image":"art","back_image":"back","date":"1999"}
    restored = backend["restore_extra_art"](st,job)
    d = backend["edition_details"](restored, job["look"], [])
    assert (d["date"],d["studio_id"],d["studio_name"],d["front_image"]) == ("2004-01-02","2","Beta","art")
    assert not d["urls"]
    assert d["synopsis"] == "Voyage spatial" and d["back_image"] == "back"
    changes, _ = backend["gap_fill"]({"front_image_path":"existing","synopsis":"local"}, d)
    assert "front_image" not in changes and "synopsis" not in changes and changes["back_image"] == "back"
    for fields in ({"tag_ids":"movie"},{"director":"extra"}):
        try:
            backend["edition_details"](dict(job,fields=fields), job["look"], [])
        except ValueError:
            continue
        raise AssertionError(fields)
    page.set_viewport_size({"width":375,"height":820})
    assert page.locator(".mv-compare").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    page.click("[data-reset='1'][data-edition]")
    assert page.evaluate("job().fields") == {}
    page.click("[data-match='12']")
    page.once("dialog",lambda dialog:dialog.dismiss())
    page.click("[data-slot='1']")
    assert page.evaluate("window.lastAction")=="preview"
    assert page.locator(".mv-match").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    split=page.locator("[data-split-file]")
    assert split.count()==1 and split.get_attribute("data-split-file")=="19"
    split.click()
    assert page.locator(".ms-track").count()==6
    assert "Chapter 6" in page.locator(".ms-track").last.inner_text()
    assert "Artist" in page.locator(".ms-track").first.inner_text()
    assert page.locator("dialog select[data-source]").input_value()=="estimate"
    assert "01:41:49" in page.locator("[data-summary]").inner_text()
    page.click("[data-cancel]")
    page.evaluate("window.hasCuts=true")
    split.click()
    page.frame_locator("iframe").locator("h1").wait_for()
    assert page.evaluate("window.splitCalls")==[["inspect","19"],["inspect","19"],["open","19"]]
    page.locator("dialog > button").click()
    page.evaluate("demo.S.server.splitter=false;demo.render()")
    assert split.count()==0
    page.click("[data-proof='12'][data-mode=preview]")
    page.locator("[data-proof='12'][data-mode=apply]").wait_for()
    assert "pHash + OSHash" in page.inner_text(".mv-proof")
    assert "Camille" in page.inner_text(".mv-proofpair")
    assert page.locator(".mv-proofpair").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    page.once("dialog",lambda dialog:dialog.dismiss())
    page.click("[data-proof='12'][data-mode=apply]")
    assert page.evaluate("window.proofAction")=="preview"
    page.set_viewport_size({"width":1280,"height":920})
    assert page.locator(".mv-proofpair").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    # A numbered long file must stay accessible without a TPDB scene list.
    page.evaluate("""()=>{
      const {S,render,matches}=demo;
      const g=S.groups[0];
      Object.assign(g,{date:"2005-09-26",studio:{id:"1",name:"Beta"},duration:7400,
        scenes:[{id:"42",title:"Orbite - Scene 10",files:[{duration:7748,basename:"Orbite.mp4"}],
        groups:[{group:{id:g.id},scene_index:10}],performers:[],stash_ids:[],urls:[]}]});
      matches.set(g.id,{data:{rows:[],full:[],unplaced:[],message:"No list"}});
      S.server.splitter=true;
      window.fetch=async(u,o)=>{
        const a=JSON.parse(o.body).variables.a;
        const info={titles:[{title:"Orbite - Scene 10",source:"Fichier"}],duration:7748,
          sets:[{source:"Chapitres intégrés",rows:Array(67).fill({})}],identity:"sample"};
        window.actions??=[];window.actions.push([a.action,a.scene]);
        if(a.action==="movies"){
          const req=JSON.parse(a.request);
          window.actualQuery=req.url||req.text;
          const film={title:"Orbite",source:"TPDB",ticket:"film",duration:7400,score:91,
            reasons:["title","year","studio","near_duration"],warnings:["different_cast"]};
          info.films=req.url?[film]:[film,{...film,score:30,warnings:["title_only"]}];
        }
        if(a.action==="scenes"){ info.groups=[];info.notes=[] }
        return {ok:true,json:async()=>({data:{runPluginOperation:info}})};
      };
      render()
    }""")
    page.set_viewport_size({"width":390,"height":844})
    assert split.count()==1 and split.get_attribute("data-split-file")=="42"
    assert "Position dans le groupe 10" in page.inner_text(".mv-split-start")
    assert page.locator(".mv-film-actions").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
    split.click()
    assert page.input_value("dialog [data-name]")=="Orbite"
    assert page.input_value("dialog [data-year]")=="2005"
    assert page.input_value("dialog [data-studio]")=="Beta"
    assert "67 segments" in page.inner_text("dialog select[data-source]")
    assert page.is_enabled("dialog [data-open]")
    assert page.evaluate("window.actions")==[["inspect","42"]]
    page.click("dialog [data-search]")
    first=page.locator("[data-films] button").first
    assert "91/100" in first.inner_text() and "Durée proche" in first.inner_text()
    assert "À vérifier · Distribution différente" in first.inner_text()
    assert "Titre seul" in page.locator("[data-films] button").last.inner_text()
    assert page.evaluate("window.actions.map(x=>x[0])")==["inspect","movies"]
    first.click()
    assert page.evaluate("window.actions.at(-1)[0]")=="scenes"
    page.click("dialog [data-link]")
    for ref in ("tpdb:123","123","studio-orbite","https://theporndb.net/movies/studio-orbite"):
        page.fill("dialog [data-url]",ref)
        page.click("dialog [data-search]")
        page.locator("[data-films] button[aria-pressed=true]").wait_for()
        assert page.evaluate("window.actualQuery")==ref
        assert page.evaluate("window.actions.slice(-2).map(x=>x[0])")==["movies","scenes"]
    page.click("[data-cancel]")
    page.select_option("[data-movies-language]", "en")
    split.click()
    page.click("dialog [data-search]")
    assert "Match score 91/100" in first.inner_text()
    assert "Similar duration" in first.inner_text() and "Check " in first.inner_text()
    assert "Different cast" in first.inner_text()
    assert page.evaluate("window.actions.at(-1)[0]")=="movies"
    page.click("[data-cancel]")
    page.evaluate("demo.S.groups[0].urls=[];demo.render()")
    assert split.count()==1
    page.evaluate("demo.S.groups[0].scenes[0].files[0].duration=750;demo.render()")
    assert split.count()==0
    assert not errors, errors
    browser.close()
    print("OK: search, comparison, protected fields, job, art, studio ID, invalid fields, mobile, reset")
