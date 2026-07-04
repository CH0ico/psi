from pathlib import Path
import csv
import random
import string

table = string.ascii_letters + string.digits

INTERSECTION_MIN = 11  # 10条以上，所以至少11条


def rand_name(min_len=3, max_len=9):
    return ''.join(random.choice(table) for _ in range(random.randint(min_len, max_len)))


def rand_num():
    return str(random.randint(1, 10_000_00))


def make_common_rows(count):
    """生成左右两边都会出现的公共行，保证 full row 交集。"""
    rows = []
    for i in range(count):
        rows.append((
            str(i),          # 公共 id
            rand_name(),
            rand_num(),
        ))
    return rows


def make_unique_row(prefix, i):
    """
    生成单边独有行。
    prefix 用来避免左右表的 id 撞上，从而避免产生额外交集。
    """
    return (
        f"{prefix}_{i}",
        rand_name(),
        rand_num(),
    )


def write_csv(path, total_rows, common_rows, unique_prefix):
    """
    total_rows: 不含表头的数据行数
    common_rows: 需要插入的公共行
    """
    common_count = len(common_rows)

    # 随机决定公共行插入到哪些位置，避免全部堆在文件开头
    common_positions = set(random.sample(range(total_rows), common_count))
    common_iter = iter(common_rows)

    unique_i = 0

    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(("id", "name", "num"))

        for pos in range(total_rows):
            if pos in common_positions:
                writer.writerow(next(common_iter))
            else:
                writer.writerow(make_unique_row(unique_prefix, unique_i))
                unique_i += 1


root = Path(__file__).resolve().parents[1]
examples = root / "examples"
examples.mkdir(exist_ok=True)

# 先决定交集数量，保证一定大于10
common_count = random.randint(INTERSECTION_MIN, 100)

# 再决定左右表大小，保证都 >= common_count
num_a = random.randint(common_count, 1_000_00)

choice = random.randint(0, 1)
if choice:
    num_b = random.randint(common_count, 1_000_00)
else:
    num_b = random.randint(common_count, max(common_count, 500))

common_rows = make_common_rows(common_count)

write_csv(examples / "left.csv", num_a, common_rows, "L")
write_csv(examples / "right.csv", num_b, common_rows, "R")

print(f"wrote demo files to {examples}")
print(f"left rows: {num_a}")
print(f"right rows: {num_b}")
print(f"guaranteed intersection rows: {common_count}")
