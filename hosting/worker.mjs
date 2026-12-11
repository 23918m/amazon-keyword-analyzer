const root = '/reports/4000j-switches/';
const limits = {'current.json': 12 * 1024 * 1024, 'original.xlsx': 8 * 1024 * 1024};
const fail = (status, message) => new Response(message, {status, headers: {'Cache-Control': 'no-store'}});

function validReport(report) {
  const metrics = ['clicks','spend','sales','orders','impressions'];
  return report && typeof report.name === 'string' && typeof report.currency === 'string' &&
    Array.isArray(report.rows) && report.rows.length > 0 && report.rows.every(row =>
      row && typeof row.query === 'string' && row.query.trim() &&
      (row.meaning == null || typeof row.meaning === 'string') &&
      metrics.every(key => row[key] == null || Number.isFinite(row[key])));
}

async function reportResponse(request, env, file) {
  const email = request.headers.get('oai-authenticated-user-email')?.toLowerCase();
  const owner = email && email === env.REPORT_OWNER_EMAIL?.trim().toLowerCase();
  const service = env.REPORT_SERVICE_KEY && request.headers.get('X-Report-Service-Key') === env.REPORT_SERVICE_KEY;
  if (!owner && !service) return fail(403, '需要使用网站所有者账号打开。');
  if (!Object.hasOwn(limits,file)) return fail(404, '未知的报告地址。');
  const bucket = env.BUCKET;
  const key = 'ads/4000j-switches/' + file;
  if (request.method === 'GET') {
    const obj = await bucket.get(key);
    if (!obj) return fail(404, '网站中尚无此报告。');
    const headers = new Headers({'Cache-Control':'private, no-store','ETag':obj.httpEtag,'X-Content-Type-Options':'nosniff'});
    if (file === 'current.json') headers.set('Content-Type','application/json');
    else {
      headers.set('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      headers.set('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent('金属独立开关-0910-1208.xlsx'));
    }
    return new Response(obj.body,{headers});
  }
  if (request.method !== 'PUT') return fail(405, '方法不支持。');
  if (!service && request.headers.get('Origin') !== new URL(request.url).origin) return fail(403, '来源无效。');
  if (file === 'original.xlsx' && !service) return fail(403,'原表只读。');
  const createOnly = request.headers.get('If-None-Match') === '*';
  const match = request.headers.get('If-Match');
  if ((!createOnly && !/^"[^"]+"$/.test(match || '')) || (file === 'original.xlsx' && !createOnly)) return fail(428,'请先读取网站上的版本。');
  const length = Number(request.headers.get('Content-Length'));
  if (length > limits[file]) return fail(413,'报告太大。');
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength || bytes.byteLength > limits[file]) return fail(413,'报告大小无效。');
  if (file === 'current.json') {
    try {
      if (!validReport(JSON.parse(new TextDecoder().decode(bytes)))) return fail(400,'报告格式无效。');
    } catch { return fail(400,'报告格式无效。'); }
  }
  const onlyIf = createOnly ? {etagDoesNotMatch:'*'} : {etagMatches:match.slice(1,-1)};
  const saved = await bucket.put(key, bytes, {onlyIf});
  if (!saved) return fail(412,'报告已被更新，请刷新后再导入。');
  return new Response(null,{status:204, headers:{ETag:saved.httpEtag,'Cache-Control':'no-store'}});
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith(root)) return reportResponse(request,env,path.slice(root.length));
    const file = staticAssets[path === '/' ? '/index.html' : path];
    if (typeof file !== 'string') return fail(404,'页面不存在。');
    if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405,'方法不支持。');
    const type = path.endsWith('.js') ? 'application/javascript' : path.endsWith('.css') ? 'text/css' :
      path.endsWith('.LICENSE') ? 'text/plain' : 'text/html';
    return new Response(request.method==='HEAD'?null:file,{headers:{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
  }
};
