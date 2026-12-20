import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.49.10';
const el=id=>document.getElementById(id),gate=el('authGate'),status=el('authStatus');
const login=el('loginBtn'),signup=el('signupBtn'),importBtn=el('importLocalBtn'),register=el('registerBtn'),back=el('backToLoginBtn');
const cfg=window.PYEGUP_SUPABASE_CONFIG;
const legacySave=window.pyegupAccount?.getLocal();
const message=t=>status.textContent=t;
const lock=busy=>{login.disabled=busy;signup.disabled=busy;importBtn.disabled=busy;register.disabled=busy;back.disabled=busy};
function showAuthView(mode){const isSignup=mode==='signup';el('loginForm').hidden=isSignup;el('signupForm').hidden=!isSignup;el('authTitle').textContent=isSignup?'폐급 키우기 · 회원가입':'폐급 키우기 · 로그인';gate.setAttribute('aria-label',isSignup?'계정 회원가입':'계정 로그인');}
if(!cfg?.url||!cfg?.anonKey||!cfg?.authDomain||!/^https:\/\//.test(cfg.url)||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(cfg.authDomain)){
 message('Supabase 연결 설정이 필요합니다. 관리자가 supabase-config.js를 설정해야 합니다.');lock(true);
}else{
 const sb=createClient(cfg.url,cfg.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 let uid=null,ready=false,pending=null,timer=null,saving=Promise.resolve(),activeVersion=0,username='',nickname=null;
 const emailFor=name=>name+'@'+cfg.authDomain;
 async function refreshLeaderboard(){if(!uid||!ready)return;const {data,error}=await sb.from('game_leaderboard').select('username,nickname,net_worth,growth_per_second,updated_at').limit(1000);if(error){window.pyegupLeaderboard?.setError(error.message);return}window.pyegupLeaderboard?.setRows((data||[]).map(row=>({...row,username:row.nickname||row.username,net_worth:Number(row.net_worth),growth_per_second:Number(row.growth_per_second)})))}
 const validName=name=>/^[a-z][a-z0-9_]{3,19}$/.test(name);
 const validNickname=name=>typeof name==='string'&&name===name.trim()&&Array.from(name).length>=2&&Array.from(name).length<=20&&!/[\u0000-\u001f\u007f-\u009f]/.test(name);
 const validProfileName=name=>Array.from(name).length<=30&&!/[\u0000-\u001f\u007f-\u009f]/.test(name);
 function queueSave(data){if(!ready||!uid)return;pending=data;clearTimeout(timer);timer=setTimeout(()=>void flush(),1800)}
 async function flush(){if(!ready||!uid||!pending)return saving;const data=pending,target=uid;pending=null;
 saving=saving.catch(()=>{}).then(async()=>{if(uid!==target||!ready)return;const {error}=await sb.from('game_saves').upsert({user_id:target,state:data,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)throw error;const total=window.pyegupLeaderboard?.snapshot?.();if(total){const {error:rankErr}=await sb.from('game_leaderboard').upsert({user_id:target,username,nickname,net_worth:total.net_worth,growth_per_second:total.growth_per_second,updated_at:new Date().toISOString()},{onConflict:'user_id'});if(rankErr)throw rankErr}}).catch(e=>{if(uid===target){pending=data;message('클라우드 저장 실패: '+e.message)}});return saving}
 window.pyegupCloud={get ready(){return ready},queueSave,flushNow:()=>{clearTimeout(timer);return flush()},refreshLeaderboard:()=>void refreshLeaderboard()};
 async function enter(user){const version=++activeVersion;ready=false;window.pyegupAccount.setAdminAllowed(false);window.pyegupAccount.hideLoginReward();uid=user.id;username=(user.email||'').split('@')[0];nickname=null;lock(true);showAuthView('login');gate.hidden=false;message('계정 진행 상황 불러오는 중…');
 try{const [{data,error},verified]=await Promise.all([sb.from('game_saves').select('state').eq('user_id',user.id).maybeSingle(),sb.auth.getUser()]);if(error)throw error;if(version!==activeVersion||uid!==user.id)return;
 const storedNickname=(verified.data?.user?.id===user.id?verified.data.user:user).user_metadata?.game_nickname;nickname=validNickname(storedNickname)?storedNickname:null;
 if(data?.state)window.pyegupAccount.loadCloud(data.state);else window.pyegupAccount.resetForAccount();
 importBtn.hidden=!legacySave;ready=true;window.pyegupAccount.setAdminAllowed(!verified.error&&verified.data?.user?.id===user.id&&verified.data.user.app_metadata?.pyegup_admin===true);queueSave(window.pyegupAccount.snapshot());gate.hidden=true;el('logoutBtn').textContent='로그아웃';message('클라우드 연결 완료');window.pyegupAccount.offerLoginReward();void refreshLeaderboard();
 }catch(e){message('클라우드 불러오기 실패: '+e.message+' — 데이터 보호를 위해 게임을 잠갔습니다.');ready=false;}finally{lock(false)} }
 async function exit(){window.pyegupAccount.setAdminAllowed(false);window.pyegupAccount.hideLoginReward();++activeVersion;ready=false;uid=null;username='';nickname=null;pending=null;clearTimeout(timer);gate.hidden=false;importBtn.hidden=true;showAuthView('login');lock(false);message('게임 아이디와 비밀번호로 로그인하세요.')}
 sb.auth.onAuthStateChange((event,session)=>{setTimeout(()=>{if(event==='SIGNED_OUT')void exit();else if(event==='INITIAL_SESSION'||event==='SIGNED_IN'){if(session?.user&&(!ready||uid!==session.user.id))void enter(session.user);else if(!session?.user)void exit()}},0)});
 async function loginAccount(){
 const name=el('authEmail').value.trim().toLowerCase(),password=el('authPassword').value;
 if(!validName(name)){message('아이디는 영문 소문자로 시작하는 4~20자의 영문·숫자·밑줄만 가능합니다.');return}
 if(password.length<8){message('비밀번호는 8자 이상이어야 합니다.');return}
 lock(true);message('로그인 중…');
 try{const {error}=await sb.auth.signInWithPassword({email:emailFor(name),password});if(error)throw error;el('authPassword').value=''}
 catch(e){message(e.code==='invalid_credentials'?'아이디 또는 비밀번호를 확인해 주세요.':'로그인 실패: '+e.message)}finally{lock(false)}
 }
 async function registerAccount(){
 const id=el('registerId').value.trim().toLowerCase(),profileName=el('registerName').value.trim(),gameNickname=el('registerNickname').value.trim(),password=el('registerPassword').value,confirmPassword=el('registerPasswordConfirm').value;
 if(!validName(id)){message('아이디는 영문 소문자로 시작하는 4~20자의 영문·숫자·밑줄만 가능합니다.');return}
 if(!validProfileName(profileName)){message('이름은 30자 이하로 입력해 주세요.');return}
 if(!validNickname(gameNickname)){message('게임 닉네임은 2~20자로 입력해 주세요.');return}
 if(password.length<8){message('비밀번호는 8자 이상이어야 합니다.');return}
 if(password!==confirmPassword){message('두 비밀번호가 일치하지 않습니다.');return}
 lock(true);message('회원가입 중…');
 try{
 const {data,error}=await sb.auth.signUp({email:emailFor(id),password,options:{data:{profile_name:profileName||null,game_nickname:gameNickname}}});
 if(error)throw error;
 if(!data.session)throw Error('가입이 완료되지 않았습니다. 이미 존재하는 아이디인지 확인하거나 관리자에게 문의하세요.');
 el('authEmail').value=id;el('signupForm').reset();showAuthView('login');message('회원가입 완료! 게임을 불러오는 중…');
 }catch(e){message(e.code==='user_already_exists'||e.code==='email_exists'?'이미 등록된 아이디입니다. 로그인하거나 다른 아이디를 사용해 주세요.':'회원가입 실패: '+e.message)}finally{lock(false)}
 }
 el('loginForm').addEventListener('submit',e=>{e.preventDefault();if(!login.disabled)void loginAccount()});
 el('signupForm').addEventListener('submit',e=>{e.preventDefault();if(!register.disabled)void registerAccount()});
 signup.onclick=()=>{el('registerId').value=el('authEmail').value.trim().toLowerCase();el('authPassword').value='';showAuthView('signup');message('새 계정 정보를 입력하세요.');el('registerId').focus()};
 back.onclick=()=>{el('authEmail').value=el('registerId').value.trim().toLowerCase();el('signupForm').reset();showAuthView('login');message('게임 아이디와 비밀번호로 로그인하세요.');el('authEmail').focus()};
 el('logoutBtn').onclick=async()=>{if(!confirm('로그아웃할까요?'))return;window.pyegupAccount.saveNow();clearTimeout(timer);await flush();await sb.auth.signOut();el('settings').close();window.pyegupAccount.resetForAccount()};
 const importOld=async()=>{if(!ready||!uid||!legacySave){alert('가져올 기존 저장 데이터가 없습니다.');return}
 if(!confirm('현재 계정의 클라우드 저장을 기존 기기 저장 데이터로 덮어쓸까요?'))return;
 window.pyegupAccount.loadCloud(legacySave,true);queueSave(window.pyegupAccount.snapshot());await flush();el('settings').close();message('기존 진행 상황 가져오기 완료')};
 importBtn.onclick=()=>void importOld();
}
