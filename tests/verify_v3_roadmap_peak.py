# -*- coding: utf-8 -*-
# 大会ロードマップの目標体重按分を「ピーク日基準」にした修正の検証。
# 仕様: peak_date が設定され且つ大会日より前なら、按分の起点=ピーク日・起点体重=ピーク日当日(無ければ最寄)の記録。
#       peak_date 未設定なら従来（最初の記録／20週前頭打ち）にフォールバック。targetAt はその起点→大会日で線形補間。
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
    # 記録: 5/1(70kg,バルク中) ... 6/1ピーク(72kg) ... 6/20(68kg)。大会7/31・目標60kg。
    pg.evaluate("""()=>{
      const recs=[
        {date:'2026-05-01', weight:70.0},
        {date:'2026-05-20', weight:71.0},
        {date:'2026-06-01', weight:72.0},   // ピーク
        {date:'2026-06-20', weight:68.0}
      ].map(r=>Object.assign({sleep:null,steps:null,p:null,trained:false,muscles:[],memo:''},r));
      localStorage.setItem('training_records', JSON.stringify(recs));
      localStorage.setItem('contest_date','2026-07-31');
      localStorage.setItem('contest_weight','60');
      localStorage.removeItem('peak_date');
    }""")
    # ① ピーク日未設定=フォールバック（最初の記録 5/1・70kg 起点）
    fb=pg.evaluate("()=>{const p=roadmapPlan(); return {s:p.startDate, w:p.startWeight};}")
    rec('FALLBACK_FIRST_REC', fb['s']=='2026-05-01' and abs(fb['w']-70.0)<1e-6, f"{fb}")
    # ② ピーク日=6/1 設定 → 起点がピーク日・起点体重72kg
    pg.evaluate("localStorage.setItem('peak_date','2026-06-01');")
    pk=pg.evaluate("()=>{const p=roadmapPlan(); return {s:p.startDate, w:p.startWeight, e:p.endDate, ew:p.endWeight};}")
    rec('PEAK_START_DATE', pk['s']=='2026-06-01', f"start={pk['s']}")
    rec('PEAK_START_WEIGHT', abs(pk['w']-72.0)<1e-6, f"w={pk['w']}")
    rec('END_UNCHANGED', pk['e']=='2026-07-31' and abs(pk['ew']-60.0)<1e-6, f"{pk}")
    # ③ targetAt: ピーク(6/1,72)→大会(7/31,60) の中間 6/30 は約66kg（60日中30日→72-6=66）
    tgt=pg.evaluate("()=>{const p=roadmapPlan(); return targetAt(p,'2026-06-30');}")
    rec('TARGET_MIDPOINT', abs(tgt-66.0)<0.25, f"targetAt(6/30)={round(tgt,2)} (expect ~66)")
    # ④ ピーク日が大会日以降なら無視してフォールバック
    pg.evaluate("localStorage.setItem('peak_date','2026-08-15');")  # 大会後
    af=pg.evaluate("()=>{const p=roadmapPlan(); return p.startDate;}")
    rec('PEAK_AFTER_CONTEST_IGNORED', af=='2026-05-01', f"start={af}")
    rec('NOERR', not pg._errs, f"{pg._errs[:2]}")
    pg.close(); b.close()
passed=[k for k,v in results.items() if v[0]]; failed=[k for k,v in results.items() if not v[0]]
for k in sorted(results): ok,d=results[k]; print(f"{'PASS' if ok else 'FAIL'}  {k}  {d}")
print(f"\n=== {len(passed)}/{len(results)} PASS ===")
sys.exit(0 if not failed else 1)
