const fs=require('fs'), nodeCrypto=require('crypto');
const src=fs.readFileSync(process.argv[2],'utf8').replace(/\r\n/g,'\n');
function grab(startMarker,endMarker){ const a=src.indexOf(startMarker), b=src.indexOf(endMarker,a); if(a<0||b<0) throw new Error('marker '+startMarker); return src.slice(a,b); }
const block=grab('const PREMIUM_GRANT_HASHES=[','function isPremium(){');
function fnBody(name){ const i=src.indexOf('function '+name+'('); let d=0; for(let k=src.indexOf('{',i);k<src.length;k++){ if(src[k]==='{')d++; else if(src[k]==='}'){d--; if(d===0) return src.slice(i,k+1);} } }
const hashOf=e=>nodeCrypto.createHash('sha256').update('physiquelog-grant:'+e.trim().toLowerCase(),'utf8').digest('hex');
let fail=0; const eq=(a,b,l)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); if(!ok) fail++; console.log((ok?'PASS ':'FAIL ')+l+(ok?'':'  got '+JSON.stringify(a)+' want '+JSON.stringify(b))); };
function makeEnv({store={}, bridgePremium=false, hasBridge=true, subtle=true, grantEmails=[]}={}){
  const localStorage={ getItem:k=>(k in store?store[k]:null), setItem:(k,v)=>{store[k]=String(v)}, removeItem:k=>{delete store[k]} };
  const window={ currentUser:null, crypto: subtle?nodeCrypto.webcrypto:{} };
  const crypto= subtle?nodeCrypto.webcrypto:{};
  const AndroidBridge= hasBridge?{ isPremium:()=>bridgePremium }:undefined;
  const EXPORT_KEYS=[];
  const code=`${block.replace(/const PREMIUM_GRANT_HASHES=\[[\s\S]*?\];/,'const PREMIUM_GRANT_HASHES='+JSON.stringify(grantEmails.map(hashOf))+';')}
  ${fnBody('isPremium')}
  ${fnBody('isPremiumReal')}
  ${fnBody('clearLocalUserData')}
  return {isGranted,isAdmin,isPremium,isPremiumReal,checkPremiumGrant,_grantHash,clearLocalUserData,setUser:u=>{window.currentUser=u}};`;
  const f=new Function('window','localStorage','crypto','AndroidBridge','EXPORT_KEYS','TextEncoder',code);
  const api=f(window,localStorage,crypto,AndroidBridge,EXPORT_KEYS,TextEncoder); api.store=store; return api;
}
(async()=>{
  const FRIEND='Friend.Name@Gmail.com';
  // 課金チェックリスト
  let e=makeEnv({grantEmails:[FRIEND]}); e.setUser({uid:'u-other',email:'someone@example.com'});
  eq([e.isPremium(),e.isPremiumReal()],[false,false],'非会員（リスト外・未課金）: プレミアム扱いにならない（解放ボタンが出る側）');
  eq(await e.checkPremiumGrant('u-other','someone@example.com'),false,'非会員: 照合しても変化なし');
  eq([e.isPremium(),e.isPremiumReal(),e.store.premium_grant_uid],[false,false,undefined],'非会員: 照合後も非会員のまま、控えも作られない');
  e=makeEnv({grantEmails:[FRIEND],bridgePremium:true}); e.setUser({uid:'u-paid',email:'paid@example.com'});
  eq([e.isPremium(),e.isPremiumReal()],[true,true],'課金済み会員: 従来どおりプレミアム');
  await e.checkPremiumGrant('u-paid','paid@example.com'); eq([e.isPremium(),e.isGranted()],[true,false],'課金済み会員: 照合後もプレミアム（解放リスト扱いにはならない）');
  // オーナー（旧 管理者アカウント）も解放リストで判定する
  e=makeEnv({grantEmails:[FRIEND,'Owner@Example.com']}); e.setUser({uid:'u-owner',email:'owner@example.com'});
  await e.checkPremiumGrant('u-owner','owner@example.com'); eq([e.isAdmin(),e.isPremium(),e.isPremiumReal()],[true,true,true],'オーナー: 解放リスト経由でプレミアム');
  eq(/ADMIN_EMAILS\s*=/.test(src), false, '管理者リスト（アドレス直書き）がコードに残っていない');
  // 解放リスト
  e=makeEnv({grantEmails:[FRIEND]}); e.setUser({uid:'u-friend',email:'friend.name@gmail.com'});
  eq(e.isPremium(),false,'解放対象: 照合前はまだ非会員');
  eq(await e.checkPremiumGrant('u-friend','friend.name@gmail.com'),true,'解放対象: 照合で状態が変わったと通知される');
  eq([e.isPremium(),e.isPremiumReal(),e.store.premium_grant_uid],[true,true,'u-friend'],'解放対象: プレミアム扱いになり、控えが残る');
  eq(await e.checkPremiumGrant('u-friend','  FRIEND.NAME@GMAIL.COM '),false,'解放対象: 大文字・空白違いでも一致（状態は変わらないので通知なし）');
  // 次回起動（控えあり）
  e=makeEnv({grantEmails:[FRIEND],store:{premium_grant_uid:'u-friend'}}); e.setUser({uid:'u-friend',email:'friend.name@gmail.com'});
  eq(e.isPremium(),true,'次回起動: 照合を待たずにプレミアム扱い');
  eq(await e.checkPremiumGrant('u-friend','friend.name@gmail.com'),false,'次回起動: 照合しても変化なし');
  // リストから外した
  e=makeEnv({grantEmails:[],store:{premium_grant_uid:'u-friend'}}); e.setUser({uid:'u-friend',email:'friend.name@gmail.com'});
  eq(e.isPremium(),true,'リストから削除後の初回: 照合前は前回の控えで解放中');
  eq(await e.checkPremiumGrant('u-friend','friend.name@gmail.com'),true,'リストから削除後: 照合で状態が変わったと通知');
  eq([e.isPremium(),e.store.premium_grant_uid],[false,undefined],'リストから削除後: 非会員に戻り、控えも消える');
  // 別のユーザー
  e=makeEnv({grantEmails:[FRIEND],store:{premium_grant_uid:'u-friend'}}); e.setUser({uid:'u-other',email:'someone@example.com'});
  eq(e.isPremium(),false,'同じ端末で別の人がログイン: 前の人の控えでは解放されない');
  await e.checkPremiumGrant('u-other','someone@example.com'); eq([e.isPremium(),e.store.premium_grant_uid],[false,'u-friend'],'別の人の照合で、前の人の控えを勝手に消さない');
  // ログアウト
  e=makeEnv({grantEmails:[FRIEND]}); e.setUser({uid:'u-friend',email:'friend.name@gmail.com'}); await e.checkPremiumGrant('u-friend','friend.name@gmail.com');
  e.setUser(null); e.clearLocalUserData(); eq([e.isPremium(),e.isGranted(),e.store.premium_grant_uid],[false,false,undefined],'ログアウト: 解放が解除され、控えも消える');
  // 照合中にログアウト
  e=makeEnv({grantEmails:[FRIEND]}); e.setUser({uid:'u-friend',email:'friend.name@gmail.com'}); const pr=e.checkPremiumGrant('u-friend','friend.name@gmail.com'); e.setUser(null);
  eq([await pr, e.store.premium_grant_uid],[false,undefined],'照合中にログアウト: 何も書き込まない');
  // 暗号機能なし（オフラインの同梱ページ）
  e=makeEnv({grantEmails:[FRIEND],subtle:false,store:{premium_grant_uid:'u-friend'}}); e.setUser({uid:'u-friend',email:'friend.name@gmail.com'});
  eq([await e.checkPremiumGrant('u-friend','friend.name@gmail.com'), e.isPremium()],[false,true],'オフライン（照合不能）: 前回の結果を維持');
  e=makeEnv({grantEmails:[FRIEND],subtle:false}); e.setUser({uid:'u-friend',email:'friend.name@gmail.com'});
  eq([await e.checkPremiumGrant('u-friend','friend.name@gmail.com'), e.isPremium()],[false,false],'オフラインで初回: 解放されない（次にオンラインで解放）');
  // ハッシュの形式（PowerShellの手順と同じ計算）
  e=makeEnv(); eq(await e._grantHash(' Friend.Name@Gmail.com '), hashOf('friend.name@gmail.com'), 'ハッシュ: 手順書の計算方法と一致');
  eq((await e._grantHash('a@b.c')).length,64,'ハッシュ: 64桁');
  // 本番のリスト: 64桁の16進だけが入っていること（メールアドレスの直書きや桁落ちを防ぐ）
  const real=(src.match(/const PREMIUM_GRANT_HASHES=\[([\s\S]*?)\];/)||[])[1]||'';
  const entries=(real.match(/'[^']*'/g)||[]).map(x=>x.slice(1,-1));
  eq(entries.every(x=>/^[0-9a-f]{64}$/.test(x)), true, '本番リスト: すべて64桁の16進（'+entries.length+'件）');
  eq(/@/.test(real), false, '本番リスト: メールアドレスが書かれていない');
  eq(new Set(entries).size, entries.length, '本番リスト: 重複なし');
  console.log(fail?('NG '+fail):'ALL PASS');
})();
