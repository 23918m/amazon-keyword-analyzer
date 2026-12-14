const groupNames = {'four-six':'4/6位','1500j':'1500J','4000j-square':'4000J方孔','4000j-switches':'4000J独立开关','double-row-15a':'双排15A',legacy:'旧版未分组'};
const kinds = {ads:'广告报告',library:'Listing 词库',negatives:'否词库',attributes:'自定义属性',settings:'分析设置'};
const originalKey = '4000j-switches.original';
const mainKey = 'cloud/head.json';
const digestPattern = /^[0-9a-f]{64}$/;
const snapshotPattern = /^[0-9]{13}-[0-9a-f-]{36}$/;
const json = (v,status=200) => Response.json(v,{status,headers:{'Cache-Control':'private, no-store'}});
function problem(status,msg){throw Object.assign(new Error(msg),{status});}
async function digest(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
}
async function keepBlob(bucket,bytes){
  const hash=await digest(bytes);
  // Independent immutable copies for live reads and for recovering backups.
  await Promise.all(['cloud/data/','backup/data/'].map(prefix=>bucket.put(prefix+hash,bytes,{onlyIf:{etagDoesNotMatch:'*'}})));
  return hash;
}
function validateEntry(key,value){
  if(typeof key!=='string')return false;
  const [group,kind,...rest]=key.split('.');
  if(rest.length || !Object.hasOwn(groupNames,group) || !Object.hasOwn(kinds,kind)) return false;
  if(kind==='settings') return value && Number.isFinite(value.target) && Number.isFinite(value.min);
  if(kind==='negatives') return Array.isArray(value) && value.every(x=>x && ['exact','phrase'].includes(x.type) && typeof x.term==='string');
  if(kind==='attributes') return Array.isArray(value) && value.every(x=>typeof x==='string');
  const metrics=['clicks','spend','sales','orders','impressions'];
  return value && Array.isArray(value.rows) && value.rows.length>0 &&
    value.rows.every(row=>row && typeof row.query==='string' && row.query.trim() &&
      (kind!=='ads' || metrics.every(field=>row[field]==null || Number.isFinite(row[field]))));
}
async function takeSnapshot(bucket,records,label){
  const time=new Date();
  const id=String(9999999999999-time.getTime())+'-'+crypto.randomUUID();
  const snap={schema:1,id,time:time.toISOString(),label,records};
  await bucket.put('backup/history/'+id,JSON.stringify(snap),{customMetadata:{time:snap.time,label:encodeURIComponent(label)}});
  return snap;
}
async function readHead(bucket){
  let head=await bucket.get(mainKey);
  if(!head){
    const records={};
    for(const [key,file] of [['4000j-switches.ads','current.json'],[originalKey,'original.xlsx']]){
      const item=await bucket.get('ads/4000j-switches/'+file);
      if(!item) problem(503,'恢复原始云端报告时失败，请重试。');
      records[key]=await keepBlob(bucket,await item.arrayBuffer());
    }
    const snap=await takeSnapshot(bucket,records,'原始广告报告与 Excel 备份');
    await bucket.put(mainKey,JSON.stringify(snap),{onlyIf:{etagDoesNotMatch:'*'}});
    head=await bucket.get(mainKey);
  }
  return {etag:head.etag,state:await head.json()};
}
async function findSnap(bucket,id){
  if(!snapshotPattern.test(id)) problem(404,'找不到备份。');
  const obj=await bucket.get('backup/history/'+id);
  if(!obj) problem(404,'找不到备份。');
  return obj.json();
}
async function editCloud(bucket,body){
  const {key,mode,value,base}=body;
  if(!['edit','migration'].includes(mode) || !validateEntry(key,value)) problem(400,'数据格式不正确。');
  const bytes=new TextEncoder().encode(JSON.stringify(value));
  if(bytes.byteLength>12*1024*1024) problem(413,'单份数据超过 12 MB。');
  const hash=await keepBlob(bucket,bytes);
  const [group,kind]=key.split('.');
  const label=groupNames[group]+' · '+kinds[kind];
  for(let attempt=0;attempt<5;attempt++){
    const {state,etag}=await readHead(bucket);
    const previous=state.records[key]??null;
    if(previous===hash) return json({hash,active:true});
    const conflict=mode==='migration' && previous!==null;
    if(!conflict && previous!==(base??null)) problem(409,'此项已在另一处更新，请刷新后重试。');
    const snap=await takeSnapshot(bucket,{...state.records,[key]:hash},(conflict?'浏览器副本 · ':'保存 · ')+label);
    if(conflict) return json({hash,active:false,backup:snap.id});
    if(await bucket.put(mainKey,JSON.stringify(snap),{onlyIf:{etagMatches:etag}})) return json({hash,active:true,backup:snap.id});
  }
  problem(409,'其他设备正在同步，请重试。');
}
function backupDownload(bucket,snap){
  async function* parts(){
    const utf8=new TextEncoder();
    yield utf8.encode(JSON.stringify({format:'keyword-studio-backup',schema:1,id:snap.id,time:snap.time,label:snap.label}).slice(0,-1)+',"records":{');
    let sep='';
    for(const [key,hash] of Object.entries(snap.records)){
      const obj=await bucket.get('backup/data/'+hash);
      if(!obj) throw Error('Backup object not found.');
      yield utf8.encode(sep+JSON.stringify(key)+':');sep=',';
      if(key===originalKey){
        const bytes=new Uint8Array(await obj.arrayBuffer());
        let binary='';
        for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
        yield utf8.encode(JSON.stringify({filename:'金属独立开关-0910-1208.xlsx',encoding:'base64',data:btoa(binary)}));
      }else{
        const reader=obj.body.getReader();
        try{for(;;){const result=await reader.read();if(result.done)break;yield result.value;}}finally{reader.releaseLock();}
      }
    }
    yield utf8.encode('}}');
  }
  const iter=parts();
  const stream=new ReadableStream({async pull(controller){const {value,done}=await iter.next();if(done)controller.close();else controller.enqueue(value);},async cancel(){await iter.return();}});
  return new Response(stream,{headers:{'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="keyword-backup-'+snap.time.replace(/[:.]/g,'-')+'.json"','Cache-Control':'private, no-store'}});
}
async function handleCloud(request,env,path){
  const owner=ownsSite(request,env);
  const service=env.BACKUP_SERVICE_KEY && request.headers.get('X-Backup-Service-Key')===env.BACKUP_SERVICE_KEY;
  if(!owner && !service) return fail(403,'请使用网站所有者账号登录。');
  const bucket=env.BUCKET,url=new URL(request.url);
  try{
    if(request.method==='GET'){
      if(path==='/cloud/state')return json((await readHead(bucket)).state);
      if(path==='/cloud/history'){
        const list=await bucket.list({prefix:'backup/history/',limit:30,cursor:url.searchParams.get('cursor')||undefined,include:['customMetadata']});
        return json({items:list.objects.map(o=>({id:o.key.split('/').pop(),time:o.customMetadata.time,label:decodeURIComponent(o.customMetadata.label)})),cursor:list.truncated?list.cursor:null});
      }
      if(path.startsWith('/cloud/download/')) return backupDownload(bucket,await findSnap(bucket,path.slice('/cloud/download/'.length)));
      if(path.startsWith('/cloud/data/')){
        const hash=path.slice('/cloud/data/'.length);
        if(!digestPattern.test(hash))return fail(404,'数据不存在。');
        const obj=await bucket.get('cloud/data/'+hash);
        return obj?new Response(obj.body,{headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'}}):fail(404,'数据不存在。');
      }
    }
    if(request.method!=='POST')return fail(405,'请求方式不支持。');
    if(!service && request.headers.get('Origin')!==url.origin)return fail(403,'来源无效。');
    if(path==='/cloud/checkpoint'){
      const {state}=await readHead(bucket);
      return json(await takeSnapshot(bucket,state.records,'手动备份'));
    }
    if(!owner)return fail(403,'仅所有者可以修改数据。');
    if(Number(request.headers.get('Content-Length'))>13*1024*1024)return fail(413,'数据太大。');
    const body=await request.json();
    if(path==='/cloud/save')return await editCloud(bucket,body);
    if(path==='/cloud/restore'){
      const {state,etag}=await readHead(bucket);
      if(state.id!==body.base) return fail(409,'云端已有新版本，请刷新后再恢复。');
      const snap=await findSnap(bucket,body.id);
      for(const hash of new Set(Object.values(snap.records))){
        const obj=await bucket.get('backup/data/'+hash);
        if(!obj) return fail(503,'备份不完整，已停止恢复。');
        const bytes=await obj.arrayBuffer();
        if(await digest(bytes)!==hash)return fail(503,'备份校验失败，已停止恢复。');
        await bucket.put('cloud/data/'+hash,bytes);
      }
      const next=await takeSnapshot(bucket,snap.records,'恢复 · '+snap.time);
      if(!await bucket.put(mainKey,JSON.stringify(next),{onlyIf:{etagMatches:etag}}))return fail(409,'云端已有新版本，请刷新后再恢复。');
      return json(next);
    }
    return fail(404,'找不到此操作。');
  }catch(err){return fail(err.status||500,err.status?err.message:'云端操作失败，请稍后重试。');}
}
