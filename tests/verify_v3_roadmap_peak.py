# -*- coding: utf-8 -*-
# 大会ロードマップの目標体重按分の検証（起点=記録の最重量日を自動採用・手動ピーク日には依存しない）。
# 仕様: 起点=大会140日前以降の記録で最も重かった日(無ければ全記録の最重量)、起点体重=その日の体重。
#       終点=大会日/大会体重。targetAt はその起点→大会日で線形補間。localStorageのpeak_dateは起点に影響しない。
import pathlib, sys
from playwright.sync_api import sync_playwright
URI = pathlib.Path('index-v3.html').resolve().as_uri()
results={}
def rec(tc,ok,detail=''): results[tc]=(bool(ok),detail)
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,channel='msedge')
    pg=b.new_page(viewport={'width':414,'height':900}); pg._errs=[]
    pg.on('pageerror',lambda e:pg._errs.append(str(e)))
    pg.goto(URI,wait_until='load'); pg.evaluate('obFinish()')
    # 記録: 5/1=70 5/20=71 6/1=72(最重量) 6/20=68 7/6=60。大会7/31・目標57。ピーク日は敢えて7/25に設定。
    pg.evaluate("""()=>{
      const recs=[
        {date:'2026-05-01', weight:70.0},
        {date:'2026-05-20', weight:71.0},
        {date:'2026-06-01', weight:72.0},   // 最重量＝起点になるべき日
        {date:'2026-06-20', weight:68.0},
        {date:'2026-07-06', weight:60.0}
      ].map(r=>Object.assign({sleep:null,steps:null,p:null,trained:false,muscles:[],memo:''},r));
      localStorage.setItem('training_records', JSON.stringify(recs));
      localStorage.setItem('contest_date','2026-07-31');
      localStorage.setItem('contest_weight','57');
      localStorage.setItem('peak_date','2026-07-25');   // これは起点に影響してはいけない
    }""")
    plan=pg.evaluate("()=>{const p=roadmapPlan(); return p;}")
    rec('START_IS_HEAVIEST_DATE', plan['startDate']=='2026-06-01', f"start={plan['startDate']}")
    rec('START_IS_HEAVIEST_WEIGHT', abs(plan['startWeight']-72.0)<1e-6, f"w={plan['startWeight']}")
    rec('PEAK_DATE_IGNORED', plan['startDate']!='2026-07-25', f"start={plan['startDate']}")
    rec('END_CORRECT', plan['endDate']=='2026-07-31' and abs(plan['endWeight']-57.0)<1e-6, f"{plan}")
    # targetAt: 起点(6/1,72)→大会(7/31,57) span=60日。今週7/6は35日経過→ f=35/60, target=72-15*0.583=63.25
    t706=pg.evaluate("()=>targetAt(roadmapPlan(),'2026-07-06')")
    rec('TARGET_THISWEEK_ON_SLOPE', 62.5<t706<64.0, f"targetAt(7/6)={round(t706,2)} (現状維持59.7ではなく傾き上の値)")
    # 起点より前(5/1)はクランプで起点体重72付近
    t501=pg.evaluate("()=>targetAt(roadmapPlan(),'2026-05-01')")
    rec('CLAMP_BEFORE_START', abs(t501-72.0)<0.5, f"targetAt(5/1)={round(t501,2)}")
    rec('NOERR', not pg._errs, f"{pg._errs[:2]}")
    pg.close(); b.close()
passed=[k for k,v in results.items() if v[0]]; failed=[k for k,v in results.items() if not v[0]]
for k in sorted(results): ok,d=results[k]; print(f"{'PASS' if ok else 'FAIL'}  {k}  {d}")
print(f"\n=== {len(passed)}/{len(results)} PASS ===")
sys.exit(0 if not failed else 1)
