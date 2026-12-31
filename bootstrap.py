# 文件说明：作用：显式初始化数据库并检查已有版本。关系：调用 reference.py；可从命令行运行。

"""Seed the reference database; fail visibly on corruption or changed versions."""
import csv
import os
import sqlite3
from pathlib import Path
from reference import DATA, factors, import_csv, validate


# 初始化参考数据；已有版本必须与 CSV 一致。
def bootstrap(db_path=None):
    path = db_path or os.getenv('ECO_DB', str(Path(__file__).parent / 'eco.db'))
    try:
        return import_csv(DATA / 'factors.csv', path)
    # 重复导入时只接受内容完全一致的已有版本。
    # 面试：捕获重复版本后还要核对内容；并非所有完整性错误都直接忽略。
    except sqlite3.IntegrityError:
        # Only an identical, already imported version is an acceptable no-op.
        with (DATA / 'factors.csv').open(encoding='utf-8-sig', newline='') as stream:
            expected = [validate(row) for row in csv.DictReader(stream)]
        version = expected[0]['factorVersion']
        # 提示：重复初始化只有内容完全相同时才视为成功。
        if factors(path, version) != sorted(expected, key=lambda row: row['id']):
            raise ValueError('Existing version differs from the supplied CSV') from None
        return version


# 仅在直接运行此文件时执行命令行入口。
if __name__ == '__main__':
    print('Reference version:', bootstrap())
