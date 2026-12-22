"""Exercise the native Stash tab against synthetic GraphQL data in Chromium."""

import os
from pathlib import Path


def main(lang):
    from playwright.sync_api import sync_playwright

    plugin = Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.js"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page()
        page.set_default_timeout(5500)
        errors = []
        page.on("pageerror", lambda e: errors.append(e.message))
        page.route(
            "http://test.invalid/**",
            lambda route: route.fulfill(
                content_type="text/html",
                body='<div class="top-nav"><div class="navbar-collapse"><div class="navbar-nav"><a href="/groups"><span>Groupes</span></a></div></div><div class="navbar-buttons"></div></div><div id="app"></div>',
            ),
        )
        page.goto("http://test.invalid/movies?tab=full&split=5")
        page.evaluate("""()=>{
        const rows=Array.from({length:105},(_,i)=>({id:String(i+1),title:'Film '+i,organized:i%2===0,updated_at:'1',groups:[],tags:[{id:'keep'}],scene_markers:[],custom_fields:{},files:[{basename:'movie.mkv',duration:6500-i}]}));
        rows[0].scene_markers=[{id:'a'}];rows[6].scene_markers=[{id:'b'}];rows[4].scene_markers=[{id:'x'}];
        rows[3].tags.push({id:'t'});rows[2].files.push(rows[2].files[0]);
        window.saved=rows;window.calls=[];
        window.PluginApi={register:{route:(path,component)=>window.component=component},React:{useRef:()=>({current:document.getElementById("app")}),useEffect:fn=>fn(),createElement:()=>null}};
        window.fetch=async (url,options)=>{
          const {query,variables:v}=JSON.parse(options.body);
          let data={};
          if(v.a?.action==="open")window.openedId=v.a.scene;
          if(v.a?.action==='identify')window.confirmed=v.a.scene;
          if(v.a?.action==='refresh')window.refreshRequest=JSON.parse(v.a.request);
          if(v.a?.action==='movies')window.movieRequest=JSON.parse(v.a.request);
          if(query.includes("runPluginOperation"))data.runPluginOperation=v.a.action==='identify'?{identified:true}:v.a.action==='index'?{reviews:{...(window.confirmed?{[window.confirmed]:{identifiedOnly:true}}:{}),1:{expected:1,saved:['a'],conflicts:0,split:{state:'done',count:1}},7:{expected:1,saved:[],validated:1,conflicts:0},5:{expected:2,saved:['x'],conflicts:0}}}:v.a.action==='inspect'?{titles:[{source:"Stash",title:"Film"}],sets:[],duration:125,identity:'test',review:v.a.scene==="5"?{film:"Film",version:"hash",cuts:[{title:"Saved",start:2,end:59,checked:true},{title:"Second",start:65,end:123}]}:null}:v.a.action==='movies'?{films:[{title:"Film",source:"TPDB",ticket:"film",duration:125}]}:v.a.action==='scenes'?{ticket:"series",notes:[],groups:[60,65].map((duration,i)=>({number:i+1,options:[{title:"Film Scene "+(i+1),duration,linked:v.a.scene!=="5"||i===1,sources:["TPDB"],performers:[]}]}))}:v.a.action==='refresh'?{ready:true}:v.a.action==='prepare'?{ready:JSON.parse(v.a.request).rows[1].start===60}:{html:'<h1>Review</h1>'};
          if(v.a?.action==="index")data.runPluginOperation.queue={ids:["2"],state:"active",results:{}};
          if(v.a?.action?.startsWith("queue"))data.runPluginOperation={queue:{ids:["2"],state:"active",paused:v.a.action==="queuePause",results:{}}};
          if(v.a?.mode==="ping")data.runPluginOperation={ok:true,python:"3.12",version:"2.2.0",splitter:false};
          if(v.a?.action==="index"&&window.noAdapter)data.runPluginOperation={available:false,reviews:{}};
          if(query.includes('findTags'))data.findTags={tags:[{id:'t',name:'Film complet',aliases:['Feature']}]};
          if(query.includes('findTag('))data.findTag={id:'t',name:'Film complet'};
          if(query.includes("findScenes"))data.findScenes={count:rows.length,scenes:v.ids?rows.filter(r=>v.ids.includes(r.id)):rows.slice((v.page-1)*100,v.page*100)};
          if(query.includes("bulkSceneUpdate")){
            const {ids,tag_ids}=v.i;window.calls.push(tag_ids.mode);
            for(const r of rows.filter(x=>ids.includes(x.id))){r.updated_at+='x';r.tags=tag_ids.mode==='ADD'?[...r.tags,{id:'t'}]:r.tags.filter(x=>x.id!=='t')}
            data.bulkSceneUpdate=ids.map(id=>({id}));
          }
          return {ok:true,json:async()=>({data:structuredClone(data)})}
        }
        }""")
        if lang=="fr":
            page.evaluate("localStorage.setItem('movies.ui.language','fr')")
        def label(en,fr):
            return fr if lang=="fr" else en
        page.add_script_tag(path=str(plugin))
        page.evaluate("()=>window.component()")

        page.frame_locator("iframe").locator("h1").wait_for()
        assert page.evaluate("window.openedId")=="5"
        page.locator("dialog > button").click()

        def click(a):
            page.locator('[data-fi="' + a + '"]').first.click()

        page.wait_for_selector('[data-fi="scan"]')
        page.locator(".mv-film-nav").wait_for()
        assert page.locator(".mv-film-nav").count() == 1
        page.wait_for_function("""()=>document.querySelector('.top-nav a[href="/groups"]').textContent==='Films'""",timeout=4000)
        assert page.locator(".navbar-buttons .mv-film-nav a").get_attribute("aria-label")=="Movies Toolkit"
        page.locator("[data-mv-check]").wait_for()
        assert "Python 3.12" in page.locator("[data-mv-check]").inner_text()
        page.click("[data-act=setup-done]")
        assert page.locator("[data-mv-check]").count()==0
        # Use generated landscape thumbnails, never production screenshots.
        def poster(route):
            n=int(route.request.url.split("/")[-2])
            a,b=[("#594786","#f8ba80"),("#126a76","#b1dec5"),("#953e3e","#ffbc70"),("#263b76","#84b4d3")][n%4]
            route.fulfill(content_type="image/svg+xml",body=f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">
            <linearGradient id="g" x2="0" y2="1"><stop stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient>
            <rect width="320" height="200" fill="url(#g)"/><circle cx="{70+n%5*40}" cy="87" r="37" fill="#fff3d2"/>
            <path d="M0 160L{50+n%3*48} 65L180 135L260 80L320 130V200H0" fill="{a}"/>
            <path d="M0 110L120 168L{200+n%4*27} 100L320 82V200H0" fill="#121529" opacity=".75"/></svg>''')
        page.route("**/scene/*/screenshot",poster)
        if os.getenv("MT_EMBER"):
            page.add_style_tag(path=str(Path(os.environ["MT_EMBER"])/"Ember.css"))
            page.add_style_tag(content="body{font-family:Arial;margin:0}.top-nav{display:none}")
        page.evaluate("""()=>{
          saved.forEach((r,i)=>Object.assign(r,{title:['Dawn','Beyond the Ridge','Signal','Northbound','Moonlight','Red Valley','Echoes','The Crossing','Wild Coast','Meridian','Blue Hour'][i]||'Film '+i,studio:{name:['Atlas','Aurora Films','Studio West'][i%3]},date:'2021-02-11',urls:[],stash_ids:[],performers:[{name:'Alex Doe'}]}));
          saved[9].groups=[{group:{id:'4'}}];
          saved[10].stash_ids=[{endpoint:'https://stashdb.org/graphql',stash_id:'example'}];
          window.origFetch=fetch;
          window.fetch=async (url,o)=>JSON.parse(o.body).variables?.a?.mode==='lookup'?{ok:true,json:async()=>({data:{runPluginOperation:{choices:[{title:'Example',studio:'Studio West',score:0.67,src:'TPDB'}]}}})}:JSON.parse(o.body).variables?.a?.mode==='editionReview'?{ok:true,json:async()=>({data:{runPluginOperation:{rows:{11:[{title:"Example - Scene 4",kind:"PHASH",source:"StashDB"}]}}}})}:origFetch(url,o)
        }""")
        click("scan")
        page.wait_for_selector(".v3-list")
        def shot(name):
            if lang=="fr" and os.getenv("MT_SHOTS"):
                page.screenshot(path=str(Path(os.environ["MT_SHOTS"])/(name+".png")))
        page.set_viewport_size({"width":1366,"height":960})
        shot("toolkit3-pc")
        page.click("[data-v3=quick]")
        page.keyboard.press("j")
        assert page.locator(".v3-list [aria-current=true]").get_attribute("data-id")=="3"
        page.keyboard.press("k")
        page.keyboard.press("Escape")
        page.evaluate("saved[10].files[0].duration=1295")
        page.click("[data-v3=clips]")
        page.click("[data-v3=read]")
        page.wait_for_selector(".v3-list")
        assert page.locator(".v3-list [aria-current=true]").get_attribute("data-id")=="11"
        assert not page.locator(".v3-list [data-id='10']").count()
        assert page.locator(".v3-list button").count()==1
        page.click("[data-v3=cast]")
        assert page.locator(".v3-list button").count()==30
        page.click("[data-v3=cast]")
        page.click("[data-v3=proof]")
        page.get_by_text("Example - Scene 4",exact=True).wait_for()
        assert page.locator("[data-title-hint]").input_value()=="Example"
        page.click("[data-v3=editions]")
        page.get_by_text("Example",exact=True).wait_for()
        shot("toolkit3-extraits")
        page.click("[data-v3=films]")
        page.click("[data-view=active]")
        assert page.locator(".v3-detail [data-fi=review]").is_visible()
        page.click("[data-view=new]")
        page.set_viewport_size({"width":390,"height":844})
        assert page.evaluate("document.documentElement.scrollWidth<=390")
        shot("toolkit3-mobile")
        page.locator(".v3-list button").first.click()
        assert page.locator(".v3-detail").is_visible()
        assert page.evaluate("document.documentElement.scrollWidth<=390")
        shot("toolkit3-detail")
        page.click("[data-v3=back]")
        assert not page.evaluate("window.calls.length")
        page.set_viewport_size({"width":1280,"height":720})
        page.click("[data-v3=batch]")
        page.evaluate("""()=>{window.fetch=origFetch;saved.forEach((r,i)=>{r.title="Film "+i;r.groups=[];r.files[0].duration=6500-i})}""")
        page.evaluate("window.noAdapter=true")
        click("scan")
        page.wait_for_selector(".mv-film-row")
        assert not page.locator("[data-fi=prepare],[data-fi=review]").count()
        assert page.locator("[data-go*=mvchapters]").count()>0
        assert page.locator(".mv-films [data-tab=find]").is_visible()
        assert "105 " in page.locator("[data-film-list]").inner_text()
        page.evaluate("window.noAdapter=false")
        click("scan")
        page.wait_for_selector("[data-fi=prepare]")
        page.wait_for_selector(".mv-film-row")
        assert page.locator(".mv-film-row").count() == 30
        click("queuePause")
        page.wait_for_selector("[data-fi=queueResume]")
        click("queueResume")
        page.wait_for_selector("[data-fi=queuePause]")
        click("queueStatus")
        def view(name):
            page.locator('[data-view="'+name+'"]').click()
        def total(count):
            assert str(count)+label(" results"," résultats") in page.locator("[data-film-list]").inner_text()
        def choose_edition():
            option = page.locator("dialog [data-films] button")
            option.wait_for()
            assert label("Choose an edition", "Choisis une") in page.inner_text("dialog [data-info]")
            assert page.locator("[data-confirm-film]").is_hidden()
            assert not page.locator(".ms-track").count()
            option.click()
            page.locator(".ms-track").first.wait_for()
            assert option.get_attribute("aria-pressed") == "true"

        total(102)
        assert not page.locator('[data-fi="review"]').count()
        click("prepare")
        choose_edition()
        page.locator("[data-confirm-film]").wait_for()
        page.locator("[data-cancel]").click()
        total(102)
        click("prepare")
        choose_edition()
        page.locator("[data-confirm-film]").click()
        page.wait_for_function("!!window.confirmed")
        total(101)
        click("scan")
        page.wait_for_selector(".mv-film-row")
        total(101)
        view("active")
        total(3)
        assert label("Metadata needed","Métadonnées à compléter") in page.locator("[data-film-list]").inner_text()
        assert label("Ready to split","Prêt à découper") in page.locator("[data-film-list]").inner_text()
        assert label("1/2 validated","1/2 validées") in page.locator("[data-film-list]").inner_text()
        page.locator('[data-fi="refresh"][data-id="5"]').click()
        choose_edition()
        targets = page.locator('select[aria-label^="' + label("Segment for","Segment pour") + '"]')
        targets.first.wait_for()
        assert targets.first.input_value()=="-1" and targets.last.input_value()=="1"
        assert page.locator("[data-source]").is_hidden()
        assert page.locator("[data-cuts]").is_hidden()
        targets.first.select_option("1")
        assert page.locator("[data-open]").is_disabled()
        targets.first.select_option("-1")
        page.once("dialog", lambda dialog: dialog.dismiss())
        page.locator("[data-open]").click()
        assert not page.evaluate("window.refreshRequest")
        page.once("dialog", lambda dialog: dialog.accept())
        page.locator("[data-open]").click()
        page.frame_locator("iframe").locator("h1").wait_for()
        payload = page.evaluate("refreshRequest")
        assert payload["targets"] == [1] and payload["choices"] == [None,0] and "rows" not in payload
        page.get_by_text(label("Back to movies","Retour aux films")).click()
        view("new")
        click("prepare")
        choose_edition()
        page.locator(".ms-track").first.wait_for(timeout=5000)
        assert page.locator(".ms-track").count()==2
        page.locator("[data-year]").fill("2018")
        page.locator("[data-studio]").fill("Example")
        page.locator("[data-search]").click()
        choose_edition()
        page.locator(".ms-track").first.wait_for(timeout=5000)
        assert page.evaluate("movieRequest.year==='2018' && movieRequest.studio==='Example' && movieRequest.text==='Film'")
        page.locator("[data-link]").click()
        assert page.locator("[data-year]").is_hidden()
        page.locator("[data-url]").fill("https://theporndb.net/movies/example")
        page.locator("[data-url]").press("Enter")
        page.locator(".ms-track").first.wait_for(timeout=5000)
        assert page.evaluate("movieRequest.url.endsWith('/example') && !movieRequest.text && !movieRequest.year")
        assert page.locator("[data-open]").is_enabled()
        assert page.locator("[data-source]").input_value()=="estimate"
        page.locator("[data-open]").click()
        page.frame_locator("iframe").locator("h1").wait_for(timeout=5000)
        page.get_by_text(label("Back to movies","Retour aux films")).click()
        view("new")
        click("prepare")
        choose_edition()
        page.locator(".ms-track").first.wait_for(timeout=5000)
        page.locator("[data-source]").select_option("manual")
        page.locator("[data-cuts]").fill("0 Intro\\n00:01:00 Suite".replace("\\n","\n"))
        page.locator("[data-open]").click()
        page.frame_locator("iframe").locator("h1").wait_for(timeout=5000)
        page.get_by_text(label("Back to movies","Retour aux films")).click()
        view("done")
        total(1)
        assert label("Done","Terminé") in page.locator("[data-film-list]").inner_text()
        click("review")
        page.frame_locator("iframe").locator("h1").wait_for()
        page.get_by_text(label("Back to movies","Retour aux films")).click()
        view("all")
        total(105)
        click("all")
        page.locator('[data-mi="tag"]').fill("Feature")
        click("preview")
        assert page.locator(".mv-films ol li").count() == 103
        assert not page.evaluate("calls")
        click("apply")
        click("undo")
        click("apply")
        page.wait_for_function("calls.length===6")
        assert page.evaluate(
            "saved.every(x=>x.tags[0].id==='keep')&&saved.filter(x=>x.tags.length>1).length===1"
        )
        page.locator('[data-mi="pending"]').check()
        assert label("52 results","52 résultats") in page.locator("[data-film-list]").inner_text()
        page.set_viewport_size({"width": 390, "height": 900})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert not errors, errors
        print(
            "Navbar, route, 105 rows, deep review, 103 changes + undo, filters and mobile OK"
        )
        browser.close()


if __name__ == "__main__":
    main("en")
    main("fr")
