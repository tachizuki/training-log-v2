// クラウド同期の上書き防止（BK-012）のテスト。index-v3.html から同期まわりの関数を取り出し、偽のブリッジ・偽の時計で動かす。
const fs=require('fs');
const src=fs.readFileSync(process.argv[2],'utf8').replace(/\r\n/g,'\n');
const seg=(a,b)=>{ const i=src.indexOf(a), j=src.indexOf(b,i); if(i<0||j<0) throw new Error('marker: '+a); return src.slice(i,j); };
const fnBody=name=>{ const i=src.indexOf('function '+name+'('); if(i<0) throw new Error('fn '+name); let d=0; for(let k=src.indexOf('{',i);k<src.length;k++){ if(src[k]==='{')d++; else if(src[k]==='}'){d--; if(d===0) return src.slice(i,k+1);} } };
const block=seg('/* ===== クラウド同期（本番ブリッジ移植・Stage4①） ===== */','/* ===== 日付ヘルパ');
let fail=0; const eq=(a,b,l)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); if(!ok) fail++; console.log((ok?'PASS ':'FAIL ')+l+(ok?'':'  got '+JSON.stringify(a)+' want '+JSON.stringify(b))); };
function makeEnv({premium=true, bridge=true, cloudDoc=null, local={}, loadFails=false}={}){
  let now=1000000; const timers=[]; let tid=0;
  const setTimeout=(fn,ms)=>{ timers.push({id:++tid,at:now+(ms||0),fn}); return tid; };
  const clearTimeout=id=>{ const i=timers.findIndex(t=>t.id===id); if(i>=0) timers.splice(i,1); };
  const DateX={ now:()=>now };
  const store=Object.assign({},local);
  const localStorage={ getItem:k=>(k in store?store[k]:null), setItem:(k,v)=>{store[k]=String(v)}, removeItem:k=>{delete store[k]} };
  const window={ currentUser:null }; const state={premium, cloudDoc, loadFails, saves:[], loads:0, toasts:[]};
  let api;
  const pendingLoads=[];
  const AndroidBridge= bridge?{
    saveToFirestore:(uid,json)=>{ state.saves.push({uid,data:JSON.parse(json)}); state.cloudDoc=json; },
    loadFromFirestore:(uid)=>{ state.loads++; pendingLoads.push(uid); },
  }:undefined;
  const document={ getElementById:()=>({classList:{contains:()=>false}}) };
  const code=`${block}
  ${fnBody('showToast')}
  ${fnBody('onPremiumPurchased')}
  ${fnBody('onPremiumRestored')}
  return {syncToCloud,loadFromCloud,receiveFirestoreData,showToast,onPremiumPurchased,onPremiumRestored,syncAfterPremium,_cloudReset,cloud:()=>_cloud};`;
  const f=new Function('window','localStorage','AndroidBridge','document','setTimeout','clearTimeout','Date','isPremium','toast','t','renderToday','renderData','renderGym','closePaywall','renderPremiumCard','renderAccountCard',code);
  api=f(window,localStorage,AndroidBridge,document,setTimeout,clearTimeout,DateX,()=>state.premium,(m)=>state.toasts.push(m),k=>k,()=>{},()=>{},()=>{},()=>{},()=>{},()=>{});
  // ネイティブの応答を再現: 読込要求に対し、記録があれば receiveFirestoreData、無ければ無応答、失敗ならエラートースト
  const respond=()=>{ while(pendingLoads.length){ pendingLoads.shift(); if(state.loadFails){ api.showToast('読み込みエラー: offline'); } else if(state.cloudDoc!=null){ api.receiveFirestoreData(state.cloudDoc); } } };
  const advance=ms=>{ const end=now+ms; for(;;){ timers.sort((a,b)=>a.at-b.at); const n=timers[0]; if(!n||n.at>end) break; now=n.at; timers.shift(); n.fn(); } now=end; };
  return Object.assign(api,{state,store,window,respond,advance,login:uid=>{window.currentUser={uid}}});
}
const recs=a=>JSON.stringify(a); const doc=o=>JSON.stringify(Object.fromEntries(Object.entries(o).map(([k,v])=>[k,JSON.stringify(v)])));
const savedDates=e=>{ const s=e.state.saves[e.state.saves.length-1]; return s?JSON.parse(s.data.training_records||'[]').map(r=>r.date).sort():null; };
const CLOUD_HISTORY=doc({training_records:[{date:'2026-10-01',weight:64,u:10},{date:'2026-10-02',weight:64.2,u:11}], gym_data:{'2026-10-01':{u:10,exercises:[{name:'ベンチプレス',sets:[{weight:80,reps:8}]}]}}});

