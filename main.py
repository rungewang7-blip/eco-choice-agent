# 文件说明：作用：创建 FastAPI 应用并提供参考数据接口。关系：调用 reference.py，挂载 benchmark_admin.py；由前端请求。

"""Public reference API and authenticated source manager. Importing this module does not modify the database."""
import hashlib
import json
import os
import sqlite3
from pathlib import Path
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from reference import DATA, factors

# Iteration 2：带版本号的因子集导入后不可修改，可以让浏览器长期缓存。
IMMUTABLE = 'public, max-age=31536000, immutable'


# 返回带 ETag 的 JSON；浏览器带回相同 ETag 时返回 304，不重复传数据。
# 提示：ETag 是内容的哈希，内容不变哈希就不变；W/ 表示弱校验，允许 gzip 压缩后仍然匹配。
def cached_json(request, data, cache_control):
    body = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode('utf-8')
    etag = 'W/"' + hashlib.sha256(body).hexdigest()[:32] + '"'
    headers = {'ETag': etag, 'Cache-Control': cache_control}
    sent = [tag.strip() for tag in request.headers.get('if-none-match', '').split(',')]
    if etag in sent:
        return Response(status_code=304, headers=headers)
    return Response(body, media_type='application/json', headers=headers)


# 请求过多时返回 429 和看得懂的说明。
def too_many_requests(request, exc):
    return JSONResponse({'detail': 'Too many requests. Please wait a minute and try again.'}, 429, {'Retry-After': '60'})


# 按 IP 限流的依赖；所有接口共用一个计数。
# 提示：slowapi 要求函数有 request 参数，计数由装饰器完成，所以函数体是空的。
def rate_limit(limiter):
    @limiter.limit(os.getenv('RATE_LIMIT', '120/minute'))
    def check_rate(request: Request):
        return None
    return [Depends(check_rate)]


# 创建应用并配置数据库、跨域和管理路由。
def create_app(db_path=None, admin_data_dir=None):
    app = FastAPI(title='EcoChoice reference API', version='1.0.0')
    # 提示：优先使用传入路径；否则读取环境变量或默认路径，便于测试隔离。
    database = db_path or os.getenv('ECO_DB', str(Path(__file__).parent / 'eco.db'))
    # 规格书第 5 节：接口限流。按 IP 计数，IP 只放在内存里，不写入文件（PR3）。
    # 提示：每个应用实例有自己的计数器；key_style='endpoint' 让所有路径合并计数。
    app.state.limiter = Limiter(key_func=get_remote_address, key_style='endpoint')
    app.add_exception_handler(RateLimitExceeded, too_many_requests)
    limited = rate_limit(app.state.limiter)
    # 配置允许访问公开 API 的浏览器来源。
    # 提示：CORS 约束浏览器跨域访问，不是身份认证；管理接口另有 token 检查。
    app.add_middleware(CORSMiddleware, allow_origins=os.getenv('CORS_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5173').split(','), allow_methods=['GET', 'POST', 'PUT', 'DELETE'], allow_headers=['Authorization', 'Content-Type'])
    from benchmark_admin import router
    # 提示：先限流再检查 token，所以猜 token 也会被限流。
    app.include_router(router(admin_data_dir), dependencies=limited)
    # Iteration 2：大于 1 KB 的响应用 gzip 压缩（FastAPI 自带，无新依赖）。
    app.add_middleware(GZipMiddleware, minimum_size=1000)

    # 读取数据，并把常见错误转换为安全的 API 响应。
    def read(version):
        try:
            return factors(database, version)
        # 提示：版本不存在返回 404；数据损坏或数据库不可用返回 503。
        except LookupError:
            raise HTTPException(404, 'Factor version not found')
        except (sqlite3.Error, ValueError, TypeError):
            raise HTTPException(503, 'Reference data unavailable; run the CSV import')

    # 返回指定版本或最新版本的排放因子。
    # 提示：装饰器将函数注册为 GET 路由；可用查询参数指定版本。
    @app.get('/factors', dependencies=limited)
    def get_factors(request: Request, version: str | None = Query(default=None, max_length=80)):
        rows = read(version)
        # 指定版本：内容永不变，长期缓存；最新版本：每次先向服务器验证（no-cache）。
        return cached_json(request, {'factorVersion': rows[0]['factorVersion'], 'factors': rows},
                           IMMUTABLE if version else 'no-cache')

    # 从因子中筛选食物和物品。
    @app.get('/catalog', dependencies=limited)
    def get_catalog(request: Request, version: str | None = Query(default=None, max_length=80)):
        rows = read(version)
        return cached_json(request, {'factorVersion': rows[0]['factorVersion'], 'items': [r for r in rows if r['category'] in ('food', 'items')]},
                           IMMUTABLE if version else 'no-cache')

    # 读取候选基准，并检查引用的因子版本。
    @app.get('/benchmark', dependencies=limited)
    def get_benchmark(request: Request):
        try:
            result = json.loads((DATA / 'benchmark.json').read_text(encoding='utf-8'))
            # 提示：基准固定引用一个版本；先确认该版本仍可读取。
            read(result['factorVersion'])
            # 基准文件可能被发布流程更新，所以每次都先验证。
            return cached_json(request, result, 'no-cache')
        except (OSError, ValueError, KeyError, TypeError):
            # from None 隐藏异常链；响应不暴露底层文件错误细节。
            raise HTTPException(503, 'Benchmark data unavailable') from None

    # 通过读取参考数据检查服务状态；托管平台会频繁检查，所以不限流。
    @app.get('/health')
    def health():
        read(None)
        return {'status': 'ok'}

    return app


# 提示：创建应用不会导入 CSV；初始化数据库需要显式运行 bootstrap。
app = create_app()
