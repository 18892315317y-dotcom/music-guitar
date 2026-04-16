"""
通过 Python 直接启动 Uvicorn 服务器
NOTE: 由于 Python 3.14 下 uvicorn CLI 模式存在兼容性问题，使用此脚本绕过
"""
import uvicorn

if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8001, log_level="info")
