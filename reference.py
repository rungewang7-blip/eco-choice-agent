# 文件说明：作用：校验、导入和查询版本化排放因子。关系：被 main.py、bootstrap.py、import_factors.py 和测试调用。

"""Immutable reference sets; atomic CSV import."""
import csv
import json
import math
import sqlite3
from pathlib import Path
from urllib.parse import urlparse

FIELDS = ['id', 'category', 'activity', 'unit', 'kgCO2ePerUnit', 'source', 'sourceYear', 'sourceUrl', 'factorVersion']
UNITS = {'kg', 'kWh', 'km', 'passenger.km', 'count', 'day'}
DATA = Path(__file__).parent / 'data'


# 校验并规范化一条排放因子记录。
def validate(row):
    # 提示：set 比较字段名；any 表示只要一个字段为空就拒绝。
    if set(row) != set(FIELDS) or any(v is None or str(v).strip() == '' for v in row.values()):
        raise ValueError('All factor fields including source are required')
    result = {k: str(v).strip() for k, v in row.items()}
    if result['unit'] not in UNITS or result['category'] not in {'transport', 'food', 'home', 'items'}:
        raise ValueError('Unknown unit or category')
    # 提示：CSV 中的文本需要转换成数字；转换失败会抛出输入错误。
    try:
        value = float(result['kgCO2ePerUnit'])
        year = int(result['sourceYear'])
    except (ValueError, OverflowError):
        raise ValueError('Invalid numeric factor or source year') from None
    # 提示：float 可以表示 NaN 和无穷大，因此还要检查有限且大于零。
    if not math.isfinite(value) or value <= 0:
        raise ValueError('Factor must be finite and positive')
    if not 1900 <= year <= 2100:
        raise ValueError('Invalid source year')
    url = urlparse(result['sourceUrl'])
    if url.scheme != 'https' or not url.hostname or url.username or url.password:
        raise ValueError('Source URL must be HTTPS')
    # 提示：返回规范化后的副本，因子和年份变为数字，不修改传入的 row。
    result.update(kgCO2ePerUnit=value, sourceYear=year)
    return result


# 校验整批 CSV，并在事务中导入版本化数据。
def import_csv(csv_path, db_path):
    with open(csv_path, encoding='utf-8-sig', newline='') as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames is None or len(reader.fieldnames) != len(FIELDS) or set(reader.fieldnames) != set(FIELDS):
            raise ValueError('CSV header must contain exactly the nine factor fields')
        # 提示：先校验整批记录，再开始写数据库，避免无效数据写入。
        rows = [validate(row) for row in reader]
    # 提示：集合去重：一批数据必须非空、只有一个版本且 ID 不重复。
    if not rows or len({r['factorVersion'] for r in rows}) != 1:
        raise ValueError('Import exactly one non-empty version')
    if len({r['id'] for r in rows}) != len(rows):
        raise ValueError('Duplicate factor ID')
    version = rows[0]['factorVersion']
    # 在一个事务内处理旧数据迁移和新版本导入。
    with sqlite3.connect(db_path) as conn:
        # 提示：尽早申请写事务；发生异常时上下文会回滚事务。
        # 提示：提前申请写锁；锁竞争仍可能发生，但不会等到首次写入才发现。
        conn.execute('BEGIN IMMEDIATE')
        conn.execute('CREATE TABLE IF NOT EXISTS factor_sets (sequence INTEGER PRIMARY KEY, version TEXT UNIQUE NOT NULL, payload TEXT NOT NULL)')
        # 检查旧表结构，避免迁移时丢失既有因子。
        # Preserve the original single-version table before enabling versioned IDs.
        columns = conn.execute('PRAGMA table_info(carbon_factors)').fetchall()
        old_rows = []
        if columns and [c[1] for c in columns if c[5]] == ['id']:
            if [c[1] for c in columns] != FIELDS:
                raise ValueError('Unexpected legacy factor schema')
            old_rows = [validate(dict(zip(FIELDS, row))) for row in
                        conn.execute('SELECT ' + ','.join(FIELDS) + ' FROM carbon_factors')]
            # 保留旧表供迁移和检查，而不是直接删除旧数据。
            conn.execute('ALTER TABLE carbon_factors RENAME TO carbon_factors_legacy')
        # 提示：复合主键允许不同版本使用同一 ID，同一版本内不能重复。
        conn.execute('''CREATE TABLE IF NOT EXISTS carbon_factors (
            id TEXT NOT NULL, category TEXT NOT NULL, activity TEXT NOT NULL,
            unit TEXT NOT NULL, kgCO2ePerUnit REAL NOT NULL CHECK(kgCO2ePerUnit > 0),
            source TEXT NOT NULL CHECK(length(trim(source)) > 0),
            sourceYear INTEGER NOT NULL, sourceUrl TEXT NOT NULL,
            factorVersion TEXT NOT NULL, PRIMARY KEY(factorVersion,id))''')
        for old_version in sorted({r['factorVersion'] for r in old_rows}):
            batch = [r for r in old_rows if r['factorVersion'] == old_version]
            conn.execute('INSERT INTO factor_sets(version,payload) VALUES (?,?)',
                         (old_version, json.dumps(batch)))
        # Migrate existing immutable JSON sets inside the same transaction.
        for old_version, payload in conn.execute('SELECT version,payload FROM factor_sets').fetchall():
            old_rows = [validate(r) for r in json.loads(payload)]
            if not old_rows or any(r['factorVersion'] != old_version for r in old_rows):
                raise ValueError('Invalid legacy factor set')
    # 提示：批量迁移旧记录；IGNORE 避免已迁移的行重复插入。
            conn.executemany('INSERT OR IGNORE INTO carbon_factors VALUES (?,?,?,?,?,?,?,?,?)',
                             [tuple(r[k] for k in FIELDS) for r in old_rows])
        # 写入版本记录及其全部因子。
        # 提示：version 有唯一约束，重复版本会报错，不能静默覆盖。
        conn.execute('INSERT INTO factor_sets(version,payload) VALUES (?,?)', (version, json.dumps(rows)))
        conn.executemany('INSERT INTO carbon_factors VALUES (?,?,?,?,?,?,?,?,?)',
                         [tuple(r[k] for k in FIELDS) for r in rows])
    return version


# 以只读方式查询指定版本或最新导入版本。
def factors(db_path, version=None):
    # 提示：mode=ro 只读打开，不会因查询而创建数据库。
    with sqlite3.connect(f'file:{Path(db_path).resolve().as_posix()}?mode=ro', uri=True) as conn:
        if version is None:
            # 提示：最新指导入顺序最大的版本，不是按版本文字排序。
            row = conn.execute('SELECT version FROM factor_sets ORDER BY sequence DESC LIMIT 1').fetchone()
        else:
            # 提示：? 是 SQL 参数占位符；版本值不会作为 SQL 语句拼接。
            row = conn.execute('SELECT version FROM factor_sets WHERE version=?', (version,)).fetchone()
        if row is None:
            raise LookupError('Factor version not found')
        rows = conn.execute('SELECT ' + ','.join(FIELDS) + ' FROM carbon_factors WHERE factorVersion=? ORDER BY id', (row[0],)).fetchall()
    if not rows:
        raise sqlite3.DatabaseError('Factor set has no rows')
    # 提示：读取后再次校验，数据库被手动改坏时不会直接输出无效因子。
    return [validate(dict(zip(FIELDS, r))) for r in rows]
