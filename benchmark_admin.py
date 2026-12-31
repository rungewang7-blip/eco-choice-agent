# 文件说明：作用：提供受保护的基准来源管理 API。关系：由 main.py 挂载，调用 source_security.py 和 scripts/collect_benchmark.py。

"""Small admin API. File lock serializes configuration changes and collection across workers."""
import hmac
import json
import os
import tempfile
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool, model_validator
from scripts.collect_benchmark import run
from source_security import secure_fetch, validate_url

LEGACY_CATEGORIES = {'cso_transport_2019': 'transport', 'seai_energy': 'home_energy',
                     'diet': 'diet', 'consumer_items': 'consumer_items'}


# 定义管理接口接受的数据及校验规则。
class Source(BaseModel):
    # 提示：拒绝未声明字段；StrictBool 不把任意字符串当作布尔值。
    model_config = ConfigDict(extra='forbid')
    id: str = Field(pattern=r'^[A-Za-z0-9_-]+$', min_length=1, max_length=80)
    category: Literal['transport', 'diet', 'home_energy', 'consumer_items']
    url: str | None = Field(default=None, max_length=2048)
    format: Literal['html', 'csv', 'json']
    enabled: StrictBool = False

    # 启用的来源必须有符合规则的 URL。
    @model_validator(mode='after')
    def check_url(self):
        if self.enabled and not self.url:
            raise ValueError('Enabled sources need a URL')
        if self.url:
            validate_url(self.url)
        return self


# 检查管理员 token 并使用安全比较。
def authorize(authorization: str | None = Header(default=None)):
    token = os.getenv('ECO_ADMIN_TOKEN', '')
    # 提示：token 未配置或过短时关闭管理接口；错误凭据返回 401。
    if len(token) < 32:
        raise HTTPException(503, 'Admin access disabled: configure ECO_ADMIN_TOKEN with at least 32 characters')
    # 提示：compare_digest 用于降低比较过程泄露 token 信息的风险。
    if not authorization or not hmac.compare_digest(authorization.encode(), ('Bearer ' + token).encode()):
        raise HTTPException(401, 'Administrator token required', headers={'WWW-Authenticate': 'Bearer'})


# 创建受保护的来源管理接口。
def router(data_dir=None):
    root = Path(data_dir or Path(__file__).parent / 'data')
    config = root / 'sources.json'
    # 提示：Depends 为此路由组的每个管理接口执行认证。
    api = APIRouter(prefix='/admin/benchmark', dependencies=[Depends(authorize)])

    # 用文件锁防止并发修改和采集。
    @contextmanager
    def locked():
        root.mkdir(parents=True, exist_ok=True)
        lock = root / '.source-manager.lock'
        try:
            # 提示：O_EXCL 保证锁文件已存在时创建失败，从而阻止并发操作。
            fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            raise HTTPException(409, 'Collection or source update already running') from None
        try:
            os.close(fd)
            # 提示：yield 期间执行 with 块；finally 无论成功失败都尝试删除锁。
            yield
        except (OSError, ValueError, KeyError, TypeError):
            raise HTTPException(503, 'Source storage or pipeline unavailable; check server files') from None
        finally:
            # 即使 with 块报错也尝试解锁；进程被强制终止仍可能留下锁文件。
            lock.unlink(missing_ok=True)

    # 读取并检查配置；存储错误由外层锁上下文转换为 API 错误。
    def read():
        document = json.loads(config.read_text(encoding='utf-8-sig'))
        sources = document['sources']
        if not isinstance(sources, list) or any(not isinstance(s, dict) or 'id' not in s for s in sources):
            raise ValueError('Invalid source configuration')
        return document

    # 先写临时文件，再原子替换配置。
    def save(document):
        # Keep all existing advanced extraction fields and top-level metadata.
        # 先落盘临时文件，避免配置写入一半。
        fd, name = tempfile.mkstemp(dir=root, suffix='.tmp')
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as output:
                json.dump(document, output, ensure_ascii=False, indent=2, allow_nan=False)
                output.flush()
                os.fsync(output.fileno())
            # 提示：临时文件写入并同步后再替换原文件，降低半写入风险。
            os.replace(name, config)
        finally:
            Path(name).unlink(missing_ok=True)

    # 列出来源并兼容旧类别配置。
    @api.get('/sources')
    def list_sources():
        with locked():
            return {'sources': [dict(s, category=s.get('category', LEGACY_CATEGORIES.get(s['id'])))
                                for s in read()['sources']]}

    # 检查重复和数量限制后添加来源。
    @api.post('/sources', status_code=201)
    def add(source: Source):
        with locked():
            document = read()
            if any(s['id'] == source.id for s in document['sources']):
                raise HTTPException(409, 'Source ID already exists')
            if len(document['sources']) >= 32:
                raise HTTPException(422, 'Maximum 32 sources')
            document['sources'].append(source.model_dump())
            save(document)
            return source

    # 按固定 ID 更新来源并保留高级配置。
    @api.put('/sources/{source_id}')
    def update(source_id: str, source: Source):
        if source_id != source.id:
            raise HTTPException(422, 'Source ID cannot be changed')
        with locked():
            document = read()
            for item in document['sources']:
                # 提示：只更新请求模型中的字段，原记录的高级配置仍保留。
                if item['id'] == source_id:
                    item.update(source.model_dump())
                    save(document)
                    return item
            raise HTTPException(404, 'Source not found')

    # 按 ID 删除来源。
    @api.delete('/sources/{source_id}', status_code=204)
    def delete(source_id: str):
        with locked():
            document = read()
            items = document['sources']
            document['sources'] = [s for s in items if s['id'] != source_id]
            if len(items) == len(document['sources']):
                raise HTTPException(404, 'Source not found')
            save(document)

    # 运行采集流程并返回质量报告。
    @api.post('/collect')
    def collect():
        with locked():
            document = read()
            if len(document['sources']) > 32:
                raise HTTPException(422, 'Maximum 32 sources per run')
            # 提示：下划线表示此处不使用返回的目录，只取报告。
            _, report = run(config, root / 'reports', fetcher=secure_fetch)
            return report

    # 读取最近的质量报告。
    @api.get('/report')
    def report():
        with locked():
            reports = sorted((root / 'reports').glob('*/quality_report.json'))
            if not reports:
                raise HTTPException(404, 'No quality report yet')
            return json.loads(reports[-1].read_text(encoding='utf-8'))

    return api
