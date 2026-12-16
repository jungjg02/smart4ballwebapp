import os
import socket
import subprocess
import sys
import time

WORK_DIR = "/data/command/4ball_webapp"
KILL_SCRIPT = f"{WORK_DIR}/kill_4ball.sh"
APP_SCRIPT = f"{WORK_DIR}/app.py"
TARGET_PORT = 8723


def is_port_in_use(port: int) -> bool:
    """8723 포트가 현재 사용 중인지 확인"""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


def force_kill_port(port: int):
    """8723 포트를 점유하고 있는 잔여 프로세스 강제 종료"""
    subprocess.run(
        f"fuser -k {port}/tcp 2>/dev/null || lsof -ti:{port} | xargs -r kill -9",
        shell=True,
    )


def main():
    # 1. kill_4ball.sh 실행 후 스크립트가 끝날 때까지 대기
    print("1. kill_4ball.sh 실행 중...", flush=True)
    subprocess.run(["/bin/bash", KILL_SCRIPT], cwd=WORK_DIR, check=False)

    # 2. 혹시 남아있을 8723 포트 점유 프로세스 확실히 종료
    print(f"2. {TARGET_PORT} 포트 점유 프로세스 확인 및 종료...", flush=True)
    if is_port_in_use(TARGET_PORT):
        force_kill_port(TARGET_PORT)

    # 3. 커널에서 포트를 완전히 해제할 때까지 0.5초 간격으로 최대 10초 대기
    for _ in range(20):
        if not is_port_in_use(TARGET_PORT):
            break
        time.sleep(0.5)
    else:
        raise RuntimeError(f"{TARGET_PORT} 포트가 해제되지 않아 app.py 실행을 중단합니다.")

    # 4. 현재 프로세스를 app.py로 직접 교체하여 실시간 로그가 콘솔에 바로 출력되게 실행
    print("3. app.py 실행 시작...", flush=True)
    os.chdir(WORK_DIR)
    sys.stdout.flush()
    sys.stderr.flush()
    os.execvp("python3", ["python3", "-u", APP_SCRIPT])


if __name__ == "__main__":
    main()