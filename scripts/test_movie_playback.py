"""Exercise movie playback and Ember events in a synthetic Stash page."""

from pathlib import Path
from playwright.sync_api import sync_playwright


def main():
    source = Path(__file__).resolve().parents[1] / "plugins/Movies/Movies.js"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        page = browser.new_page()
        page.set_default_timeout(5500)
        errors = []
        page.on("pageerror", lambda e: errors.append(e.message))
        page.on("dialog", lambda d: (errors.append(d.message), d.dismiss()))
        page.route(
            "http://test.invalid/**",
            lambda r: r.fulfill(
                content_type="text/html",
                body="<main><div class='detail-body'></div><div id='VideoJsPlayer'></div></main>",
            ),
        )
        page.goto("http://test.invalid/groups/7")
        page.evaluate("""()=>{
          const row=(id,index)=>({id:String(id),title:'Title '+id,files:[{basename:'test.mkv',duration:30}],groups:[{group:{id:'7'},scene_index:index}]});
          const g={id:'7',name:'Demo',urls:[],scenes:[row(4,2),row(10,0),row(8,3),row(3,1),row(3,1)]};
          window.fetch=async()=>({ok:true,json:async()=>({data:{findGroup:g}})});
          window.PluginApi={register:{route:()=>{}},React:{useRef:()=>({current:null}),useEffect:()=>{},createElement:()=>null}};
          window.command=(action,id)=>dispatchEvent(new CustomEvent("movies:queue-command",{detail:{action,id,gid:'7'}}));
          window.queue=()=>JSON.parse(sessionStorage.getItem('moviesQueue'));
          window.plays=[];
          addEventListener('popstate',()=>{
            if(!location.pathname.startsWith('/scenes/'))return;
            const v=document.createElement('video');v.className='vjs-tech';
            v.preload='none';v.src='/scene/'+location.pathname.split('/')[2]+'/stream';
            Object.defineProperties(v,{readyState:{value:0},ended:{value:true}});
            v.play=async()=>{plays.push(location.pathname)};
            document.querySelector('#VideoJsPlayer').replaceChildren(v);
          });
        }""")
        page.add_script_tag(path=str(source))
        page.evaluate("command('start')")
        page.wait_for_function("queue()?.ids.join(',')==='3,4,8'")
        assert page.evaluate("queue().items.map(i=>i.index)") == [1, 2, 3]
        page.wait_for_function("plays.length===1")
        page.evaluate(
            "document.querySelector('video').dispatchEvent(new Event('ended'))"
        )
        page.wait_for_function("location.pathname==='/scenes/4'")
        page.evaluate("command('play','10')")
        assert page.evaluate("location.pathname") == "/scenes/4"
        page.evaluate("command('play','3')")
        page.locator("#mv-queue [data-a=next]").click()
        page.wait_for_function("location.pathname==='/scenes/4'")
        page.evaluate("command('play','8')")
        page.evaluate(
            "document.querySelector('video').dispatchEvent(new Event('ended'))"
        )
        assert page.evaluate("queue()") is None
        page.evaluate("command('start')")
        page.wait_for_function("!!queue()")
        page.evaluate("command('stop')")
        assert page.evaluate("queue()") is None
        assert not errors, errors
        print(
            "Queue order, duplicate and original exclusion, play, advance, selection, end, stop OK"
        )
        browser.close()


if __name__ == "__main__":
    main()
