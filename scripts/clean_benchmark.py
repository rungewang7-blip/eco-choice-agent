# 文件说明：作用：规范化来源记录并保留证据。关系：由 collect_benchmark.py 调用。

"""Explicit field mapping; never infer units, years or population denominators."""
import hashlib
import json
import math
from decimal import Decimal, InvalidOperation

FIELDS = ('indicator', 'value', 'unit', 'year', 'geography', 'population_basis',
          'period', 'statistic', 'scope', 'methodology_url', 'license')


# 将原始记录整理为统一结构并保留来源信息。
def clean_record(raw, source, location, provenance):
    mapping = source.get('fields', {})
    metadata = source.get('metadata', {})
    record = {}
    origins = {}
    # 提示：优先使用明确配置的列映射；否则使用配置的元数据，不猜测。
    for field in FIELDS:
        if field in mapping:
            record[field] = raw.get(mapping[field])
            origins[field] = {'column': mapping[field]}
        else:
            record[field] = metadata.get(field)
            origins[field] = {'configured_metadata': True}
        if isinstance(record[field], str):
            record[field] = record[field].strip()
    # 提示：保留转换前的值，方便对照来源和排查问题。
    record['raw_value'] = record['value']
    try:
        # Decimal convention is explicitly configured; no guessed comma removal.
        value = str(record['value'])
        separator = source.get('thousands_separator')
        if separator:
            value = value.replace(separator, '')
        # 提示：Decimal 按配置解析数字；无效或非有限值标记为 None。
        number = Decimal(value)
        record['value'] = float(number) if number.is_finite() else None
        if record['value'] is not None and not math.isfinite(record['value']):
            record['value'] = None
    except (InvalidOperation, ValueError, TypeError, OverflowError):
        record['value'] = None
    record.update(provenance)
    record.update(source_id=source['id'], source_url=source['url'],
                  original_location=location, raw_record=raw, field_origins=origins,
                  demo=source.get('demo', False))
    # 提示：对规范化后的记录生成哈希，作为内容相关的记录标识。
    record['record_id'] = hashlib.sha256(json.dumps(record, sort_keys=True,
        ensure_ascii=False, allow_nan=False).encode()).hexdigest()
    return record
