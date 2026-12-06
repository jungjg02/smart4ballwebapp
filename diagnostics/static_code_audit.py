# diagnostics/static_code_audit.py
# -*- coding: utf-8 -*-
# 9단계: 프로젝트 전체 소스코드(.py / .js / .html / .css) 정적·구문·중복선언·참조 및 Flask 라우트 충돌 전수 스캔 모듈

import os
import re
import ast
import shutil
import subprocess
from diagnostics.common import PROJECT_ROOT, SCAN_EXCLUDE_DIRS


def _check_balanced_delimiters(text, check_parens=True):
    """문자열/주석을 단순 스킵하며 중괄호/대괄호/소괄호 균형을 검사합니다."""
    stack = []
    pairs = {'}': '{', ']': '[', ')': '('}
    openers = set(pairs.values()) if check_parens else {'{'}
    closers = set(pairs.keys()) if check_parens else {'}'}

    in_single = False
    in_double = False
    in_template = False
    in_line_comment = False
    in_block_comment = False
    i = 0
    n = len(text)

    while i < n:
        ch = text[i]
        nxt = text[i + 1] if i + 1 < n else ''

        if in_line_comment:
            if ch == '\n':
                in_line_comment = False
            i += 1
            continue
        if in_block_comment:
            if ch == '*' and nxt == '/':
                in_block_comment = False
                i += 2
                continue
            i += 1
            continue
        if in_single:
            if ch == '\\':
                i += 2
                continue
            if ch == "'":
                in_single = False
            i += 1
            continue
        if in_double:
            if ch == '\\':
                i += 2
                continue
            if ch == '"':
                in_double = False
            i += 1
            continue
        if in_template:
            if ch == '\\':
                i += 2
                continue
            if ch == '`':
                in_template = False
            i += 1
            continue

        if ch == '/' and nxt == '/':
            in_line_comment = True
            i += 2
            continue
        if ch == '/' and nxt == '*':
            in_block_comment = True
            i += 2
            continue
        if ch == "'":
            in_single = True
            i += 1
            continue
        if ch == '"':
            in_double = True
            i += 1
            continue
        if ch == '`':
            in_template = True
            i += 1
            continue

        if ch in openers:
            stack.append(ch)
        elif ch in closers:
            if not stack or stack[-1] != pairs[ch]:
                return False, f"예상치 못한 닫힘 기호 '{ch}'"
            stack.pop()
        i += 1

    if stack:
        return False, f"닫히지 않은 기호 {len(stack)}개 ({''.join(stack[-3:])})"
    return True, "정상"


def _find_duplicate_top_level_js_bindings(src):
    """JS 파일 내 최상위(컬럼 0) let/const 중복 선언 여부를 탐지합니다."""
    seen = set()
    dups = []
    in_block_comment = False
    decl_re = re.compile(r'^(?:let|const)\s+([A-Za-z_$][\w$]*)\s*(?:=|;)')

    for line in src.splitlines():
        stripped = line.strip()
        if in_block_comment:
            if '*/' in stripped:
                in_block_comment = False
            continue
        if stripped.startswith('/*'):
            if '*/' not in stripped[2:]:
                in_block_comment = True
            continue
        if stripped.startswith('//'):
            continue

        m = decl_re.match(line)
        if m:
            ident = m.group(1)
            if ident in seen and ident not in dups:
                dups.append(ident)
            seen.add(ident)
    return dups


