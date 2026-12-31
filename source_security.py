# 文件说明：作用：校验来源地址并安全下载数据。关系：被 benchmark_admin.py 调用，也由管理测试检查。

"""Exact-host allowlist and HTTPS connections pinned to validated public DNS results."""
import http.client
import ipaddress
import os
import socket
import ssl
import time
from urllib.parse import urlsplit


# 仅允许指定 HTTPS 主机和安全的 URL 格式。
def validate_url(url):
    # 提示：从环境变量读取精确主机白名单；未配置时使用默认列表。
    allowed = {x.strip().lower() for x in os.getenv(
        'BENCHMARK_ALLOWED_HOSTS', 'www.cso.ie,data.cso.ie,www.seai.ie').split(',') if x.strip()}
    try:
        p = urlsplit(url)
        if (p.scheme != 'https' or p.hostname not in allowed or p.username or p.password
                or p.port not in (None, 443) or p.fragment or '\\' in url
                or any(ord(c) <= 32 or ord(c) > 126 for c in url)):
            raise ValueError()
    except (ValueError, TypeError):
        raise ValueError('URL must use HTTPS port 443 and an explicitly allowed host') from None
    return p


# 解析域名并拒绝非公网地址。
def public_addresses(host):
    # 提示：dict.fromkeys 去重并保留顺序；只要解析出非公网地址就拒绝。
    addresses = list(dict.fromkeys(r[4][0] for r in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)))
    if not addresses or any(not ipaddress.ip_address(a).is_global or ipaddress.ip_address(a).is_multicast
                            for a in addresses):
        raise ValueError('DNS returned a non-public address')
    return addresses


# 连接到已验证的 IP，同时验证原始主机名。
class PinnedHTTPS(http.client.HTTPSConnection):
    # 初始化对象所需的状态。
    def __init__(self, host, address):
        super().__init__(host, timeout=25, context=ssl.create_default_context())
        self.address = address

    # 建立固定 IP 的 TLS 连接。
    def connect(self):
        # Numeric address prevents a second DNS lookup; TLS still verifies the original host.
        # 提示：冒号用于区分 IPv6 地址；TLS 仍使用原主机名验证证书。
        family = socket.AF_INET6 if ':' in self.address else socket.AF_INET
        sock = socket.socket(family, socket.SOCK_STREAM)
        sock.settimeout(self.timeout)
        try:
            sock.connect((self.address, 443))
            self.sock = self._context.wrap_socket(sock, server_hostname=self.host)
        except BaseException:
            sock.close()
            raise


# 安全下载来源数据并限制大小和时间。
def secure_fetch(source):
    p = validate_url(source['url'])
    # 先验证 DNS，再将连接固定到已验证的地址。
    address = public_addresses(p.hostname)[0]
    connection = PinnedHTTPS(p.hostname, address)
    # 提示：单调时钟不受系统时间调整影响；这里设置下载截止时间。
    deadline = time.monotonic() + 30
    try:
        target = (p.path or '/') + ('?' + p.query if p.query else '')
        connection.request('GET', target,
                           headers={'User-Agent': 'EcoChoice-DataQuality/1.0', 'Accept-Encoding': 'identity'})
        response = connection.getresponse()
        # Never follow redirects, including redirects to another allowed host.
        # 提示：只接受 200；包括重定向在内的其他状态都不继续跟随。
        if response.status != 200:
            raise ValueError('Upstream HTTP status ' + str(response.status) + '; redirects are not followed')
        chunks, size = [], 0
        while True:
            if time.monotonic() > deadline:
                raise ValueError('Download deadline exceeded')
            # 提示：分块读取并累计字节数，超过上限就停止。
            chunk = response.read1(65536)
            if not chunk:
                break
            size += len(chunk)
            if size > 10 * 1024 * 1024:
                raise ValueError('Response exceeds 10 MiB')
            chunks.append(chunk)
        return b''.join(chunks), source['url']
    finally:
        connection.close()
