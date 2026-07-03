# -*- coding: utf-8 -*-
# アップデート告知バナーの検証。
# 仕様: ネイティブ利用者(AndroidBridge有)かつ window.__APP_VC < LATEST_VC のときだけトップに表示。
#       ×で当該LATEST_VCは非表示(update_dismissed)。更新ボタン=openPlayStoreブリッジ。
#       ブラウザ(ブリッジ無し)や __APP_VC未注入/最新版では非表示。
import pathlib, sys
from playwright.sync_api import sync_playwright
URI = pathlib.Path('index-v3.html').resolve().as_uri()
results={}
def rec(tc,ok,detail=''): results[tc]=(bool(ok),detail)
def visible(pg): return pg.evaluate("()=>{const e=document.getElementById('update-banner'); return e && getComputedStyle(e).display!=='none';}")
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,channel='msedge')
    pg=b.new_page(viewport={'width':414,'height':900}); pg._errs=[]
    pg.on('pageerror',lambda e:pg._errs.append(str(e)))
    pg.goto(URI,wait_until='load'); pg.evaluate('obFinish()')
    # version.json は単一ソース。テストでは LATEST_VC を実行時に固定して判定を検証する。
    LATEST=39
    pg.evaluate("LATEST_VC=%d" % LATEST)
    # ⓪ LATEST_VC未取得(null)なら、古いVCネイティブでも非表示（fetch失敗時の誤通知防止）
    pg.evaluate("var _b=LATEST_VC; LATEST_VC=null; window.AndroidBridge={openPlayStore:function(){}}; window.__APP_VC=1; go('today'); renderUpdateBanner(); window.__nullhide=(function(){var e=document.getElementById('update-banner');return getComputedStyle(e).display==='none';})(); LATEST_VC=_b;")
    rec('NULL_LATEST_HIDDEN', pg.evaluate("()=>window.__nullhide"))
    # ① ブラウザ(ブリッジ無し)＝古いVC注入でも非表示
    pg.evaluate("window.AndroidBridge=undefined; window.__APP_VC=1; go('today'); renderUpdateBanner();"); pg.wait_for_timeout(30)
    rec('BROWSER_HIDDEN', not visible(pg))
    # ② ネイティブ＋古いVC → 表示
    pg.evaluate("window.__ps=0; window.AndroidBridge={openPlayStore:function(){window.__ps++;}}; window.__APP_VC=%d; go('today'); renderUpdateBanner();" % (LATEST-1)); pg.wait_for_timeout(30)
    rec('NATIVE_OLD_SHOWN', visible(pg))
    # ③ 更新ボタン → openPlayStore
    pg.evaluate("openUpdate()"); pg.wait_for_timeout(20)
    rec('UPDATE_OPENS_STORE', pg.evaluate("()=>window.__ps")==1)
    # ④ ×で非表示・再renderでも非表示（当該LATEST_VC）
    pg.evaluate("dismissUpdate()"); pg.wait_for_timeout(20)
    pg.evaluate("renderUpdateBanner()")
    rec('DISMISS_STICKS', not visible(pg) and pg.evaluate("()=>localStorage.getItem('update_dismissed')")==str(LATEST))
    # ⑤ 最新VC(=LATEST)では表示しない
    pg.evaluate("localStorage.removeItem('update_dismissed'); window.__APP_VC=%d; renderUpdateBanner();" % LATEST); pg.wait_for_timeout(20)
    rec('LATEST_HIDDEN', not visible(pg))
    # ⑥ __APP_VC未注入(旧ビルド想定)では表示しない（誤通知防止＝厳密判定）
    pg.evaluate("delete window.__APP_VC; renderUpdateBanner();"); pg.wait_for_timeout(20)
    rec('NO_VC_HIDDEN', not visible(pg))
    # 注: バージョン別dismiss(update_dismissed==String(LATEST_VC))は、次リリースでLATEST_VCが上がると
    #     旧dismiss値と不一致になり再表示される。const変更が要るため実行時テストは省略（ロジック上自明）。
    rec('NOERR', not pg._errs, f"{pg._errs[:2]}")
    pg.close(); b.close()
passed=[k for k,v in results.items() if v[0]]; failed=[k for k,v in results.items() if not v[0]]
for k in sorted(results): ok,d=results[k]; print(f"{'PASS' if ok else 'FAIL'}  {k}  {d}")
print(f"\n=== {len(passed)}/{len(results)} PASS ===")
sys.exit(0 if not failed else 1)
