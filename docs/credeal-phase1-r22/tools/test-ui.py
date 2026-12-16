"""python -X utf8 test-ui.py <kit-root>. Isolated HTML concept only."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, sys, os
base=Path(sys.argv[1]).resolve()
with sync_playwright() as pg:
 chrome=Path(os.environ.get('PROGRAMFILES','C:/Program Files'))/'Google/Chrome/Application/chrome.exe'
 b=pg.chromium.launch(executable_path=str(chrome) if chrome.exists() else None, headless=True,args=['--disable-background-networking','--disable-extensions'])
 page=b.new_page(viewport={'width':1440,'height':900},offline=True)
 page.set_default_timeout(1800)
 errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto((base/'TRENDS.html').as_uri())
 if errors:print(errors);raise Exception()
 def a(n):
  selector=('dialog ' if page.locator('dialog[open]').count() else '')+'[data-a="'+n+'"]:visible'
  page.locator(selector).first.click()
 def go(n):page.evaluate('n=>go(n)',n)
 def check():
  overflow=page.evaluate('''() => [document.documentElement,...document.querySelectorAll('.col,.scroll,.seg,.item,.toolbar,header,dialog,.panel,.foot,.hint,.preview')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(e=>[e.className,e.clientWidth,e.scrollWidth])''')
  assert not overflow,(w,big,overflow)
 def shot(n):
  if 'save' in sys.argv:
   page.screenshot(path=str(base/(n+'.png')))
 def apply():
  a('review')
  if page.locator('#ok').count():
   assert page.locator('[data-a="apply"]').is_disabled()
   page.check('#ok')
  a('apply')
  check()
  a('undo')
  assert page.evaluate('!S.record')
 def view(v):
  if w<1024 or w<1280 and v=='use':a('view:'+v)
  elif w<1280 and page.evaluate("S.view==='use'"):a('view:analysis')
 sizes=[1440,1280,1279,1093,1024,900,640,390,360,320]
 counts=dict(topic=0,use=0,monthlyPair=0,dailyHold=0,heldSample=0)
 lengths=page.evaluate("""() => {let ns=[];for (let id=0;id<8;id++)for (let cycle=0;cycle<3;cycle++)for(let role=0;role<2;role++)for(let adj=0;adj<=(id===0?1:0);adj++){Object.assign(S,{id,cycle,role,adj});if(!hold()&&!dailyWaiting())ns.push([...text()].length)}return ns}""")
 print('variants',len(lengths),'max',max(lengths))
 assert max(lengths)<=96
 for w in sizes:
  page.set_viewport_size({'width':w,'height':870})
  page.reload()
  for big in (0,1):
   if big:a('big')
   if w>=1280 and big:a('fold')
   for i in range(8):go('id:'+str(i));check();counts['topic']+=1
   go('id:4');view('use');check()
   assert not page.locator('.right [data-a="review"]').count()
   counts['heldSample']+=1
   go('id:0');a('adj:1')
   view('use');check()
   assert '40억 원' in page.inner_text('.preview')
   page.select_option('#job','0')
   a('cycle:1')
   a('role:1')
   apply();counts['use']+=1
   a('cycle:2')
   check()
   assert '1/2' in page.inner_text('.right')
   if not big and w==1440:shot('month')
   if big and w==390:shot('big')
   apply();counts['use']+=1
   a('pair');assert '2/2' in page.inner_text('.right');check();a('pair')
   counts['monthlyPair']+=1
   a('cycle:0');assert '오늘 새로' in page.inner_text('.right');a('review');check()
   assert page.evaluate('S.id===7');counts['dailyHold']+=1
   view('use');apply();counts['use']+=1
   for j in [1,2,3]:
    page.select_option('#job',str(j));check();apply();counts['use']+=1
   go('view:list')
   page.select_option('#area','2');a('filter:1')
   assert not page.evaluate('enabled()');a('reset');check()
   a('home');check();a('reset')
  print(w,'ok',flush=True)
 assert not errors,errors
 print(json.dumps(counts))
 b.close()