// 1. 通常の起動（すでにプレミアム）: ログイン時に読込 → 保存はそのまま通る
let e=makeEnv({cloudDoc:CLOUD_HISTORY, local:{training_records:recs([{date:'2026-12-17',weight:65,u:100}])}}); e.login('u1');
e.loadFromCloud('u1'); e.respond(); eq(e.cloud().state,'ready','通常起動: ログイン時の読込が済むと保存可能になる');
e.syncToCloud('u1'); e.advance(3100); eq([e.state.saves.length, savedDates(e)],[1,['2026-10-01','2026-10-02','2026-12-17']],'通常起動: 保存は1回、クラウドの過去分とスマホの分が合流している');

// 2. 【今回の不具合】入れ直し後に無料でログイン → 購入 → 1件記録。クラウドの過去分が消えないこと
e=makeEnv({premium:false, cloudDoc:CLOUD_HISTORY, local:{}}); e.login('u1');
e.loadFromCloud('u1'); eq(e.state.loads,0,'無料でログイン: クラウドは読み込まない（従来どおり）');
e.state.premium=true; e.onPremiumPurchased(); eq([e.state.loads,e.state.saves.length],[1,0],'購入直後: まず読込を始め、保存はまだしない');
e.respond(); e.advance(100); eq(savedDates(e),['2026-10-01','2026-10-02'],'購入直後: 読込後に保存。クラウドの過去分が残っている');
e.store.training_records=recs(JSON.parse(e.store.training_records).concat([{date:'2026-12-17',weight:65,u:200}])); e.syncToCloud('u1'); e.advance(3100);
eq(savedDates(e),['2026-10-01','2026-10-02','2026-12-17'],'購入後に1件記録: 過去分＋新しい記録がクラウドに入る（上書き消失なし）');
eq(JSON.parse(JSON.parse(e.state.cloudDoc).gym_data)['2026-10-01'].exercises[0].name,'ベンチプレス','購入後: クラウドの筋トレ記録も残っている');

// 3. 読込の応答より先に記録した場合: 応答を待ってから合流して保存
e=makeEnv({premium:false, cloudDoc:CLOUD_HISTORY, local:{}}); e.login('u1'); e.state.premium=true;
e.store.training_records=recs([{date:'2026-12-17',weight:65,u:200}]); e.syncToCloud('u1'); e.advance(3100);
eq([e.state.loads,e.state.saves.length],[1,0],'読込前に記録: 読込を始め、応答が来るまで保存しない');
e.respond(); e.advance(100); eq(savedDates(e),['2026-10-01','2026-10-02','2026-12-17'],'読込前に記録: 応答後に合流して保存');
eq(e.state.saves.length,1,'読込前に記録: 保存は1回だけ');

// 4. 無料→有料（クラウドに記録なし）: これまでの記録がすぐ上がる
e=makeEnv({premium:false, cloudDoc:null, local:{training_records:recs([{date:'2026-12-01',weight:66,u:5},{date:'2026-12-02',weight:66,u:6}])}}); e.login('u2');
e.state.premium=true; e.onPremiumPurchased(); e.respond(); e.advance(1000); eq(e.state.saves.length,0,'無料→有料（クラウド空）: 応答待ちの間は保存しない');
e.advance(6000); eq([e.state.saves.length,savedDates(e)],[1,['2026-12-01','2026-12-02']],'無料→有料（クラウド空）: 待ち時間のあと、これまでの記録を自動で保存（記録の追加は不要）');

// 5. 復元でも同じ
e=makeEnv({premium:false, cloudDoc:CLOUD_HISTORY, local:{}}); e.login('u1'); e.state.premium=true; e.onPremiumRestored(true); e.respond(); e.advance(100);
eq(savedDates(e),['2026-10-01','2026-10-02'],'購入の復元: 読込→保存の順に動く');
e=makeEnv({premium:false, cloudDoc:CLOUD_HISTORY}); e.login('u1'); e.onPremiumRestored(false); e.advance(10000); eq([e.state.loads,e.state.saves.length],[0,0],'復元失敗: 何もしない');

