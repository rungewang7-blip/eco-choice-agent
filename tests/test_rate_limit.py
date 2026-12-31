# 文件说明：作用：测试接口限流（规格书第 5 节）。关系：测试 main.py。

import pytest
from fastapi.testclient import TestClient
from main import create_app
from reference import DATA, import_csv

ORIGIN = 'http://localhost:5173'


# 每分钟只允许 3 次，方便测试。
@pytest.fixture
def make_app(tmp_path, monkeypatch):
    database = tmp_path / 'test.db'
    import_csv(DATA / 'factors.csv', database)
    monkeypatch.setenv('RATE_LIMIT', '3/minute')
    return lambda: create_app(database)


# 测试：超过次数后返回 429、说明文字和 Retry-After，并带跨域头。
def test_requests_over_the_limit_get_429(make_app):
    client = TestClient(make_app())
    # 不同接口合并计数
    assert [client.get(path).status_code for path in ('/factors', '/catalog', '/benchmark')] == [200] * 3
    response = client.get('/factors', headers={'Origin': ORIGIN})
    assert response.status_code == 429
    assert 'try again' in response.json()['detail']
    assert response.headers['retry-after'] == '60'
    assert response.headers['access-control-allow-origin'] == ORIGIN


# 测试：不同 IP 分开计数。
def test_each_address_has_its_own_limit(make_app):
    app = make_app()
    first = TestClient(app, client=('10.0.0.1', 1))
    second = TestClient(app, client=('10.0.0.2', 1))
    for _ in range(4):
        last = first.get('/factors')
    assert last.status_code == 429
    assert second.get('/factors').status_code == 200


# 测试：健康检查不限流。
def test_health_is_not_limited(make_app):
    client = TestClient(make_app())
    assert {client.get('/health').status_code for _ in range(10)} == {200}


# 测试：猜管理员 token 也会被限流。
def test_admin_token_guessing_is_limited(make_app, monkeypatch):
    monkeypatch.setenv('ECO_ADMIN_TOKEN', 'x' * 40)
    client = TestClient(make_app())
    codes = [client.get('/admin/benchmark/sources', headers={'Authorization': 'Bearer wrong'}).status_code for _ in range(4)]
    assert codes == [401, 401, 401, 429]


# 测试：默认限制够正常使用，120 次以内不会被拦。
def test_default_limit(make_app, monkeypatch):
    monkeypatch.delenv('RATE_LIMIT')
    client = TestClient(make_app())
    codes = [client.get('/factors').status_code for _ in range(121)]
    assert codes == [200] * 120 + [429]
