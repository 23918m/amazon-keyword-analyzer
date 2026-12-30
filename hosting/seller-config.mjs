// Keep account credentials and sync sources outside the report and backup trees.
const sellerConfigPath = 'private/sellersprite.json';
const sellerConfigContext = new TextEncoder().encode(sellerConfigPath + ':v1');
const sellerEncode = bytes => btoa(Array.from(new Uint8Array(bytes),n=>String.fromCharCode(n)).join(''));
const sellerDecode = text => Uint8Array.from(atob(text),c=>c.charCodeAt(0));

async function sellerEncryptionKey(env) {
  const hex = env.SELLERSPRITE_ENCRYPTION_KEY;
  if (typeof hex!=='string' || !/^[a-f0-9]{64}$/i.test(hex)) problem(503,'请先在服务端配置卖家精灵加密密钥。');
  const raw = Uint8Array.from(hex.match(/../g),pair=>parseInt(pair,16));
  return crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
}

async function readSellerConfig(env) {
  const configured = env.SELLERSPRITE_SECRET_KEY?.trim() || '';
  let item;
  try { item = await env.BUCKET?.get(sellerConfigPath); }
  catch { problem(503,'暂时无法读取卖家精灵配置，请稍后重试。'); }
  const revision = item?.etag ?? null;
  const empty = {key:configured,sources:[],revision};
  if (!item) return empty;
  try {
    const record = await item.json();
    if (record.disconnected) return empty;
    const params = {name:'AES-GCM',iv:sellerDecode(record.iv),additionalData:sellerConfigContext};
    const bytes = await crypto.subtle.decrypt(params,await sellerEncryptionKey(env),sellerDecode(record.data));
    const {key,sources} = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof key!=='string' || !Array.isArray(sources)) throw Error();
    return {key:configured || key,sources,revision};
  } catch {
    // The owner can still disconnect this exact version if the encryption key was lost.
    throw Object.assign(new Error('无法解密卖家精灵配置，请检查服务端密钥或断开后重新连接。'),{status:503,revision});
  }
}

async function saveSellerConfig(env,{key,sources,revision}) {
  const conflict = () => problem(409,'卖家精灵配置已在其他页面更新，请刷新后重试。');
  if (revision!==null && (typeof revision!=='string' || !/^[\w-]+$/.test(revision))) conflict();
  const onlyIf = revision===null ? {etagDoesNotMatch:'*'} : {etagMatches:revision};
  let record;
  if (key==='' && sources.length===0) {
    // Conditional replacement prevents a delete from racing with a fresh connection.
    record = {disconnected:crypto.randomUUID()};
  } else {
    const encryptionKey = await sellerEncryptionKey(env);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const params = {name:'AES-GCM',iv,additionalData:sellerConfigContext};
    const payload = JSON.stringify({key:env.SELLERSPRITE_SECRET_KEY?.trim() ? '' : key,sources});
    const data = await crypto.subtle.encrypt(params,encryptionKey,new TextEncoder().encode(payload));
    record = {iv:sellerEncode(iv),data:sellerEncode(data)};
  }
  let saved;
  try { saved = await env.BUCKET.put(sellerConfigPath,JSON.stringify(record),{onlyIf}); }
  catch { problem(503,'暂时无法保存卖家精灵配置，请稍后重试。'); }
  if (!saved) conflict();
}
