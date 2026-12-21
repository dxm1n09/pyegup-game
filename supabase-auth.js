import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.10';
const el=id=>document.getElementById(id),gate=el('authGate'),status=el('authStatus');
const login=el('loginBtn'),signup=el('signupBtn'),importBtn=el('importLocalBtn'),register=el('registerBtn'),back=el('backToLoginBtn');
const cfg=window.PYEGUP_SUPABASE_CONFIG;
let legacySave=window.pyegupAccount?.getLocal();
const message=t=>status.textContent=t;
const lock=busy=>{login.disabled=busy;signup.disabled=busy;importBtn.disabled=busy;register.disabled=busy;back.disabled=busy};
function showAuthView(mode){el('sessionRecovery').hidden=true;const isSignup=mode==='signup';el('loginForm').hidden=isSignup;el('signupForm').hidden=!isSignup;el('authTitle').textContent=isSignup?'폐급 키우기 · 회원가입':'폐급 키우기 · 로그인';gate.setAttribute('aria-label',isSignup?'계정 회원가입':'계정 로그인');}
if(!cfg?.url||!cfg?.anonKey||!cfg?.authDomain||!/^https:\/\//.test(cfg.url)||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(cfg.authDomain)){
 showAuthView('login');message('Supabase 연결 설정이 필요합니다. 관리자가 supabase-config.js를 설정해야 합니다.');lock(true);
}else{
 // Choose one browser storage area. Preserve Supabase's default key for existing logins.
 function availableStorage(){
  for(const name of ['localStorage','sessionStorage']){
   try{const storage=window[name];const key='pyegup-auth-storage-check';storage.setItem(key,'1');storage.removeItem(key);return storage}catch{}
  }
  return undefined;
 }
 const sessionStorageAdapter=availableStorage();
 const sb=createClient(cfg.url,cfg.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:'sb-'+new URL(cfg.url).hostname.split('.')[0]+'-auth-token',...(sessionStorageAdapter?{storage:sessionStorageAdapter}:{})}});
 let enteringUid=null,entryPromise=null,restorePromise=null,authBooted=false,retryTimer=null,retryAttempt=0,sessionSwitching=false;
 function showRestoring(text='로그인 정보 확인 중…'){
  gate.hidden=false;el('loginForm').hidden=true;el('signupForm').hidden=true;el('sessionRecovery').hidden=true;el('authTitle').textContent='폐급 키우기 · 연결 중';message(text);lock(true);
 }
 function showRecovery(text){
  gate.hidden=false;el('loginForm').hidden=true;el('signupForm').hidden=true;el('sessionRecovery').hidden=false;el('authTitle').textContent='폐급 키우기 · 다시 연결';message(text);lock(false);
 }
 function clearRestoreTimer(){clearTimeout(retryTimer);retryTimer=null;}
 function scheduleRestore(){
  clearRestoreTimer();
  if(retryAttempt>=3)return;
  const delay=1500*2**retryAttempt++;
  retryTimer=setTimeout(()=>{retryTimer=null;if(!ready&&!sessionSwitching&&!deletingAccount)void restoreSession()},delay)
 }
 function connectSession(user){
  if(!user||sessionSwitching||deletingAccount)return Promise.resolve();
  if(ready&&uid===user.id)return Promise.resolve();
  if(entryPromise&&enteringUid===user.id)return entryPromise;
  enteringUid=user.id;
  const task=enter(user);entryPromise=task;
  task.finally(()=>{if(entryPromise===task){entryPromise=null;enteringUid=null}});
  return task;
 }
 async function restoreSession(){
  if(restorePromise)return restorePromise;
  if(ready)return;
  clearRestoreTimer();showRestoring();
  const task=(async()=>{
   try{
    const {data,error}=await sb.auth.getSession();
    if(error)throw error;
    if(sessionSwitching||deletingAccount)return;
    if(data?.session?.user){await connectSession(data.session.user);return}
    await exit();
   }catch(e){if(!sessionSwitching&&!deletingAccount&&!ready){showRecovery('저장된 로그인 정보를 확인하지 못했습니다. 비밀번호를 다시 입력할 필요 없이 다시 연결해 보세요.');scheduleRestore()}}
  })();
  restorePromise=task;
  try{await task}finally{if(restorePromise===task)restorePromise=null}
 }
 el('retrySessionBtn').onclick=()=>{retryAttempt=0;void restoreSession()};
 el('switchAccountBtn').onclick=async()=>{
  if(sessionSwitching||!confirm('저장된 로그인 정보를 지우고 다른 계정으로 로그인할까요?'))return;
  sessionSwitching=true;clearRestoreTimer();++activeVersion;
  try{await sb.auth.signOut({scope:'local'});await exit()}finally{sessionSwitching=false}
 };

 let uid=null,ready=false,pending=null,timer=null,saving=Promise.resolve(),activeVersion=0,username='',nickname=null,authNotice='',isAdmin=false,deletingAccount=false,nicknameRemaining=0,nicknameBusy=false,gameEpoch=0,resetState=null,resetBusy=false,resetRevealed=false;
 const emailFor=name=>name+'@'+cfg.authDomain;
 async function refreshLeaderboard(){if(!uid||!ready)return;const {data,error}=await sb.from('game_leaderboard').select('username,nickname,net_worth,growth_per_second,updated_at,level,prestige_count').limit(1000);if(error){window.pyegupLeaderboard?.setError(error.message);return}window.pyegupLeaderboard?.setRows((data||[]).map(row=>({...row,username:row.nickname||row.username,net_worth:Number(row.net_worth),growth_per_second:Number(row.growth_per_second),level:Number(row.level),prestige_count:Number(row.prestige_count)})))}
 const validName=name=>/^[a-z][a-z0-9_]{3,19}$/.test(name);
 const validNickname=name=>typeof name==='string'&&name===name.trim()&&Array.from(name).length>=2&&Array.from(name).length<=20&&!/[\u0000-\u001f\u007f-\u009f]/.test(name);
 function paintNickname(value,remaining){nickname=validNickname(value)?value:username;nicknameRemaining=Number.isInteger(remaining)?Math.max(0,Math.min(3,remaining)):0;const header=el('headerNickname');header.textContent=nickname||'';header.title=nickname||'';header.hidden=!nickname;el('nicknameSettings').hidden=!uid;el('nicknameInput').value=nickname||'';el('nicknameRemaining').textContent='남은 변경 '+nicknameRemaining+'회 / 총 3회';el('nicknameChangeBtn').disabled=nicknameRemaining===0;el('nicknameInput').disabled=nicknameRemaining===0;}
 const validProfileName=name=>Array.from(name).length>=1&&Array.from(name).length<=30&&!/[\u0000-\u001f\u007f-\u009f]/.test(name);
 function queueSave(data){if(!ready||!uid)return;pending=data;clearTimeout(timer);timer=setTimeout(()=>void flush(),1800)}
 let bankBusy=false,bankSaveFailed=false,bankData=null;
 async function flush(forceBank=false){if((bankBusy&&!forceBank)||!ready||!uid||!pending)return saving;const data=pending,target=uid,epoch=gameEpoch;pending=null;
 saving=saving.catch(()=>{}).then(async()=>{if(uid!==target||!ready||epoch!==gameEpoch)return;const {error}=await sb.from('game_saves').upsert({user_id:target,reset_epoch:epoch,state:data,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)throw error;if(uid!==target||!ready||epoch!==gameEpoch)return;const total=window.pyegupLeaderboard?.snapshot?.();if(total){const {error:rankErr}=await sb.from('game_leaderboard').upsert({user_id:target,reset_epoch:epoch,username,nickname,net_worth:total.net_worth,growth_per_second:total.growth_per_second,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(rankErr)throw rankErr}}).catch(async e=>{if(uid===target&&epoch===gameEpoch){bankSaveFailed=true;if(e.message?.includes('BANK_SYNC_REQUIRED')){pending=null;await recoverBankState();}else if(e.message?.includes('GAME_RESET_REQUIRED')){pending=null;void refreshResetInfo()}else{if(!pending)pending=data;message('클라우드 저장 실패: '+e.message)}}});return saving}
 window.pyegupCloud={get ready(){return ready},queueSave,flushNow:()=>{clearTimeout(timer);return flush()},refreshLeaderboard:()=>void refreshLeaderboard(),revealReset,claimBank:()=>bankRequest('claim')};
 async function enter(user){const version=++activeVersion;ready=false;window.pyegupAccount.setAdminAllowed(false);window.pyegupAccount.hideLoginReward();window.pyegupAccount.endLoginStory();uid=user.id;username=(user.email||'').split('@')[0];nickname=null;showRestoring('계정 진행 상황 불러오는 중…');
 try{const approval=await sb.rpc('pyegup_approval_status');if(approval.error)throw approval.error;if(version!==activeVersion||uid!==user.id)return;
 if(approval.data?.status!=='approved'){authNotice=approval.data?.status==='rejected'?'가입 신청이 거절되었습니다. 관리자에게 문의하세요.':'가입 승인 대기 중입니다. 관리자가 수락한 뒤 로그인하세요.';message(authNotice);await sb.auth.signOut();return;}
 isAdmin=approval.data.admin===true;
 const [{data,error},verified,resetResult]=await Promise.all([sb.from('game_saves').select('state,reset_epoch').eq('user_id',user.id).maybeSingle(),sb.auth.getUser(),sb.rpc('pyegup_reset_info')]);if(error)throw error;if(resetResult.error)throw resetResult.error;if(version!==activeVersion||uid!==user.id)return;
 const storedNickname=approval.data.nickname||(verified.data?.user?.id===user.id?verified.data.user:user).user_metadata?.game_nickname;paintNickname(storedNickname,approval.data.nickname_remaining);
 gameEpoch=resetResult.data.epoch;resetState=resetResult.data;resetRevealed=false;paintReset();if(data?.state&&data.reset_epoch===gameEpoch)window.pyegupAccount.loadCloud(data.state);else window.pyegupAccount.resetForAccount();if(gameEpoch>0)legacySave=null;
 importBtn.hidden=!legacySave;ready=true;clearRestoreTimer();retryAttempt=0;window.pyegupAccount.setAdminAllowed(!verified.error&&verified.data?.user?.id===user.id&&verified.data.user.app_metadata?.pyegup_admin===true);queueSave(window.pyegupAccount.snapshot());gate.hidden=true;el('logoutBtn').textContent='로그아웃';message('클라우드 연결 완료');window.pyegupAccount.beginLoginStory();void refreshLeaderboard();void pvpRequest('idle');void bankRequest('claim');if(isAdmin)void refreshApprovals();
 }catch(e){if(version===activeVersion&&uid===user.id){ready=false;showRecovery('계정 연결이 일시적으로 실패했습니다. 저장 데이터 보호를 위해 다시 연결 중입니다.');scheduleRestore();}}finally{if(version===activeVersion)lock(false)} }
 async function exit(){resetBankUI();clearRestoreTimer();retryAttempt=0;resetPvp();window.pyegupAccount.resetShareCounter();resetState=null;resetRevealed=false;gameEpoch=0;paintReset();isAdmin=false;clearAdminUsers();approvalList.replaceChildren();window.pyegupAccount.setAdminAllowed(false);window.pyegupAccount.hideLoginReward();window.pyegupAccount.endLoginStory();++activeVersion;ready=false;uid=null;username='';nickname=null;paintNickname('',0);el('nicknameStatus').textContent='';pending=null;clearTimeout(timer);gate.hidden=false;importBtn.hidden=true;showAuthView('login');lock(false);message(authNotice||'게임 아이디와 비밀번호로 로그인하세요.')}
 sb.auth.onAuthStateChange((event,session)=>{setTimeout(()=>{if(deletingAccount||sessionSwitching||!authBooted)return;if(event==='SIGNED_OUT')void exit();else if((event==='SIGNED_IN'||event==='TOKEN_REFRESHED')&&session?.user)void connectSession(session.user)},0)});
 async function loginAccount(){
 const name=el('authEmail').value.trim().toLowerCase(),password=el('authPassword').value;
 if(!validName(name)){message('아이디는 영문 소문자로 시작하는 4~20자의 영문·숫자·밑줄만 가능합니다.');return}
 if(password.length<8){message('비밀번호는 8자 이상이어야 합니다.');return}
 authNotice='';lock(true);message('로그인 중…');
 try{const {data,error}=await sb.auth.signInWithPassword({email:emailFor(name),password});if(error)throw error;el('authPassword').value='';if(data?.session?.user)await connectSession(data.session.user)}
 catch(e){message(e.code==='invalid_credentials'?'아이디 또는 비밀번호를 확인해 주세요.':'로그인 실패: '+e.message)}finally{lock(false)}
 }
 async function registerAccount(){
 const id=el('registerId').value.trim().toLowerCase(),profileName=el('registerName').value.trim(),gameNickname=el('registerNickname').value.trim(),password=el('registerPassword').value,confirmPassword=el('registerPasswordConfirm').value;
 if(!validName(id)){message('아이디는 영문 소문자로 시작하는 4~20자의 영문·숫자·밑줄만 가능합니다.');return}
 if(!validProfileName(profileName)){message('이름은 필수이며 1~30자로 입력해 주세요.');return}
 if(!validNickname(gameNickname)){message('게임 닉네임은 2~20자로 입력해 주세요.');return}
 if(password.length<8){message('비밀번호는 8자 이상이어야 합니다.');return}
 if(password!==confirmPassword){message('두 비밀번호가 일치하지 않습니다.');return}
 authNotice='';lock(true);message('가입 신청 중…');
 try{
 const {data,error}=await sb.auth.signUp({email:emailFor(id),password,options:{data:{profile_name:profileName,game_nickname:gameNickname}}});
 if(error)throw error;
 if(!data.session)throw Error('가입이 완료되지 않았습니다. 이미 존재하는 아이디인지 확인하거나 관리자에게 문의하세요.');
 el('authEmail').value=id;el('signupForm').reset();showAuthView('login');authNotice='가입 신청 완료! 관리자 승인 후 로그인할 수 있습니다.';message(authNotice);
 }catch(e){message(e.code==='user_already_exists'||e.code==='email_exists'?'이미 등록된 아이디입니다. 로그인하거나 다른 아이디를 사용해 주세요.':'회원가입 실패: '+e.message)}finally{lock(false)}
 }
 el('loginForm').addEventListener('submit',e=>{e.preventDefault();if(!login.disabled)void loginAccount()});
 el('signupForm').addEventListener('submit',e=>{e.preventDefault();if(!register.disabled)void registerAccount()});
 signup.onclick=()=>{el('registerId').value=el('authEmail').value.trim().toLowerCase();el('authPassword').value='';showAuthView('signup');message('새 계정 정보를 입력하세요.');el('registerId').focus()};
 back.onclick=()=>{el('authEmail').value=el('registerId').value.trim().toLowerCase();el('signupForm').reset();showAuthView('login');message('게임 아이디와 비밀번호로 로그인하세요.');el('authEmail').focus()};
 el('logoutBtn').onclick=async()=>{if(!confirm('로그아웃할까요?'))return;window.pyegupAccount.saveNow();clearTimeout(timer);await flush();sessionSwitching=true;clearRestoreTimer();try{const {error}=await sb.auth.signOut({scope:'local'});if(error)throw error;await exit();el('settings').close();window.pyegupAccount.resetForAccount()}catch(e){alert('로그아웃 실패: '+e.message)}finally{sessionSwitching=false}};
 const importOld=async()=>{if(!ready||!uid||!legacySave||gameEpoch>0||window.pyegupAccount.snapshot().bankRevision>0){alert('가져올 기존 저장 데이터가 없습니다.');return}
 if(!confirm('현재 계정의 클라우드 저장을 기존 기기 저장 데이터로 덮어쓸까요?'))return;
 window.pyegupAccount.loadCloud(legacySave,true);queueSave(window.pyegupAccount.snapshot());await flush();el('settings').close();message('기존 진행 상황 가져오기 완료')};
 importBtn.onclick=()=>void importOld();
 function paintReset(){
  el('secretResetPanel').hidden=!(ready&&resetRevealed&&resetState?.status==='unused');
  el('globalResetReview').hidden=!(isAdmin&&resetState?.status==='pending');
  el('globalResetRequester').textContent=resetState?.status==='pending'?'요청자: '+(resetState.requester||'사용자'):'';
  el('settingsBtn').classList.toggle('reset-review-badge',isAdmin&&resetState?.status==='pending');
 }
 function applyResetInfo(info){
  if(!info||!Number.isInteger(info.epoch)||info.epoch<gameEpoch)return;
  if(resetState?.status&&resetState.status!=='unused'&&info.status==='unused')return;
  if(['approved','rejected'].includes(resetState?.status)&&info.status==='pending')return;
  const changed=info.epoch!==gameEpoch;resetState=info;
  if(changed&&ready){
   resetBankUI();ready=false;pending=null;clearTimeout(timer);gameEpoch=info.epoch;resetRevealed=false;legacySave=null;importBtn.hidden=true;resetPvp();
   if(el('settings').open)el('settings').close();
   window.pyegupAccount.clearDeletedAccount();window.pyegupAccount.setAdminAllowed(isAdmin);window.pyegupLeaderboard?.setRows?.([]);
   ready=true;window.pyegupAccount.saveNow();window.pyegupAccount.beginLoginStory();
   el('message').textContent='관리자 승인으로 모든 게임 진행이 초기화되었습니다.';void refreshLeaderboard();
  }else gameEpoch=info.epoch;
  if(info.status!=='unused')resetRevealed=false;paintReset();
 }
 async function refreshResetInfo(){
  if(!ready||!uid||resetBusy)return null;const target=uid,version=activeVersion;
  const {data,error}=await sb.rpc('pyegup_reset_info');
  if(error||uid!==target||version!==activeVersion||!ready)return null;
  applyResetInfo(data);return data;
 }
 async function revealReset(){
  if(!ready||!uid)return false;
  const info=await refreshResetInfo();if(!info){el('message').textContent='서버 상태를 확인하지 못했습니다.';return true}
  if(info.status!=='unused'){el('message').textContent='서버 전체 초기화 요청은 이미 사용되었습니다.';return true}
  resetRevealed=true;paintReset();window.pyegupAccount.discoverReset();if(!el('settings').open)el('settings').showModal();return true;
 }
 el('secretResetRequest').onclick=async()=>{
  if(!ready||resetBusy||resetState?.status!=='unused')return;
  if(!confirm('서버 전체에서 단 한 번만 사용할 수 있는 초기화 요청을 관리자에게 보낼까요? 관리자 승인 전에는 아무 데이터도 삭제되지 않습니다.'))return;
  resetBusy=true;const target=uid;el('secretResetRequest').disabled=true;
  try{const {data,error}=await sb.rpc('pyegup_request_reset');if(error)throw error;if(uid!==target)return;applyResetInfo(data);alert('초기화 요청 상태: '+(data.status==='pending'?'관리자 승인 대기':data.status==='approved'?'승인 완료':'거절'))}
  catch(e){alert('요청 실패: '+e.message)}finally{resetBusy=false;el('secretResetRequest').disabled=false}
 };
 async function reviewReset(accept){
  if(!ready||!isAdmin||resetBusy||resetState?.status!=='pending')return;
  if(accept){if(prompt('모든 계정의 게임 진행을 초기화합니다. 계정 정보는 유지됩니다. 실행하려면 초기화라고 입력하세요.')!=='초기화')return;if(!confirm('정말 모든 플레이어의 게임 진행을 삭제할까요?'))return}
  else if(!confirm('요청을 거절할까요? 이 서버에서는 이후 다시 요청할 수 없습니다.'))return;
  resetBusy=true;const target=uid;el('approveGlobalReset').disabled=true;el('rejectGlobalReset').disabled=true;
  try{const {data,error}=await sb.rpc('pyegup_review_reset',{p_accept:accept,p_confirm:accept?'RESET ALL':''});if(error)throw error;if(uid!==target)return;applyResetInfo(data);if(!accept)alert('초기화 요청을 거절했습니다.')}
  catch(e){alert('처리 실패: '+e.message)}finally{resetBusy=false;el('approveGlobalReset').disabled=false;el('rejectGlobalReset').disabled=false}
 }
 el('approveGlobalReset').onclick=()=>void reviewReset(true);
 el('rejectGlobalReset').onclick=()=>void reviewReset(false);
 el('settingsBtn').addEventListener('click',()=>void refreshResetInfo());
 setInterval(()=>{if(ready)void refreshResetInfo()},10000);

 async function refreshNickname(){
  if(!ready||!uid||nicknameBusy)return;const target=uid;
  const {data,error}=await sb.rpc('pyegup_approval_status');
  if(!error&&uid===target&&ready&&data?.status==='approved')paintNickname(data.nickname,data.nickname_remaining)
 }
 el('settingsBtn').addEventListener('click',()=>{el('nicknameStatus').textContent='';void refreshNickname()});
 el('nicknameChangeBtn').onclick=async()=>{
  if(!ready||!uid||nicknameBusy)return;
  const target=uid,input=el('nicknameInput'),msg=el('nicknameStatus'),name=input.value.trim();
  if(!validNickname(name)){msg.textContent='닉네임은 2~20자로 입력해 주세요.';return}
  if(name===nickname){msg.textContent='현재 닉네임과 동일합니다.';return}
  if(nicknameRemaining<=0){msg.textContent='닉네임 변경 횟수를 모두 사용했습니다.';return}
  if(!confirm('닉네임을 '+name+'(으)로 변경할까요? 남은 변경 횟수 1회가 사용됩니다.'))return;
  nicknameBusy=true;el('nicknameChangeBtn').disabled=true;input.disabled=true;msg.textContent='변경 중…';
  try{
   const {data,error}=await sb.rpc('pyegup_change_nickname',{p_nickname:name});
   if(error)throw error;if(uid!==target||!ready)return;
   paintNickname(data.nickname,data.nickname_remaining);msg.textContent='닉네임을 변경했습니다.';void refreshLeaderboard();
  }catch(e){if(uid===target&&ready){msg.textContent=e.message?.includes('NICKNAME_LIMIT')?'닉네임 변경 횟수를 모두 사용했습니다.':'변경 실패: '+e.message}}
  finally{nicknameBusy=false;if(uid===target&&ready){input.disabled=nicknameRemaining===0;el('nicknameChangeBtn').disabled=nicknameRemaining===0;void refreshNickname()}}
 };

 const deleteDialog=el('deleteAccountDialog'),deleteForm=el('deleteAccountForm'),deleteStatus=el('deleteAccountStatus'),deleteId=el('deleteAccountId'),deletePass=el('deleteAccountPassword'),deleteConfirm=el('deleteAccountConfirm'),deleteCancel=el('cancelDeleteAccount'),deleteSubmit=el('confirmDeleteAccount');
 function openDeleteDialog(){
  if(deletingAccount||deleteDialog.open)return;
  deleteForm.reset();deleteId.value=ready?username:el('authEmail').value.trim().toLowerCase();deleteId.readOnly=ready;
  deleteStatus.textContent='';deleteDialog.showModal();deletePass.focus();
 }
 el('deleteAccountBtn').onclick=openDeleteDialog;
 el('deleteFromLogin').onclick=openDeleteDialog;
 deleteCancel.onclick=()=>{if(!deletingAccount)deleteDialog.close()};
 deleteDialog.addEventListener('cancel',e=>{if(deletingAccount)e.preventDefault()});
 deleteDialog.addEventListener('close',()=>{deletePass.value='';deleteConfirm.value=''});
 deleteForm.addEventListener('submit',async e=>{
  e.preventDefault();if(deletingAccount)return;
  const name=deleteId.value.trim().toLowerCase(),password=deletePass.value,wasReady=ready,oldUid=uid;
  if(!validName(name)||!password||deleteConfirm.value.trim()!=='삭제'){deleteStatus.textContent='아이디와 비밀번호를 확인하고 삭제를 입력하세요.';return}
  if(wasReady&&name!==username){deleteStatus.textContent='현재 로그인한 계정만 삭제할 수 있습니다.';return}
  if(!confirm('이 계정의 모든 진행 정보가 영구 삭제됩니다. 정말 삭제할까요?'))return;
  deletingAccount=true;deleteCancel.disabled=true;deleteSubmit.disabled=true;deleteId.disabled=true;deletePass.disabled=true;deleteConfirm.disabled=true;
  deleteStatus.textContent='비밀번호 확인 중…';
  let signedIn=false,deleted=false;
  try{
   const {data,error}=await sb.auth.signInWithPassword({email:emailFor(name),password});
   if(error)throw error;signedIn=true;
   if(!data.session||!data.user||(wasReady&&data.user.id!==oldUid))throw Error('ACCOUNT_MISMATCH');
   deletePass.value='';deleteStatus.textContent='계정 삭제 중…';
   const result=await sb.rpc('pyegup_delete_self',{p_confirm:'DELETE'});
   if(result.error)throw result.error;if(result.data!==true)throw Error('계정 삭제 완료 여부를 확인할 수 없습니다.');
   deleted=true;ready=false;pending=null;clearTimeout(timer);++activeVersion;
   authNotice='계정이 삭제되었습니다.';legacySave=null;
   try{await sb.auth.signOut({scope:'local'})}catch{}
   await exit();window.pyegupAccount.clearDeletedAccount();window.pyegupLeaderboard?.setRows?.([]);
   el('authEmail').value='';el('authPassword').value='';if(el('settings').open)el('settings').close();deleteDialog.close();message(authNotice);
  }catch(err){
   const code=err.message||'';
   deleteStatus.textContent=code.includes('LAST_ADMIN')?'유일한 관리자 계정은 삭제할 수 없습니다.':code.includes('REAUTH_REQUIRED')?'다시 비밀번호를 입력해 주세요.':err.code==='invalid_credentials'?'아이디 또는 비밀번호가 올바르지 않습니다.':'계정 삭제 실패: '+code;
   if(signedIn&&!wasReady&&!deleted){try{await sb.auth.signOut({scope:'local'})}catch{}}
  }finally{
   deletePass.value='';deleteCancel.disabled=false;deleteSubmit.disabled=false;deleteId.disabled=false;deletePass.disabled=false;deleteConfirm.disabled=false;deletingAccount=false;
  }
 });

 const adminUsersPanel=el('adminUsersPanel'),adminUsersList=el('adminUsersList');
 let userListRequest=0;
 function clearAdminUsers(){userListRequest++;adminUsersPanel.hidden=true;adminUsersList.replaceChildren();el('adminUsersToggle').textContent='사용자 목록 보기';}
 async function refreshAdminUsers(){
  if(!ready||!isAdmin||adminUsersPanel.hidden)return;
  const target=uid,request=++userListRequest;
  adminUsersList.textContent='불러오는 중…';
  const {data,error}=await sb.rpc('pyegup_admin_user_list');
  if(uid!==target||!ready||!isAdmin||adminUsersPanel.hidden||request!==userListRequest)return;
  adminUsersList.replaceChildren();
  if(error){adminUsersList.textContent='사용자 목록을 불러오지 못했습니다.';return}
  const rows=Array.isArray(data)?data:[];
  const count=document.createElement('p');count.textContent='전체 '+rows.length+'명';adminUsersList.append(count);
  for(const row of rows){
   const card=document.createElement('div');card.className='approval-card';
   const name=document.createElement('strong');name.textContent=row.name||'이름 미등록';
   const info=document.createElement('p');info.textContent='아이디: '+row.username+' / 닉네임: '+(row.nickname||'미등록');
   const status=document.createElement('p');status.textContent='가입 상태: '+({approved:'승인 완료',pending:'승인 대기',rejected:'거절'}[row.status]||'확인 필요');
   card.append(name,info,status);adminUsersList.append(card);
  }
 }
 el('adminUsersToggle').onclick=()=>{if(!ready||!isAdmin)return;if(!adminUsersPanel.hidden){clearAdminUsers();return}adminUsersPanel.hidden=false;el('adminUsersToggle').textContent='사용자 목록 닫기';void refreshAdminUsers()};
 el('adminUsersRefresh').onclick=()=>void refreshAdminUsers();
 el('settings').addEventListener('close',clearAdminUsers);
 const approvalList=el('approvalList');
 async function refreshApprovals(){
  if(!ready||!isAdmin)return;
  const target=uid;const {data,error}=await sb.rpc('pyegup_pending_approvals');
  if(uid!==target||!ready||!isAdmin)return;
  approvalList.replaceChildren();
  if(error){approvalList.textContent='가입 요청 확인 실패: '+error.message;return}
  el('settingsBtn').classList.toggle('approval-badge',!!data?.length);
  if(!data?.length){approvalList.textContent='대기 중인 신청이 없습니다.';return}
  for(const row of data){
   const card=document.createElement('div');card.className='approval-card';const info=document.createElement('p');info.textContent='이름: '+row.name+' / 아이디: '+row.username+' / 닉네임: '+row.nickname;card.append(info);
   for(const accept of [true,false]){
    const b=document.createElement('button');b.type='button';b.textContent=accept?'수락':'거절';b.onclick=async()=>{if(!confirm(row.username+' 가입을 '+(accept?'수락':'거절')+'할까요?'))return;for(const child of card.querySelectorAll('button'))child.disabled=true;const {error}=await sb.rpc('pyegup_review_approval',{p_id:row.id,p_accept:accept});if(error)alert(error.message);void refreshApprovals()};card.append(b)
   }approvalList.append(card)
  }
 }
 el('approvalRefresh').onclick=()=>void refreshApprovals();
 el('settingsBtn').addEventListener('click',()=>void refreshApprovals());
 setInterval(()=>{if(isAdmin&&ready)void refreshApprovals()},15000);
 const dlg=el('pvpDialog'),tap=el('pvpTap'),join=el('pvpJoin'),cancel=el('pvpCancel');
 let pvp=null,localScore=0,offset=0,pvpBusy=false,pvpGeneration=0;
 function resetPvp(){pvpGeneration++;pvp=null;localScore=0;pvpBusy=false;if(dlg.open)dlg.close();paintPvp()}
 function paintPvp(){
  const state=pvp?.state||'idle', now=Date.now()+offset;
  const running=state==='match', start=running?Date.parse(pvp.starts):0,end=running?Date.parse(pvp.ends):0;
  const left=running?Math.max(0,(end-now)/1000):state==='finished'?0:20;
  el('pvpOwn').textContent=running?Math.max(localScore,pvp.own):state==='finished'?pvp.own:0;
  el('pvpOther').textContent=(running||state==='finished')?pvp.other:0;
  el('pvpOpponent').textContent=pvp?.opponent||'상대';
  el('pvpTimer').textContent=running&&now<start?'시작 '+Math.ceil((start-now)/1000):left.toFixed(1)+'초';
  el('pvpTimeBar').style.width=(left/20*100)+'%';
  tap.disabled=!ready||!running||now<start||now>=end;
  join.hidden=running||state==='queue';join.disabled=pvpBusy||!ready;join.textContent=state==='finished'?'다시 대결':'상대 찾기';
  cancel.hidden=state!=='queue';cancel.disabled=pvpBusy;
  el('pvpClose').disabled=running;
  el('pvpStatus').textContent=state==='queue'?'상대를 찾는 중…':running?now<start?'잠시 후 시작!':now<end?'최대한 많이 터치하세요!':'서버에서 결과 확인 중…':state==='finished'?({win:'승리! 보석 5개 획득!',lose:'패배! 다시 도전해 보세요.',draw:'무승부!',none:'보상 조건 미충족 · 두 사람 모두 10회 이상 터치해야 합니다.'}[pvp.result]||'대결 종료'):'상대보다 많이 터치하면 보석 5개!';
 }
 async function pvpRequest(action){
  if(!ready||!uid||pvpBusy)return;
  const generation=pvpGeneration,target=uid; pvpBusy=true;
  try{
   const {data,error}=await sb.rpc('pyegup_pvp',{p_action:action,p_match:pvp?.id||null,p_score:localScore});
   if(error)throw error;
   if(generation!==pvpGeneration||target!==uid)return;
   if(data?.id!==pvp?.id)localScore=data?.own||0;
   pvp=data;offset=Date.parse(data.now)-Date.now();
   if(window.pyegupAccount.applyPvpRewards(data.reward_total))await window.pyegupCloud.flushNow();
   paintPvp();
  }catch(e){if(target===uid&&generation===pvpGeneration)el('pvpStatus').textContent='연결 오류: '+e.message}
  finally{if(generation===pvpGeneration)pvpBusy=false}
 }
 el('pvpOpen').onclick=()=>{if(!ready)return;dlg.showModal();paintPvp();void pvpRequest(pvp?.state==='queue'||pvp?.state==='match'?'sync':'idle')};
 el('pvpClose').onclick=()=>{if(pvp?.state==='match')return;if(pvp?.state==='queue')void pvpRequest('cancel');dlg.close()};
 dlg.addEventListener('cancel',e=>{if(pvp?.state==='match')e.preventDefault();else if(pvp?.state==='queue')void pvpRequest('cancel')});
 join.onclick=()=>void pvpRequest('join');
 cancel.onclick=()=>void pvpRequest('cancel');
 tap.addEventListener('click',e=>{if(!e.isTrusted||tap.disabled)return;localScore++;paintPvp();tap.classList.remove('pvp-hit');void tap.offsetWidth;tap.classList.add('pvp-hit')});
 setInterval(()=>{if(dlg.open){if(pvp?.state==='queue'||pvp?.state==='match')void pvpRequest('sync');else paintPvp()}},700);
 setInterval(()=>{if(dlg.open)paintPvp()},60);
 setInterval(()=>{if(ready&&!dlg.open)void pvpRequest('idle')},15000);

 const bankDialog=el('communityBankDialog');
 let bankGeneration=0,bankMessage='';
 function resetBankUI(){bankGeneration++;bankBusy=false;bankData=null;bankMessage='';if(bankDialog.open)bankDialog.close();paintBank()}
 function paintBank(){
  const value=bankData?Number(bankData.balance):null;
  el('bankTotal').textContent=value===null?'—':value.toLocaleString('ko-KR');
  const pile=el('bankPile'),n=value===null?0:Math.min(42,Math.max(0,value));
  pile.style.setProperty('--token-size',n<=10?'26px':n<=22?'19px':'13px');
  if(pile.childElementCount!==n){
   pile.replaceChildren();
   for(let i=0;i<n;i++){const token=document.createElement('i');token.className='bank-token';token.style.setProperty('--turn',((i*37)%55-27)+'deg');pile.append(token)}
  }
  el('bankOverflow').textContent=value>42?'+'+(value-42).toLocaleString('ko-KR'):'';
  const state=window.pyegupAccount.snapshot(),target=(Number(bankData?.claimed_milestones)||0)*3+3;
  el('bankMilestone').textContent='내 재입학 '+state.prestiges+'회 · 다음 보상 '+target+'회';
  el('bankDonate').disabled=bankBusy||!ready||!bankData||state.mana<8||!window.pyegupAccount.bankAvailable();
  el('bankDonate').textContent='보석 8개 기부';
  el('bankRefresh').disabled=bankBusy||!ready;
  el('bankClose').disabled=bankBusy;
  el('bankStatus').textContent=bankMessage;
 }
 async function recoverBankState(){
  const target=uid,epoch=gameEpoch;
  if(!target)return;
  const {data,error}=await sb.from('game_saves').select('state,reset_epoch').eq('user_id',target).maybeSingle();
  if(error||!data||target!==uid||epoch!==gameEpoch||data.reset_epoch!==epoch)return;
  pending=null;window.pyegupAccount.loadCloud(data.state);bankMessage='다른 저장 기록과 동기화했습니다. 다시 확인하세요.';paintBank();
 }
 async function bankRequest(action){
  if(!ready||!uid||bankBusy||!window.pyegupAccount.bankAvailable())return;
  const target=uid,epoch=gameEpoch,generation=bankGeneration;bankBusy=true;bankMessage='';paintBank();
  try{
   if(action!=='status'){
    bankSaveFailed=false;queueSave(window.pyegupAccount.snapshot());clearTimeout(timer);await flush(true);
    if(bankSaveFailed)throw Error('SAVE_REQUIRED');
   }
   if(target!==uid||epoch!==gameEpoch||generation!==bankGeneration)return;
   const before=window.pyegupAccount.snapshot().bankRevision||0;
   const {data,error}=await sb.rpc('pyegup_community_bank',{p_action:action,p_expected:before});
   if(error)throw error;
   if(target!==uid||epoch!==gameEpoch||generation!==bankGeneration||data.epoch!==epoch)return;
   bankData=data;
   const delta=Number(data.delta), revision=Number(data.revision);
   if(delta!==0){
    if(!window.pyegupAccount.applyBankTransfer(before,revision,delta)){await recoverBankState()}
    bankMessage=delta<0?'기부 완료! 공동 저금통에 보석 8개를 넣었습니다.':'재입학 보상으로 보석 '+delta.toLocaleString('ko-KR')+'개를 받았습니다.';
   }else if(revision!==before){await recoverBankState()}
  }catch(e){
   if(target===uid&&epoch===gameEpoch&&generation===bankGeneration){
    if(e.message?.includes('BANK_SYNC_REQUIRED'))await recoverBankState();
    else bankMessage=e.message?.includes('INSUFFICIENT_GEMS')?'보석이 부족합니다.':'저금통 연결 실패. 저장 후 다시 시도하세요.';
   }
  }finally{
   if(target===uid&&epoch===gameEpoch&&generation===bankGeneration){bankBusy=false;paintBank();if(pending)void flush()}
  }
 }
 el('bankOpen').onclick=()=>{if(!ready)return;if(!bankDialog.open)bankDialog.showModal();paintBank();void bankRequest('claim')};
 el('bankDonate').onclick=()=>{if(!ready||bankBusy||!confirm('보석 8개를 공동 저금통에 기부할까요? 기부는 선택이며 유물 획득과 관계없습니다.'))return;void bankRequest('donate')};
 el('bankRefresh').onclick=()=>void bankRequest('claim');
 el('bankClose').onclick=()=>{if(!bankBusy)bankDialog.close()};
 bankDialog.addEventListener('cancel',e=>{if(bankBusy)e.preventDefault()});
 setInterval(()=>{if(ready&&bankDialog.open&&!bankBusy)void bankRequest('status')},7000);

 authBooted=true;void restoreSession();

}
