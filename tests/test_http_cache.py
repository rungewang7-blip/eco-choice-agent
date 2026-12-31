# 文件说明：作用：测试 Iteration 2 增量 E 的 gzip 压缩和 HTTP 缓存（ETag、304、Cache-Control）。关系：测试 main.py。

import csv
import json

import pytest
from fastapi.testclient import TestClient
from main import IMMUTABLE, create_app
from reference import DATA, FIELDS, factors, import_csv

TOKEN = 'test-secret-' * 4
PUBLIC = ['/factors', '/catalog', '/benchmark']


# 为测试创建隔离的参考数据库和客户端。
@pytest.fixture
def database(tmp_path):
    path = tmp_path / 'test.db'
    import_csv(DATA / 'factors.csv', path)
    return path


@pytest.fixture
def client(database):
    return TestClient(create_app(database))


# 测试：大于 1 KB 的响应会被 gzip 压缩，且解压后的 JSON 不变。
def test_large_response_is_gzipped(client):
    response = client.get('/factors', headers={'Accept-Encoding': 'gzip'})
    assert response.headers['content-encoding'] == 'gzip'
    # 提示：TestClient 会自动解压；content-length 是实际传输的字节数。
    assert int(response.headers['content-length']) < len(response.content)
    assert response.json()['factors']


# 测试：三个公开只读接口都返回 ETag。
@pytest.mark.parametrize('path', PUBLIC)
def test_public_endpoints_return_etag(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.headers['etag'].startswith('W/"')


# 测试：浏览器带回相同 ETag 时返回 304，且没有响应体。
@pytest.mark.parametrize('path', PUBLIC)
def test_matching_etag_returns_304(client, path):
    etag = client.get(path).headers['etag']
    response = client.get(path, headers={'If-None-Match': etag})
    assert response.status_code == 304
    assert response.content == b''
    # ETag 不同（例如旧版本）时照常返回完整数据。
    assert client.get(path, headers={'If-None-Match': 'W/"old"'}).status_code == 200


# 测试：指定版本可以长期缓存；最新版本和基准每次先验证。
def test_cache_control_depends_on_version(client):
    version = client.get('/factors').json()['factorVersion']
    assert client.get('/factors', params={'version': version}).headers['cache-control'] == IMMUTABLE
    assert client.get('/catalog', params={'version': version}).headers['cache-control'] == IMMUTABLE
    assert client.get('/factors').headers['cache-control'] == 'no-cache'
    assert client.get('/catalog').headers['cache-control'] == 'no-cache'
    assert client.get('/benchmark').headers['cache-control'] == 'no-cache'


# 测试：导入新版本后，“最新”请求的 ETag 改变，旧 ETag 不再得到 304。
def test_new_version_changes_latest_etag(client, database, tmp_path):
    old = client.get('/factors').headers['etag']
    rows = [dict(row, factorVersion='2026-12-test') for row in factors(database)]
    path = tmp_path / 'new.csv'
    with path.open('w', newline='', encoding='utf-8') as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    import_csv(path, database)
    response = client.get('/factors', headers={'If-None-Match': old})
    assert response.status_code == 200
    assert response.json()['factorVersion'] == '2026-12-test'
    assert response.headers['etag'] != old


# 测试：错误响应和管理接口不加缓存头，避免缓存错误或旧的管理数据。
def test_errors_and_admin_are_not_cached(tmp_path, monkeypatch, client):
    assert 'etag' not in client.get('/factors', params={'version': 'missing'}).headers
    monkeypatch.setenv('ECO_ADMIN_TOKEN', TOKEN)
    (tmp_path / 'sources.json').write_text(json.dumps({'version': 1, 'sources': []}))
    admin = TestClient(create_app(admin_data_dir=tmp_path))
    response = admin.get('/admin/benchmark/sources', headers={'Authorization': 'Bearer ' + TOKEN})
    assert response.status_code == 200
    assert 'etag' not in response.headers
    assert 'cache-control' not in response.headers
