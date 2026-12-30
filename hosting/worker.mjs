const root = '/reports/4000j-switches/';
const fail = (status, message) => new Response(message, {status, headers: {'Cache-Control': 'no-store'}});

function ownsSite(request, env) {
  const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  return Boolean(email && email===env.REPORT_OWNER_EMAIL?.trim().toLowerCase());
}

async function reportResponse(request, env, file) {
  const service = env.REPORT_SERVICE_KEY && request.headers.get('X-Report-Service-Key') === env.REPORT_SERVICE_KEY;
  if (!ownsSite(request,env) && !service) return fail(403, '需要使用网站所有者账号打开。');
  if (file!=='original.xlsx' && file!=='current.json') return fail(404, '未知的报告地址。');
  const bucket = env.BUCKET;
  const {state} = await readHead(bucket);
  const original = file==='original.xlsx';
  const key = original ? originalKey : '4000j-switches.ads';
  const hash = state.records[key];
  const item = await bucket.get('cloud/data/'+hash);
  if (!item) return fail(503,'数据暂时不可用，请从云端备份恢复。');
  if (request.method==='GET') {
    const headers = new Headers({'Cache-Control':'private, no-store','ETag':item.httpEtag,'X-Content-Type-Options':'nosniff'});
    if (original) {
      headers.set('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      headers.set('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent('金属独立开关-0910-1208.xlsx'));
    } else headers.set('Content-Type','application/json');
    return new Response(item.body,{headers});
  }
  // Older tabs send the R2 ETag. Keep the same version check during migration.
  if (original || request.method!=='PUT') return fail(405,'此文件只读。');
  if (!service && request.headers.get('Origin')!==new URL(request.url).origin) return fail(403,'来源无效。');
  const match=request.headers.get('If-Match')?.replace(/^W\//i,'');
  if (match!==item.httpEtag) return fail(409,'请刷新网站，重新选择文件后导入。');
  const saved=await editCloud(bucket,{mode:'edit',key,value:await request.json(),base:hash});
  const result=await saved.json();
  const latest=await bucket.head('cloud/data/'+result.hash);
  return new Response(null,{status:204,headers:{ETag:latest.httpEtag,'Cache-Control':'no-store'}});
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path==='/internal/keyword-ranks') return rankFeed(request,env);
    if (path.startsWith('/sellersprite/')) return handleSellerSprite(request,env,path);
    if (path.startsWith('/cloud/')) return handleCloud(request,env,path);
    if (path.startsWith(root)) {
      try { return await reportResponse(request,env,path.slice(root.length)); }
      catch(err){ return fail(err.status||500,err.status?err.message:'无法处理报告，请刷新重试。'); }
    }
    const file = staticAssets[path === '/' ? '/index.html' : path];
    if (typeof file !== 'string') return fail(404,'页面不存在。');
    if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405,'方法不支持。');
    const type = path.endsWith('.js') ? 'application/javascript' : path.endsWith('.css') ? 'text/css' :
      path.endsWith('.LICENSE') ? 'text/plain' : 'text/html';
    return new Response(request.method==='HEAD'?null:file,{headers:{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
  }
};