def run_static_code_audit(flask_app, add_result):
    """프로젝트 전체 소스코드(.py, .js, .html, .css)의 문법·참조·중복선언·라우트 구조를 전수 스캔합니다."""
    project_root = PROJECT_ROOT

    py_files = []
    js_files = []
    html_files = []
    css_files = []

    for root, dirs, files in os.walk(project_root):
        dirs[:] = [d for d in dirs if not d.startswith('.') and d not in SCAN_EXCLUDE_DIRS]
        for fname in files:
            fpath = os.path.join(root, fname)
            rel = os.path.relpath(fpath, project_root).replace('\\', '/')
            ext = os.path.splitext(fname)[1].lower()
            if ext == '.py':
                py_files.append((rel, fpath))
            elif ext == '.js':
                js_files.append((rel, fpath))
            elif ext == '.html':
                html_files.append((rel, fpath))
            elif ext == '.css':
                css_files.append((rel, fpath))

    # 1. Python 전체 파일 AST 구문 검사
    py_errors = []
    for rel, fpath in py_files:
        try:
            with open(fpath, 'r', encoding='utf-8') as f:
                src = f.read()
            ast.parse(src, filename=rel)
        except Exception as e:
            py_errors.append(f"{rel}: {e}")

    if py_errors:
        add_result(
            "9. 전체 소스코드 정적 점검",
            f"Python 전체 구문 검사 ({len(py_files)}개 파일)",
            "FAIL",
            f"구문 오류 {len(py_errors)}건: {'; '.join(py_errors[:3])}"
        )
    else:
        add_result(
            "9. 전체 소스코드 정적 점검",
            f"Python 전체 구문 검사 ({len(py_files)}개 파일)",
            "PASS",
            f"전체 Python 파일 {len(py_files)}개 AST 구문 검증 통과 (오류 0건)"
        )

    # 2. JavaScript 전체 파일 구문·오염·중복선언 정밀 점검 (node --check 가능 시 병행)
    node_bin = shutil.which('node')
    js_errors = []
    for rel, fpath in js_files:
        try:
            with open(fpath, 'r', encoding='utf-8') as f:
                src = f.read()
            if not src.strip():
                js_errors.append(f"{rel}: 빈 파일")
                continue
            if '[cite:' in src:
                js_errors.append(f"{rel}: 불필요한 인용 마커 잔존")
            if re.search(r'^\s*```', src, re.MULTILINE):
                js_errors.append(f"{rel}: 마크다운 코드 펜스(```) 혼입")
            dup_vars = _find_duplicate_top_level_js_bindings(src)
            if dup_vars:
                js_errors.append(f"{rel}: 최상위 변수 중복 선언({', '.join(dup_vars[:3])})")
            if node_bin:
                proc = subprocess.run(
                    [node_bin, '--check', fpath],
                    capture_output=True,
                    text=True,
                    timeout=5
                )
                if proc.returncode != 0:
                    err_line = (proc.stderr or proc.stdout or '구문 오류').strip().splitlines()[-1][:120]
                    js_errors.append(f"{rel}: JS 구문 오류({err_line})")
        except Exception as e:
            js_errors.append(f"{rel}: 검사 실패 ({e})")

    if js_errors:
        add_result(
            "9. 전체 소스코드 정적 점검",
            f"JavaScript 전체 구문·중복·오염 검사 ({len(js_files)}개 파일)",
            "FAIL",
            f"오류 {len(js_errors)}건: {'; '.join(js_errors[:3])}"
        )
    else:
        node_note = " + Node 구문파싱" if node_bin else ""
        add_result(
            "9. 전체 소스코드 정적 점검",
            f"JavaScript 전체 구문·중복·오염 검사 ({len(js_files)}개 파일)",
            "PASS",
            f"전체 JS 모듈 {len(js_files)}개 인코딩·중복선언·오염 검증{node_note} 통과 (오류 0건)"
        )

    # 3. CSS 괄호 균형 및 정적 리소스(index.html 스크립트/스타일 참조) 실존 검증
    css_errors = []
    for rel, fpath in css_files:
        try:
            with open(fpath, 'r', encoding='utf-8') as f:
                ok_css, msg_css = _check_balanced_delimiters(f.read(), check_parens=False)
            if not ok_css:
                css_errors.append(f"{rel}: {msg_css}")
        except Exception as e:
            css_errors.append(f"{rel}: {e}")

    missing_refs = []
    for rel, fpath in html_files:
        try:
            with open(fpath, 'r', encoding='utf-8') as f:
                h_src = f.read()
            for match in re.finditer(r"filename=['\"]([^'\"]+)['\"]", h_src):
                ref_rel = match.group(1).strip()
                ref_abs = os.path.join(project_root, 'static', ref_rel)
                if not os.path.isfile(ref_abs) and not ref_rel.endswith('favicon.png'):
                    missing_refs.append(f"{rel} -> static/{ref_rel}")
            for inc in re.finditer(r"\{%\s*include\s+['\"]([^'\"]+)['\"]\s*%\}", h_src):
                inc_rel = inc.group(1).strip()
                inc_abs = os.path.join(project_root, 'templates', inc_rel)
                if not os.path.isfile(inc_abs):
                    missing_refs.append(f"{rel} -> templates/{inc_rel}")
        except Exception as e:
            missing_refs.append(f"{rel}: {e}")

    if css_errors or missing_refs:
        details = []
        if css_errors:
            details.append(f"CSS 오류: {', '.join(css_errors[:2])}")
        if missing_refs:
            details.append(f"누락 참조: {', '.join(missing_refs[:3])}")
        add_result(
            "9. 전체 소스코드 정적 점검",
            f"HTML/CSS 참조 무결성 ({len(html_files)} HTML / {len(css_files)} CSS)",
            "FAIL",
            " | ".join(details)
        )
    else:
        add_result(
            "9. 전체 소스코드 정적 점검",
            f"HTML/CSS 참조 무결성 ({len(html_files)} HTML / {len(css_files)} CSS)",
            "PASS",
            f"템플릿 {len(html_files)}개 및 CSS {len(css_files)}개 내 모든 include/JS/CSS 경로 정상 연결"
        )

    # 4. Flask 전체 라우트 충돌·중복 및 등록 상태 점검
    route_method_map = {}
    dup_routes = []
    total_routes = 0
    for rule in flask_app.url_map.iter_rules():
        if rule.endpoint == 'static':
            continue
        total_routes += 1
        for m in (rule.methods or set()):
            if m in ('HEAD', 'OPTIONS'):
                continue
            key = (m, rule.rule)
            if key in route_method_map and route_method_map[key] != rule.endpoint:
                dup_routes.append(f"{m} {rule.rule} ({route_method_map[key]} vs {rule.endpoint})")
            else:
                route_method_map[key] = rule.endpoint

    if dup_routes:
        add_result(
            "9. 전체 소스코드 정적 점검",
            f"Flask 전체 라우트 충돌 검증 (총 {total_routes}개 라우트, 정적 라우트 제외)",
            "FAIL",
            f"중복 라우트 충돌 {len(dup_routes)}건: {', '.join(dup_routes[:3])}"
        )
    else:
        add_result(
            "9. 전체 소스코드 정적 점검",
            f"Flask 전체 라우트 충돌 검증 (총 {total_routes}개 라우트, 정적 라우트 제외)",
            "PASS",
            f"등록된 전체 Flask 엔드포인트 {total_routes}개 충돌 없이 정상 매핑"
        )