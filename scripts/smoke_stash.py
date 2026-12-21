"""Run only inside the disposable, offline Stash test container."""
import hashlib,io,json,os,time,zipfile
import urllib.request as u
from pathlib import Path

assert os.environ.get("MT_DISPOSABLE") == "yes"
assert os.environ.get("STASH_CONFIG_FILE")=="/tmp/config.yml"
import json,urllib.request as u
def q(s,v=None):
 r=json.load(u.urlopen(u.Request('http://127.0.0.1:9999/graphql',json.dumps({'query':s,'variables':v or {}}).encode(),{'Content-Type':'application/json'})))
 if 'errors' in r:raise Exception(r['errors'])
 return r['data']

assert q('{findScenes{count} findGroups{count}}')=={'findScenes':{'count':0},'findGroups':{'count':0}}
def plugins():
 return q('{plugins{id version enabled}}')['plugins']
def catalog(name):
 return 'http://127.0.0.1:8811/'+name+'/index.yml'
def run(op,name,ident):
 url=catalog(name)
 if op!='uninstall':
  entries=q('query($s:String!){availablePackages(type:Plugin,source:$s){package_id version}}',{'s':url})
  print(entries,flush=True)
  assert entries['availablePackages'][0]['package_id']==ident
 job=q('mutation($s:String!){'+op+'Packages(type:Plugin,packages:[{id:"'+ident+'",sourceURL:$s}])}',{'s':url})[op+'Packages']
 for _ in range(90):
  j=q('query($id:ID!){findJob(input:{id:$id}){status error}}',{'id':job})['findJob']
  if j and j['status']=='FINISHED': break
  if j and j['status'] in ('FAILED','CANCELLED'):raise Exception(j)
  time.sleep(.3)
 else: raise TimeoutError(j)
 print(op,ident,j,plugins(),flush=True)
def verify():
 assert plugins()==[{'id':'MoviesToolkit','version':'2.2.0','enabled':True}]
 def operation(args):
  return q('mutation($a:Map!){runPluginOperation(plugin_id:"MoviesToolkit",args:$a)}',{'a':args})['runPluginOperation']
 ping=operation({'mode':'ping'})
 assert ping['version']=='2.2.0',ping
 print('ping',ping)
 assert operation({'mode':'mediaIndexer','action':'index'})=={'reviews':{},'available':False}
 js=u.urlopen('http://127.0.0.1:9999/plugin/MoviesToolkit/javascript').read()
 src=catalog('v2')
 info=json.load(u.urlopen(src))[0]
 raw=u.urlopen(src.replace('index.yml',info['path'])).read()
 assert hashlib.sha256(raw).hexdigest()==info['sha256']
 assert zipfile.ZipFile(io.BytesIO(raw)).read('MoviesToolkit/Movies.js') in js
 print('JS, digest and standalone mode OK',flush=True)
if __name__=='__main__':
 assert not plugins()
 run('install','v2','MoviesToolkit')
 verify()
 run('uninstall','v2','MoviesToolkit')
 assert not plugins()
 run('install','old','Movies')
 assert plugins()[0]['version']=='1.24.0'
 run('uninstall','old','Movies')
 assert not plugins()
 run('install','v2','MoviesToolkit')
 verify()
