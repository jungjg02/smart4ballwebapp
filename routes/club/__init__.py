# routes/club/__init__.py
# -*- coding: utf-8 -*-
"""club_bp 블루프린트 패키지 (routes/club_routes.py 분할 허브).

블루프린트 객체를 가장 먼저 정의한 뒤 서브모듈을 import한다
(원본 파일 끝부분의 side-effect import 패턴과 동일).
출석/백업/장부 모듈의 등록은 shim(routes/club_routes.py) 끝부분에서
수행한다 — 해당 모듈들이 `from routes.club_routes import club_bp`로
가져가기 때문에 club_bp가 바인딩된 뒤에 import해야 한다.
"""

from flask import Blueprint

club_bp = Blueprint('club_bp', __name__)

from . import core  # noqa: E402, F401
from . import table_users  # noqa: E402, F401
from . import special_users  # noqa: E402, F401
from . import rankings  # noqa: E402, F401
from . import tv_board  # noqa: E402, F401

__all__ = ["club_bp"]
