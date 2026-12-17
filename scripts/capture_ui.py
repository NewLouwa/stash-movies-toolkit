"""Render the production views against synthetic, offline fixtures."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
out = root / "docs" / "images"
out.mkdir(parents=True, exist_ok=True)
js = (root / "plugins/Movies/Movies.js").read_text(encoding="utf-8")
# Expose the private state to this in-memory script only.
js = js.replace("if(hasPage)setTimeout(filmNav,0);",
                "window.demo={S,FI,render,fullRow,reviewedRows,auditUI,filmNav,setPref};")
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1240, "height": 930})
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/*", lambda r: r.fulfill(content_type="text/html", body="""
    <style>*{box-sizing:border-box}body{margin:0;background:#1f2b34;color:#f2f6f9;font:16px/1.5 system-ui}
    a{color:#86cfff}button,input,select{font:inherit} .top-nav{display:none}</style>
    <div class="top-nav"><div class="navbar-collapse"><div class="navbar-nav"></div></div>
    <div class="navbar-buttons"></div></div><div id="app"></div>""") if r.request.is_navigation_request() else r.abort())
    page.goto("http://demo.invalid/movies?tab=full")
    page.evaluate("""()=>{
      window.PluginApi={register:{route:(path,f)=>window.mount=f},React:{
        useRef:()=>({current:document.querySelector('#app')}),useEffect:f=>f(),createElement:()=>null}};
      window.fetch=async()=>({ok:true,json:async()=>({data:{}})});
    }""")
    page.add_script_tag(content=js)
    page.evaluate("""()=>{
      window.mount();
      const {S,FI,render,fullRow}=demo;
      const titles=['La traversée du lac','Orbite 2','Les couleurs du vent','Le dernier quai','Le phare de verre','Les saisons du jardin'];
      const films=titles.map((title,i)=>({id:String(i+1),title,files:[{basename:title+' (2020).mp4',duration:6280-i*282}],
        tags:[],studio:{name:'Atelier Bleu'},groups:[{group:{id:String(i+1)},scene_index:1}],
        scene_markers:[],custom_fields:{},performers:[{name:'Camille Exemple'}],organized:i===2,urls:[]}));
      FI.rows=films.map((s,i)=>fullRow(s,i===0||i===2?{[s.id]:{expected:6,validated:i===0?4:6,saved:[]}}:{}));
      FI.status=()=>localStorage.getItem('movies.ui.language')==='fr'?'6 fiches lues · 2 revues Movie Splitter':'6 entries read · 2 Movie Splitter reviews';
      S.groups=films.map((s,i)=>({id:s.id,name:s.title,scenes:[s],date:i===0?'2024-06-05':'2020-06-05',
        studio:{id:'1',name:i===0?'Éditions du Lac':'Atelier Bleu'},tags:[],urls:['https://example.invalid/films/'+s.id],duration:s.files[0].duration,
        director:'Camille Exemple',synopsis:i%2?'':'Voyage documentaire',front_image_path:null,back_image_path:null}));
      S.fold.paths=[];S.fold.folders=titles.map(t=>'/Cinéma/'+t);
      S.server={checked:true,ok:true,version:'1.24.0'};S.setup={scrapers:[],stashdb:true,tpdbKey:true};
      S.cands=[];S.scenes=films;S.readAt=Date.now();S.gfilter="gaps";
      render();
    }""")
    language = "[data-movies-language]"
    assert page.locator(language).input_value()=="en"
    assert page.locator(".mv-tabs").inner_text().find("Identify")>=0
    def switch(value):
        page.select_option(language,value)
        assert page.locator(".mv").get_attribute("lang")==value
        assert page.evaluate("localStorage.getItem('movies.ui.language')")==value
    def shot(name):
        switch("fr")
        directory=root/"fr"/"docs"/"images"
        directory.mkdir(parents=True,exist_ok=True)
        page.locator(".mv").screenshot(path=str(directory/(name+".png")),animations="disabled")
        switch("en")
        page.locator(".mv").screenshot(path=str(out / (name+".png")),animations="disabled")
    def tab(name):
        page.evaluate("n=>{demo.S.tab=n; demo.render()}",name)
    page.click('[data-view=all]')
    shot("films")
    page.click('[data-view=new]')
    assert page.locator(".mv-film-row").count()>0
    page.locator("[data-film]").first.check()
    switch("fr")
    assert page.locator("[data-film]").first.is_checked()
    assert "Identifier" in page.locator(".mv-tabs").inner_text()
    switch("en")
    assert page.locator("[data-film]").first.is_checked()
    assert page.locator(".mv-batch").is_visible()
    for place, count in [("menu",1),("bar",1),("off",0),("menu",1)]:
        page.evaluate("v=>{demo.setPref('toolkitPlace',v);demo.filmNav();demo.filmNav()}",place)
        assert page.locator(".mv-film-nav").count()==count
    tab("folder")
    shot("dossiers")
    tab("movies")
    shot("completer")
    tab("audit")
    assert page.locator("[data-audit-row]").count()==1
    page.locator('[data-act="audit-open"]').click()
    shot("audit")
    switch("fr")
    page.locator('[data-act="audit-verify"]').click()
    switch("en")
    assert page.locator("[data-audit-row]").count()==0
    switch("fr")
    assert page.locator("[data-audit-row]").count()==0
    page.locator('[data-act="audit-filter"][data-id="gaps"]').click()
    assert page.locator("[data-audit-row]").count()==6
    page.locator('[data-act="audit-filter"][data-id="verified"]').click()
    assert page.locator("[data-audit-row]").count()==1
    page.evaluate("()=>{demo.S.groups[0].date='2025-01-01';demo.render()}")
    assert page.locator("[data-audit-row]").count()==0
    page.locator('[data-act="audit-filter"][data-id="active"]').click()
    page.evaluate("""()=>{
      const groups=structuredClone(demo.S.groups);
      window.fetch=async (url,options)=>{
        const {query,variables}=JSON.parse(options.body);
        const data={};
        if(query.includes("runPluginOperation")){
          const cmd=JSON.parse(variables.a.command);
          if(cmd.token){
            if(cmd.token!=="preview")throw Error("Missing preview");
            groups[0].studio={id:"2",name:"Atelier Bleu"};
            Object.assign(groups[0],{date:cmd.patch.date});
            data.runPluginOperation={ok:true};
          }else data.runPluginOperation={token:"preview",before:groups[0],patch:cmd.patch};
        }
        if(query.includes("findGroups"))data.findGroups={groups};
        if(query.includes("findScenes"))data.findScenes={scenes:[]};
        return {ok:true,json:async()=>({data})};
      };
    }""")
    page.locator('[data-act="audit-open"]').click()
    page.locator('[data-act="audit-edit"]').click()
    page.locator('[name="date"]').fill("2020-06-05")
    page.locator('[name="studio_id"]').fill("2")
    page.once("dialog", lambda dialog: dialog.accept())
    page.get_by_text("Voir les changements").click()
    page.locator(".mv-msg").filter(has_text="Correction enregistrée").wait_for(timeout=4000)
    assert "Identification sans alerte active" in page.locator(".mv-msg").inner_text()
    assert page.locator("[data-audit-row]").count()==0
    page.locator('[data-act="audit-filter"][data-id="gaps"]').click()
    assert page.locator("[data-audit-row]").count()==6
    page.set_viewport_size({"width":390,"height":830})
    for name in ("full","folder","movies","audit"):
        tab(name)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"),name
    assert not errors,errors
    browser.close()
    print("Offline views, navbar, filters, audit decisions and mobile OK")
