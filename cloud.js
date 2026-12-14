'use strict';
class CloudWorkspace {
  constructor(prefix, localRead, localWrite) {
    this.prefix=prefix+'.';
    this.localRead=localRead;
    this.localWrite=localWrite;
    this.enabled=Boolean(document.querySelector('meta[name="private-ad-reports"]'));
    this.ready=false;
    this.values=new Map();
    this.chains=new Map();
    this.unsaved=new Set();
    this.versions={};
    this.migrationNotes=0;
  }
  name(key){
    if(!this.enabled || !key.startsWith(this.prefix))return null;
    const name=key.slice(this.prefix.length);
    return /^(four-six|1500j|4000j-square|4000j-switches|double-row-15a|legacy)\.(ads|library|negatives|attributes|settings)$/.test(name)?name:null;
  }
  status(text){document.getElementById('reportStatus').textContent=text;}
  showStatus(){
    if(this.unsaved.size)this.status('有更改尚未同步到云端。请刷新重试，浏览器中的不同版本会单独备份。');
    else if(this.chains.size)this.status('正在保存到云端并备份…');
    else this.status('已同步到私有云，并已备份。'+(this.migrationNotes?' 不同的本地版本已另存到备份历史。':''));
  }
  async request(path,body){
    const options={cache:'no-store'};
    if(typeof AbortSignal.timeout==='function')options.signal=AbortSignal.timeout(45000);
    if(body!==undefined)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const response=await fetch('/cloud/'+path,options);
    if(!response.ok)throw Error((await response.text()).slice(0,120)||'无法连接云端。');
    return response.json();
  }
  async hash(value){
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
    return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
  }
  mark(name,hash){this.localWrite(this.prefix+'cloud-seen.'+name,hash);}
  async migrate(name,value){
    if(value==null)return;
    const hash=await this.hash(value);
    if(this.localRead(this.prefix+'cloud-seen.'+name,null)===hash)return;
    const result=await this.request('save',{mode:'migration',key:name,base:null,value});
    this.mark(name,hash);
    if(!result.active)this.migrationNotes++;
  }
  async initialize(groups,legacy,oldSettings){
    this.ready=false;
    this.status('正在读取云端数据并备份浏览器里的历史记录…');
    const initial=await this.request('state');
    for(const group of groups){
      for(const kind of ['ads','library','negatives','attributes','settings']){
        const name=group.id+'.'+kind;
        let value=this.localRead(this.prefix+name,null);
        if(value==null && group.id==='legacy' && legacy && ['ads','library'].includes(kind) && legacy[kind]?.length)
          value={rows:legacy[kind],name:legacy[kind+'Name']||'历史导入',currency:legacy.currency||''};
        if(value==null && kind==='settings')value=oldSettings;
        if(value!=null && initial.records[name] && await this.hash(value)===initial.records[name]){
          this.mark(name,initial.records[name]);
        }else await this.migrate(name,value);
      }
    }
    const state=await this.request('state');
    const values=new Map();
    const entries=Object.entries(state.records).filter(([name])=>this.name(this.prefix+name));
    for(let start=0;start<entries.length;start+=4){
      await Promise.all(entries.slice(start,start+4).map(async ([name,hash])=>{
        values.set(name,await this.request('data/'+hash));
      }));
    }
    this.values=values;this.versions=state.records;this.ready=true;this.showStatus();
  }
  write(name,value,{optimistic=false}={}){
    if(!this.ready) return Promise.reject(Error('尚未读取到云端版本，请刷新后再保存。'));
    if(optimistic)this.values.set(name,value);
    const previous=this.chains.get(name)||Promise.resolve();
    const task=previous.catch(()=>{}).then(async()=>{
      const result=await this.request('save',{key:name,value,mode:'edit',base:this.versions[name]??null});
      if(!optimistic)this.values.set(name,value);
      this.versions[name]=result.hash;
      this.mark(name,result.hash);
      this.unsaved.delete(name);
    }).catch(err=>{if(optimistic)this.unsaved.add(name);throw err;});
    this.chains.set(name,task);
    this.showStatus();
    task.finally(()=>{
      if(this.chains.get(name)===task)this.chains.delete(name);
      this.showStatus();
    }).catch(()=>{});
    return task;
  }
}
