"""Isolated 21px synthetic fixture. No remote requests or application initialization."""
from pathlib import Path
import hashlib,json,sys,shutil
from playwright.sync_api import sync_playwright
repo=Path(sys.argv[1] if len(sys.argv)>1 else '.')
src=(repo/'src/app/globals.css').read_text(encoding='utf8')
if hashlib.sha256(src.encode()).hexdigest()!='536bfd42d67d479c8b84c9aed5c88ea16ad79ccc6a24ddb857548a7d8d3590ab':
    raise ValueError('Review changed CSS before replay.')
sample=json.loads(Path(__file__).with_name('copy.json').read_text(encoding='utf-8-sig'))['compact']
lines=src.splitlines()
css=lambda start,end:'\n'.join(lines[start-1:end])
# Approximate utility classes and the relevant split-sentence markup.
shared="""
*{box-sizing:border-box}
body{margin:0;font-family:'Malgun Gothic',sans-serif}
section{padding:0 25px}
.monthly-stat-bar-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 8px;font-size:var(--text-sm);line-height:1.4}
.grp{display:flex;align-items:center;gap:6px;min-width:0}
.monthly-stat-bar-label{font-weight:700;white-space:nowrap;word-break:keep-all}
.monthly-stat-bar-badge{white-space:nowrap;border:1px solid;padding:2px 6px;font-weight:800}
.monthly-stat-bar-value{font-weight:800;white-space:nowrap;flex-shrink:0}
p{font-size:var(--reader-font-size);line-height:var(--reader-line-height);word-break:keep-all;overflow-wrap:anywhere}
.axios-brief-lead{font-weight:600}
"""
html="""<section data-magazine-viewer-root><div class="monthly-stat-bar-row"><div class="grp"><span class="monthly-stat-bar-label">전국 예금은행 신규 기업대출금리</span><span class="monthly-stat-bar-badge">공식</span></div><span class="monthly-stat-bar-value">연 4.30%</span></div><p><span class="axios-brief-lead"></span> <span class="axios-brief-tail"></span></p></section>"""
measure="""rows=>{
 const r=document.querySelector('.monthly-stat-bar-row'),el=cls=>document.querySelector('.'+cls);
 const [a,b,v]=['label','badge','value'].map(x=>el('monthly-stat-bar-'+x).getBoundingClientRect())
 const overlap=(x,y)=>Math.min(x.right,y.right)>Math.max(x.left,y.left)&&Math.min(x.bottom,y.bottom)>Math.max(x.top,y.top)
 const lines={};for(const t of rows){
  const lead=el('axios-brief-lead'),tail=el('axios-brief-tail');
  lead.textContent=t.fact;tail.textContent=t.xl.slice(t.fact.length).trim();
  const n=elem=>{let range=new Range();range.selectNodeContents(elem);return new Set([...range.getClientRects()].filter(x=>x.width>0).map(x=>Math.round(x.top))).size};
  lines[t.id]=n(lead)+n(tail)
 }
 const bounds=r.getBoundingClientRect()
 return {direction:getComputedStyle(r).flexDirection,font:getComputedStyle(document.querySelector('p')).fontSize,
 overlap:overlap(a,v)||overlap(b,v)||overlap(a,b),chartOverflow:[a,b,v].some(x=>x.right>bounds.right+.5||x.left<bounds.left-.5),lines}
}"""
out=[]
with sync_playwright() as pw:
    local=Path('C:/Program Files/Google/Chrome/Application/chrome.exe')
    exe=Path(sys.argv[2]) if len(sys.argv)>2 else local
    br=pw.chromium.launch(executable_path=str(exe) if exe.is_file() else None,headless=True,args=['--disable-background-networking','--disable-extensions'])
    page=br.new_page()
    page.route('**/*',lambda r:r.abort())
    for scale in ['reader','font']:
        markup=html.replace('<section ','<section data-reader-scale="xlarge" ') if scale=='reader' else '<div data-font-scale="xlarge">'+html+'</div>'
        for patch in [False,True]:
            page.set_content('<meta charset="utf-8"><style>'+shared+css(1183,1302)+(css(1303,1312) if patch else '')+'</style>'+markup)
            for width in [320,360,390]:
                page.set_viewport_size({'width':width,'height':844})
                details=page.evaluate(measure,sample)
                out.append(dict(scale=scale,patch=patch,width=width,**details))
    version=br.version
    br.close()
print(json.dumps(dict(base='d1681373',scope='isolated DOM; 25px per side; Malgun Gothic fallback sans-serif; synthetic, not production',chrome=version,rows=out),indent=2))
