# database/__main__.py
# -*- coding: utf-8 -*-
# `python -m database`가 원본 `python database.py`와 동일하게 동작하도록 한다.

from . import init_db

if __name__ == '__main__':
    init_db()
    print("billiards.db 테이블 초기화 및 스키마 검증 완료.")
