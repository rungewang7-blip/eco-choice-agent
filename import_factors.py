# 文件说明：作用：提供因子 CSV 的命令行导入入口。关系：调用 reference.py 的 import_csv。

import argparse
import sqlite3
from reference import import_csv

# 仅在直接运行此文件时执行命令行入口。
if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Import an immutable factor CSV version')
    # 提示：csv 是必填位置参数；--db 是可选数据库路径。
    parser.add_argument('csv')
    parser.add_argument('--db', default='eco.db')
    args = parser.parse_args()
    try:
        print('Imported version:', import_csv(args.csv, args.db))
    # 提示：向命令行返回简洁错误，避免直接暴露内部异常细节。
    except (ValueError, OSError, sqlite3.Error) as error:
        parser.exit(1, 'Import rejected: check CSV fields, file access, database schema and unique version.\n')