// 6. 解放リスト一致（syncAfterPremium）
e=makeEnv({premium:false, cloudDoc:null, local:{training_records:recs([{date:'2026-12-10',weight:70,u:1}])}}); e.login('u3'); e.state.premium=true; e.syncAfterPremium(); e.respond(); e.advance(7000);
eq(savedDates(e),['2026-12-10'],'解放リスト一致: これまでの記録が自動で上がる');

// 7. 読込失敗（オフラインなど）: 保存しない。しばらくは再試行もしない
e=makeEnv({cloudDoc:CLOUD_HISTORY, loadFails:true, local:{training_records:recs([{date:'2026-12-17',weight:65,u:200}])}}); e.login('u1');
e.syncToCloud('u1'); e.respond(); e.advance(10000); eq([e.cloud().state,e.state.saves.length],['failed',0],'読込失敗: クラウドを上書きしない');
e.syncToCloud('u1'); e.respond(); e.advance(5000); eq(e.state.loads,1,'読込失敗後60秒以内: 再試行しない（エラー表示を繰り返さない）');
e.advance(60000); e.state.loadFails=false; e.syncToCloud('u1'); e.respond(); e.advance(100);
eq([e.state.loads,savedDates(e)],[2,['2026-10-01','2026-10-02','2026-12-17']],'60秒後に復帰: 再読込→合流→保存。失敗中の記録も失われない');

// 8. 無料会員・未ログイン
e=makeEnv({premium:false, cloudDoc:CLOUD_HISTORY}); e.login('u1'); e.syncToCloud('u1'); e.advance(10000); eq([e.state.loads,e.state.saves.length],[0,0],'無料会員: 読込も保存もしない');
e=makeEnv({cloudDoc:CLOUD_HISTORY}); e.syncToCloud(null); e.syncAfterPremium(); e.advance(10000); eq([e.state.loads,e.state.saves.length],[0,0],'未ログイン: 何もしない');

// 9. 待っている間に無料へ戻った／ログアウトした
e=makeEnv({cloudDoc:null, local:{training_records:recs([{date:'2026-12-17',u:1}])}}); e.login('u1'); e.syncToCloud('u1'); e.state.premium=false; e.advance(10000); eq(e.state.saves.length,0,'待機中にプレミアムが切れた: 保存しない');
e=makeEnv({cloudDoc:null, local:{training_records:recs([{date:'2026-12-17',u:1}])}}); e.login('u1'); e.syncToCloud('u1'); e.window.currentUser=null; e._cloudReset(); e.advance(10000); eq(e.state.saves.length,0,'待機中にログアウト: 保存しない');

// 10. ユーザー切替: 前の人の「読込済み」を引き継がない
e=makeEnv({cloudDoc:CLOUD_HISTORY}); e.login('u1'); e.loadFromCloud('u1'); e.respond(); e.login('u9'); e.state.cloudDoc=null; e.syncToCloud('u9'); e.advance(3100);
eq([e.cloud().uid,e.state.saves.length],['u9',0],'別の人に切替: 改めて読込から行う（すぐには保存しない）');

// 11. 連続して記録: まとめて1回
e=makeEnv({cloudDoc:CLOUD_HISTORY}); e.login('u1'); e.loadFromCloud('u1'); e.respond(); for(let i=0;i<5;i++){ e.syncToCloud('u1'); e.advance(500); } e.advance(3100); eq(e.state.saves.length,1,'連続して記録: 保存はまとめて1回（従来どおり）');

// 12. ブリッジ無し（ブラウザ版）: 従来どおり何も妨げない
e=makeEnv({bridge:false}); e.login('u1'); let threw=false; try{ e.syncToCloud('u1'); e.advance(4000); e.loadFromCloud('u1'); e.syncAfterPremium(); }catch(x){ threw=true; } eq(threw,false,'ブラウザ版（ブリッジ無し）: エラーにならない');

// 13. クラウドの中身が壊れている: 保存を許可しない
e=makeEnv({cloudDoc:'{壊れたJSON', local:{training_records:recs([{date:'2026-12-17',u:1}])}}); e.login('u1'); e.syncToCloud('u1'); e.respond(); e.advance(3000); eq(e.state.saves.length,0,'クラウドの中身が読めない: 応答直後は保存しない');
console.log(fail?('NG '+fail):'ALL PASS');
