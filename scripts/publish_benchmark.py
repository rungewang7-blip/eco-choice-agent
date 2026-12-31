# 文件说明：作用：检查审批和原始证据后输出候选文件。关系：调用 validate_benchmark.py，可由命令行运行。

"""Publish an immutable approved candidate file; never write eco.db or benchmark.json."""
import argparse
import hashlib
import json
from pathlib import Path
from datetime import datetime
from .validate_benchmark import validate_records


# 检查质量报告和人工批准后发布基准数据。
def publish(report_path, approval_path, output_dir):
    raw = Path(report_path).read_bytes()
    # 提示：审批必须绑定这份报告的哈希和运行 ID，防止审批错版本。
    digest = hashlib.sha256(raw).hexdigest()
    report = json.loads(raw)
    approval = json.loads(Path(approval_path).read_text(encoding='utf-8-sig'))
    if approval.get('report_sha256') != digest or approval.get('run_id') != report['run_id']:
        raise ValueError('Approval must bind to this exact report and run')
    if not str(approval.get('reviewer', '')).strip() or not str(approval.get('reason', '')).strip():
        raise ValueError('Named reviewer and review reason required')
    # 提示：要求审批时间带时区，减少时间记录歧义。
    timestamp = datetime.fromisoformat(approval['approved_at'])
    if timestamp.tzinfo is None:
        raise ValueError('Approval timestamp must include timezone')
    ids = approval.get('record_ids', [])
    if not ids or len(set(ids)) != len(ids):
        raise ValueError('Explicit unique record IDs required')
    # 提示：发布前重新校验记录，并按 ID 查找明确选中的条目。
    records = {row['record_id']: row for row in validate_records(report['records'])}
    if any(key not in records for key in ids):
        raise ValueError('Unknown record ID')
    chosen = [records[key] for key in ids]
    # 提示：测试样本或未通过检查的记录不能作为已批准候选。
    if report.get('demo') or any(r.get('demo') or r['status'] != 'PASS' for r in chosen):
        raise ValueError('Only non-demo PASS candidates can be approved')
    for row in chosen:
        # 提示：重新计算原始文件哈希，检查证据在采集后是否被更改。
        if hashlib.sha256(Path(row['raw_file']).read_bytes()).hexdigest() != row['raw_sha256']:
            raise ValueError('Raw evidence hash mismatch')
        row['human_approved'] = True
    result = {'kind': 'approved_benchmark_candidates', 'nationalBenchmarkReady': False,
              'approval': approval, 'records': chosen}
    directory = Path(output_dir)
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / ('approved-' + digest + '.json')
    # 提示：x 模式仅创建新文件，文件已存在时拒绝覆盖。
    with path.open('x', encoding='utf-8') as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2, allow_nan=False)
    return path


# 仅在直接运行此文件时执行命令行入口。
if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--approval', type=Path, required=True)
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1] / 'data' / 'approved')
    args = parser.parse_args()
    print(publish(args.report, args.approval, args.output))
