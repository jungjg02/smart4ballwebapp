import os
import fnmatch
from datetime import datetime

# 허용할 5개 확장자 (.db 제외)
ALLOWED_EXTENSIONS = {'.css', '.html', '.js', '.py', '.sh'}

# 제외할 파일 목록 (파일명, 상대 경로, 와일드카드 패턴 모두 사용 가능)
EXCLUDED_FILES = [
    'merge.py',
    'fix_db_kst.py',
    '*.min.js',      # 압축된 JS는 글자 수가 매우 커서 제외 권장
    '*.min.css',     # 압축된 CSS 제외 권장
]

def is_excluded(file_name, rel_path):
    """파일명 또는 상대 경로가 EXCLUDED_FILES 규칙에 해당하는지 확인"""
    rel_path_norm = rel_path.replace(os.sep, '/')
    for pattern in EXCLUDED_FILES:
        pattern_norm = pattern.replace('\\', '/')
        if fnmatch.fnmatch(file_name, pattern_norm) or fnmatch.fnmatch(rel_path_norm, pattern_norm):
            return True
    return False

def read_file_safely(file_path):
    """UTF-8로 먼저 읽고, 실패 시 CP949/EUC-KR 인코딩으로 읽기"""
    for enc in ['utf-8', 'cp949', 'euc-kr']:
        try:
            with open(file_path, "r", encoding=enc) as f:
                return f.read()
        except UnicodeDecodeError:
            continue
    return "[오류: 텍스트 인코딩을 해석할 수 없는 파일입니다.]"

def format_file_block(rel_path, content, part_info=""):
    """개별 파일 구분선과 본문 포맷 생성"""
    suffix = f" {part_info}" if part_info else ""
    return (
        f"{'='*60}\n"
        f"파일 경로: {rel_path}{suffix}\n"
        f"{'='*60}\n\n"
        f"{content}\n\n"
    )

def split_large_file(rel_path, content, body_limit):
    """단일 파일이 max_chars를 초과할 때 줄 단위로 안전하게 분할"""
    header_overhead = len(format_file_block(rel_path, "", "(분할 999/999)"))
    max_content_len = body_limit - header_overhead

    if max_content_len <= 0:
        raise ValueError("max_chars 값이 너무 작아 파일을 분할할 수 없습니다.")

    raw_chunks = []
    lines = content.splitlines(keepends=True)
    current_lines = []
    current_len = 0

    for line in lines:
        # 한 줄 자체가 제한을 넘을 경우(압축된 코드 등) 강제 분할
        while len(line) > max_content_len:
            if current_lines:
                raw_chunks.append("".join(current_lines))
                current_lines = []
                current_len = 0
            raw_chunks.append(line[:max_content_len])
            line = line[max_content_len:]

        if current_len + len(line) > max_content_len and current_lines:
            raw_chunks.append("".join(current_lines))
            current_lines = [line]
            current_len = len(line)
        else:
            current_lines.append(line)
            current_len += len(line)

    if current_lines:
        raw_chunks.append("".join(current_lines))

    total_parts = len(raw_chunks)
    result = []
    for idx, chunk_text in enumerate(raw_chunks, start=1):
        part_tag = f"(분할 {idx}/{total_parts})"
        label = f"{rel_path} {part_tag}"
        block = format_file_block(rel_path, chunk_text, part_tag)
        result.append((label, block))

    return result

def write_merged_file(output_folder, batch_num, timestamp, blocks, file_names):
    """모아둔 블록을 하나의 txt 파일로 저장"""
    out_file = os.path.join(output_folder, f"4ball_merged_{batch_num:02d}_{timestamp}.txt")
    header = (
        f"### 통합 파일 {batch_num} "
        f"(포함된 파일: {len(file_names)}개 | 생성시각: {timestamp}) ###\n"
        f"### 파일 목록: {', '.join(file_names)} ###\n\n"
    )
    full_text = header + "".join(blocks)

    with open(out_file, "w", encoding="utf-8") as outfile:
        outfile.write(full_text)

    print(f"생성 완료: {out_file} ({len(file_names)}개 파일 | {len(full_text):,}자)")

def merge_files_by_chars(source_folder, output_folder, max_chars=300_000):
    os.makedirs(output_folder, exist_ok=True)
    collected_files = []
    excluded_count = 0

    for root, dirs, files in os.walk(source_folder):
        dirs[:] = [
            d for d in dirs
            if not d.startswith('.') and d not in {'venv', 'env', '__pycache__', 'node_modules'}
        ]
        if os.path.abspath(root).startswith(os.path.abspath(output_folder)):
            continue

        for file in files:
            ext = os.path.splitext(file)[1].lower()
            if ext in ALLOWED_EXTENSIONS:
                full_path = os.path.join(root, file)
                rel_path = os.path.relpath(full_path, source_folder)

                if is_excluded(file, rel_path):
                    excluded_count += 1
                    continue

                collected_files.append((rel_path, full_path))

    collected_files.sort(key=lambda x: x[0])
    total = len(collected_files)
    print(f"대상 파일(css, html, js, py, sh) 총 {total}개를 찾았습니다. (제외됨: {excluded_count}개)")

    if total == 0:
        print("조건에 맞는 파일이 없습니다. 경로와 권한을 확인해 주세요.")
        return

    timestamp = datetime.now().strftime("%H_%M_%S")
    BASE_HEADER_OVERHEAD = 200  # 상단 메타데이터 여유 글자 수

    batch_num = 1
    current_blocks = []
    current_files = []
    current_len = BASE_HEADER_OVERHEAD

    def flush_batch():
        nonlocal batch_num, current_blocks, current_files, current_len
        if not current_blocks:
            return
        write_merged_file(output_folder, batch_num, timestamp, current_blocks, current_files)
        batch_num += 1
        current_blocks = []
        current_files = []
        current_len = BASE_HEADER_OVERHEAD

    for rel_path, full_path in collected_files:
        content = read_file_safely(full_path)
        block = format_file_block(rel_path, content)
        single_max = max_chars - BASE_HEADER_OVERHEAD - len(rel_path) - 25

        if len(block) > single_max:
            parts = split_large_file(rel_path, content, single_max)
        else:
            parts = [(rel_path, block)]

        for label, part_block in parts:
            needed = len(part_block) + len(label) + 2
            if current_blocks and (current_len + needed > max_chars):
                flush_batch()

            current_blocks.append(part_block)
            current_files.append(label)
            current_len += needed

    flush_batch()

if __name__ == "__main__":
    SOURCE_DIR = "/volume1/docker/ff/command/4ball_championship"
    OUTPUT_DIR = "/volume1/docker/ff/command/4ball_championship/merged_txt"

    # 사용할 AI 서비스에 맞춰 MAX_CHARS 값을 조정하세요
    MAX_CHARS = 300_000

    merge_files_by_chars(SOURCE_DIR, OUTPUT_DIR, max_chars=MAX_CHARS)